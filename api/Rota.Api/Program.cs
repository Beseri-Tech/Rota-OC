using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.EntityFrameworkCore;
using Rota.Api.Auth;
using Rota.Api.Data;
using Rota.Api.Endpoints;
using Rota.Api.Storage;
using Rota.Api.Services;
using Rota.Core.Leave;

// `dotnet Rota.Api.dll hash-password` prints a hash for Admin__PasswordHash (the first admin's password).
if (args.Length > 0 && args[0] == "hash-password")
{
    string password;
    if (args.Length > 1)
    {
        password = args[1];
    }
    else
    {
        Console.Write("Admin password: ");
        password = ReadHidden();
        Console.WriteLine();
    }
    Console.WriteLine(Passwords.Hash(password));
    return;
}

var builder = WebApplication.CreateBuilder(args);

// Role picks what this process does: "all" (default: endpoints and background jobs), "api" (endpoints only) or
// "worker" (background jobs only, /api/health is its only endpoint). Run exactly one worker; see the README.
string role = (builder.Configuration["Role"] ?? "all").Trim().ToLowerInvariant();
if (role is not ("all" or "api" or "worker"))
    throw new InvalidOperationException($"Role must be 'all', 'api' or 'worker', not '{builder.Configuration["Role"]}'.");
bool runJobs = role != "api", serveApi = role != "worker";

builder.Services.AddDbContext<RotaDbContext>(o =>
    o.UseNpgsql(builder.Configuration.GetConnectionString("Rota")
                ?? throw new InvalidOperationException("ConnectionStrings:Rota is not configured.")));

builder.Services.AddDataProtection()
    .SetApplicationName("OnCallRota")
    .PersistKeysToDbContext<RotaDbContext>();

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<LocalClock>();
builder.Services.AddSingleton<Mailer>();
if (runJobs) builder.Services.AddHostedService(sp => sp.GetRequiredService<Mailer>());   // sends queued email in the background
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<Notifier>();
builder.Services.AddSingleton(builder.Configuration.GetSection("Leave").Get<LeaveLimits>() ?? new LeaveLimits());
builder.Services.Configure<Rota.Api.Storage.R2Options>(builder.Configuration.GetSection(Rota.Api.Storage.R2Options.Section));
builder.Services.AddSingleton<Rota.Api.Storage.IDocumentStorage, Rota.Api.Storage.R2DocumentStorage>();
builder.Services.AddScoped<Rota.Api.Storage.DocumentService>();
builder.Services.AddScoped<Rota.Api.Reports.ReportArchive>();
builder.Services.AddSingleton<PeriodOpener>();
if (runJobs) builder.Services.AddHostedService(sp => sp.GetRequiredService<PeriodOpener>());   // opens scheduled periods and sends reminders
builder.Services.AddSingleton<ShiftReminder>();
if (runJobs) builder.Services.AddHostedService(sp => sp.GetRequiredService<ShiftReminder>());   // reminds people of their shifts
if (runJobs)
{
    builder.Services.AddHostedService<DocumentCleanup>();
    builder.Services.AddHostedService<DatabaseBackup>();
}
foreach (var name in new[] { PushSender.FcmClientName, PushSender.OAuthClientName, PushSender.ApnsClientName })
    builder.Services.AddHttpClient(name, c => c.Timeout = TimeSpan.FromSeconds(20))
        .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { EnableMultipleHttp2Connections = true });   // many pushes in parallel over HTTP/2
builder.Services.AddSingleton<PushSender>();
if (runJobs) builder.Services.AddHostedService(sp => sp.GetRequiredService<PushSender>());
builder.Services.AddProblemDetails();
builder.Services.AddOpenApi();

builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));

builder.Services.AddMemoryCache();
// The web uses the cookie; the phone app sends "Authorization: Bearer" (a 15-minute token, see /api/auth/token).
const string SmartScheme = "CookieOrBearer";
builder.Services.AddAuthentication(SmartScheme)
    .AddPolicyScheme(SmartScheme, null, o => o.ForwardDefaultSelector = ctx =>
        ctx.Request.Headers.Authorization.ToString().StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)
            ? BearerTokenDefaults.AuthenticationScheme : CookieAuthenticationDefaults.AuthenticationScheme)
    .AddBearerToken(BearerTokenDefaults.AuthenticationScheme, o => o.BearerTokenExpiration = AuthEndpoints.AccessLifetime)
    .AddCookie(o =>
    {
        o.Cookie.Name = "rota_session";
        o.Cookie.HttpOnly = true;
        o.Cookie.SameSite = SameSiteMode.Strict;
        o.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
        // Lifetimes are set per session in Session.SignInAsync and slid in Session.ValidateAsync (12h, or 30/7 days when remembered).
        o.ExpireTimeSpan = Session.ShortLifetime;
        o.SlidingExpiration = false;
        // API: answer 401/403 instead of redirecting to a login page.
        o.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = StatusCodes.Status401Unauthorized; return Task.CompletedTask; };
        o.Events.OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = StatusCodes.Status403Forbidden; return Task.CompletedTask; };
        o.Events.OnValidatePrincipal = Session.ValidateAsync;
    });
// Everything needs a signed-in user who has replaced their temporary password, unless an endpoint says otherwise.
builder.Services.AddAuthorizationBuilder()
    .SetFallbackPolicy(new AuthorizationPolicyBuilder()
        .RequireAuthenticatedUser().RequireAssertion(c => !c.User.MustChangePassword()).Build())
    .AddPolicy(Session.SignedInPolicy, p => p.RequireAuthenticatedUser())
    .AddPolicy(Session.AdminPolicy, p => p.RequireAuthenticatedUser()
        .RequireRole(nameof(AccountRole.Admin), nameof(AccountRole.Supervisor), nameof(AccountRole.Master))
        .RequireAssertion(c => !c.User.MustChangePassword()))
    .AddPolicy(Session.MasterPolicy, p => p.RequireAuthenticatedUser()
        .RequireRole(nameof(AccountRole.Master))
        .RequireAssertion(c => !c.User.MustChangePassword()));

builder.Services.AddCors();

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    // Downloads of patient data (case log, ETAP): per account, so a stolen session can't bulk-scrape quickly.
    o.AddPolicy(CaseEndpoints.DownloadLimit, http => RateLimitPartition.GetFixedWindowLimiter(
        http.User.AccountId()?.ToString() ?? http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = builder.Configuration.GetValue("Cases:DownloadsPerMinute", 10),
            Window = TimeSpan.FromMinutes(1),
        }));
    o.AddPolicy(AuthEndpoints.RateLimit, http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = builder.Configuration.GetValue("Auth:AttemptsPerMinute", 5),
            Window = TimeSpan.FromMinutes(1),
        }));
});

// Behind Cloudflare: the real client IP comes from CF-Connecting-IP, trusted only from App:TrustedProxies
// (comma-separated IPs/CIDRs). Empty = trust no forwarded headers, so a spoofed header can't dodge the rate limit.
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.KnownIPNetworks.Clear();
    o.KnownProxies.Clear();
    var trusted = (builder.Configuration["App:TrustedProxies"] ?? "")
        .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
    if (trusted.Length == 0) { o.ForwardedHeaders = ForwardedHeaders.None; return; }
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    o.ForwardedForHeaderName = "CF-Connecting-IP";
    foreach (var entry in trusted)
        if (entry.Contains('/')) o.KnownIPNetworks.Add(System.Net.IPNetwork.Parse(entry));
        else o.KnownProxies.Add(System.Net.IPAddress.Parse(entry));
});

var app = builder.Build();

if (app.Configuration.GetValue<bool>("Database:MigrateOnStartup"))
{
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<RotaDbContext>().Database.MigrateAsync();
}

await BootstrapAdminAsync(app);

if (!serveApi)
{
    // The worker answers only the health check (for compose and monitoring).
    app.MapGet("/api/health", () => Results.Ok(new { status = "ok" })).AllowAnonymous();
    app.MapFallback(() => Results.NotFound()).AllowAnonymous();   // else the sign-in rule answers 401 for every other path
    app.Run();
    return;
}

app.UseForwardedHeaders();
// Lets a client correct its clock and judge cache age.
app.Use((http, next) =>
{
    http.Response.OnStarting(() =>
    {
        http.Response.Headers["X-Server-Time"] = DateTime.UtcNow.ToString("O");
        return Task.CompletedTask;
    });
    return next();
});
app.UseExceptionHandler();
app.UseStatusCodePages();

// Phone apps older than App:MinMobileVersion must update (unset = no minimum). The web sends no X-App-Version, so it is never blocked.
app.Use(async (http, next) =>
{
    if (Version.TryParse(app.Configuration["App:MinMobileVersion"], out var min) &&
        Version.TryParse(http.Request.Headers["X-App-Version"].ToString(), out var have) && have < min &&
        !http.Request.Path.StartsWithSegments("/api/health"))
    {
        await Results.Problem("Please update the Rota-OC app to keep using it.", statusCode: StatusCodes.Status426UpgradeRequired,
            extensions: new Dictionary<string, object?> { ["code"] = "update-required" }).ExecuteAsync(http);
        return;
    }
    await next();
});

if (app.Environment.IsDevelopment())
    app.MapOpenApi();

// index.html must be revalidated so a deploy reaches browsers; the hashed assets it points to can be cached.
var staticFiles = new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        if (ctx.File.Name.EndsWith(".html", StringComparison.OrdinalIgnoreCase))
            ctx.Context.Response.Headers.CacheControl = "no-cache";
    },
};
app.UseDefaultFiles();
app.UseStaticFiles(staticFiles);

// The web app can be hosted separately (e.g. Cloudflare Pages on a sibling subdomain, so the SameSite=Strict cookie
// still counts as same-site). App:WebOrigin lists the origins allowed to call the API with the cookie, comma-separated.
// Before the rate limiter and auth, so preflights and 401/429 responses carry the CORS headers too.
string[] webOrigins = (app.Configuration["App:WebOrigin"] ?? "")
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
    .Select(o => o.TrimEnd('/')).ToArray();
app.UseCors(p => p.WithOrigins(webOrigins).WithExposedHeaders("ETag", "X-Server-Time").AllowAnyHeader().AllowAnyMethod().AllowCredentials());
app.UseRateLimiter();
app.UseAuthentication();
// A bearer token carries the account's stamp: check it like the cookie does (disabled, password/role changed, Left).
app.Use(async (http, next) =>
{
    if (http.User.DeviceId() is not null && http.GetEndpoint()?.Metadata.GetMetadata<IAllowAnonymous>() is null &&
        !await Session.AccountIsCurrentAsync(http.RequestServices, http.User.AccountId(), http.User.Stamp()))
    {
        http.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return;
    }
    await next();
});
app.UseAuthorization();

// A master works in one hospital at a time: until they pick one, only the pages that aren't about a hospital answer.
string[] noFacilityNeeded =
[
    "/api/auth", "/api/health", "/api/media", "/api/facilities", "/api/notifications", "/api/feedback", "/api/documents",
    "/api/admin/facilities", "/api/admin/states", "/api/admin/districts", "/api/admin/clinics", "/api/admin/accounts",
    "/api/admin/feedback", "/api/admin/audit", "/api/admin/settings", "/api/admin/reports",
];
app.Use(async (http, next) =>
{
    if (http.User.IsMaster() && http.User.FacilityId() is null && http.Request.Path.StartsWithSegments("/api") &&
        !noFacilityNeeded.Any(p => http.Request.Path.StartsWithSegments(p)))
    {
        await Results.Problem("Pick a hospital first.", statusCode: StatusCodes.Status400BadRequest).ExecuteAsync(http);
        return;
    }
    await next();
});

// An api container leaves migrations to the worker, so it reports unhealthy until the database has caught up
// (checked until it first is, then remembered: a running API only ever sees its own image's migrations).
bool migrated = role != "api";
app.MapGet("/api/health", async (RotaDbContext db) =>
{
    if (!migrated && !(await db.Database.GetPendingMigrationsAsync()).Any()) migrated = true;
    return migrated ? Results.Ok(new { status = "ok" })
        : Results.Json(new { status = "waiting for database migrations" }, statusCode: StatusCodes.Status503ServiceUnavailable);
}).AllowAnonymous();
// The welcome-page videos are kept in the private R2 bucket under media/ (uploaded by CI, shared by staging and
// production); the browser is sent to a signed link that lasts long enough to watch and seek. Only these names are served; announcements go in media/announcements/.
var mediaVideos = new Dictionary<string, string> { ["tour.mp4"] = "media/rota-oc-tour.mp4", ["launch-2027.mp4"] = "media/announcements/rota-oc-launch-2027.mp4" };
app.MapGet("/api/media/{name}", async (string name, IDocumentStorage storage) =>
    storage.IsEnabled && mediaVideos.TryGetValue(name, out var key)
        ? Results.Redirect(await storage.CreateDownloadUrlAsync(key, Path.GetFileName(key), "video/mp4", TimeSpan.FromHours(6), inline: true))
        : Results.NotFound()).AllowAnonymous();
app.MapAuthEndpoints();
app.MapPublicEndpoints();
app.MapSwapEndpoints();
app.MapNotificationEndpoints();
app.MapDeviceEndpoints();
app.MapFeedbackEndpoints();
app.MapLeaveRequestEndpoints();
app.MapDocumentEndpoints();
app.MapCaseEndpoints();
app.MapProfileEndpoints();
app.MapEtapEndpoints();
app.MapAdminEndpoints();

// Unknown /api routes are 404s; everything else is the React app (which shows the login page itself).
app.MapFallback("/api/{**rest}", () => Results.NotFound()).AllowAnonymous();
app.MapFallbackToFile("index.html", staticFiles).AllowAnonymous();

app.Run();

// The first master comes from config (Admin:Email + Admin:PasswordHash) and is only created while no master exists,
// so it can't be used to take over once real accounts are set up.
static async Task BootstrapAdminAsync(WebApplication app)
{
    string email = AuthEndpoints.NormalizeEmail(app.Configuration["Admin:Email"]);
    string? hash = app.Configuration["Admin:PasswordHash"];

    using var scope = app.Services.CreateScope();
    var db = scope.ServiceProvider.GetRequiredService<RotaDbContext>();
    if (!await db.Database.CanConnectAsync() || await db.People.AnyAsync(a => a.Role == AccountRole.Master)) return;

    if (email.Length == 0 || string.IsNullOrEmpty(hash))
    {
        app.Logger.LogWarning("No master account yet. Set Admin__Email and Admin__PasswordHash (`dotnet Rota.Api.dll hash-password`) and restart.");
        return;
    }

    if (await db.People.IgnoreQueryFilters().AnyAsync(a => a.Email == email))
    {
        app.Logger.LogWarning("Admin:Email {Email} already has an account; no master was created.", email);
        return;
    }

    db.People.Add(new Person { Name = "Master", Code = "M0001", Email = email, PasswordHash = hash, Role = AccountRole.Master, OnRota = false });
    await db.SaveChangesAsync();
    app.Logger.LogInformation("Created the first master account {Email}.", email);
}

static string ReadHidden()
{
    var chars = new List<char>();
    while (true)
    {
        var key = Console.ReadKey(intercept: true);
        if (key.Key == ConsoleKey.Enter) break;
        if (key.Key == ConsoleKey.Backspace) { if (chars.Count > 0) chars.RemoveAt(chars.Count - 1); }
        else chars.Add(key.KeyChar);
    }
    return new string(chars.ToArray());
}

public partial class Program;
