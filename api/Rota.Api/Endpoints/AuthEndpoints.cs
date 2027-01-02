using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Rota.Api.Auth;
using Rota.Api.Data;
using Rota.Api.Services;

namespace Rota.Api.Endpoints;

/// <summary>Login, logout, first-login password change and self-service reset by email.</summary>
public static class AuthEndpoints
{
    public const string RateLimit = "auth";

    public static readonly TimeSpan AccessLifetime = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan RefreshLifetime = TimeSpan.FromDays(60);
    private static readonly TimeSpan ResetTokenLifetime = TimeSpan.FromHours(1);

    public static void MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/auth").WithTags("Auth");

        g.MapPost("/login", async (LoginRequest req, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            string email = NormalizeEmail(req.Email);
            var account = await db.People.FirstOrDefaultAsync(a => a.Email == email, ct);
            if (account?.PasswordHash is null || !Passwords.Verify(req.Password, account.PasswordHash))
                return Results.Problem("Wrong email or password.", statusCode: StatusCodes.Status401Unauthorized);
            if (!account.Enabled || account.Status == OfficerStatus.Left)
                return Results.Problem("This account is disabled. Contact the admin.", statusCode: StatusCodes.Status403Forbidden);
            if (account.MustChangePassword && account.TempPasswordExpiresAt < DateTimeOffset.UtcNow)
                return Results.Problem("Your temporary password has expired. Ask the admin to send a new invite.",
                    statusCode: StatusCodes.Status403Forbidden);

            account.LastLoginAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
            // A temporary password is never remembered: the officer must choose their own password first.
            await Session.SignInAsync(http, account, null, req.RememberMe && !account.MustChangePassword);
            return Results.Ok(await ToMeAsync(db, account, account.FacilityId, ct));
        }).AllowAnonymous().AddEndpointFilter(AsVisitor).RequireRateLimiting(RateLimit);

        // The phone app's sign-in: same checks as /login, but answers with a bearer access token and a refresh token.
        g.MapPost("/token", async (TokenRequest req, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            string email = NormalizeEmail(req.Email);
            var account = await db.People.FirstOrDefaultAsync(a => a.Email == email, ct);
            if (account?.PasswordHash is null || !Passwords.Verify(req.Password, account.PasswordHash))
                return Results.Problem("Wrong email or password.", statusCode: StatusCodes.Status401Unauthorized);
            if (!account.Enabled || account.Status == OfficerStatus.Left)
                return Results.Problem("This account is disabled. Contact the admin.", statusCode: StatusCodes.Status403Forbidden);
            if (account.MustChangePassword && account.TempPasswordExpiresAt < DateTimeOffset.UtcNow)
                return Results.Problem("Your temporary password has expired. Ask the admin to send a new invite.",
                    statusCode: StatusCodes.Status403Forbidden);
            string platform = (req.Platform ?? "").Trim().ToLowerInvariant();
            string version = (req.AppVersion ?? "").Trim();
            var errors = new Dictionary<string, string[]>();
            if (platform is not ("ios" or "android")) errors["platform"] = ["Platform must be ios or android."];
            if (version.Length is 0 or > 32) errors["appVersion"] = ["App version is required."];
            if (errors.Count > 0) return Results.ValidationProblem(errors);

            var device = new Device { AccountId = account.Id, Platform = platform, AppVersion = version, SecurityStamp = account.SecurityStamp };
            db.Devices.Add(device);
            account.LastLoginAt = DateTimeOffset.UtcNow;
            string secret = RotateRefresh(device);
            await db.SaveChangesAsync(ct);
            return Results.Ok(Issue(http, account, device, secret));
        }).AllowAnonymous().AddEndpointFilter(AsVisitor).RequireRateLimiting(RateLimit);

        // Swaps a refresh token for a new pair. A refresh token is good once: a spent one coming back means it leaked.
        g.MapPost("/token/refresh", async (RefreshRequest req, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            var bad = Results.Problem("Sign in again.", statusCode: StatusCodes.Status401Unauthorized);
            var parts = (req.RefreshToken ?? "").Split('.');
            if (parts.Length != 2 || !Guid.TryParse(parts[0], out var deviceId)) return bad;
            var device = await db.Devices.FirstOrDefaultAsync(d => d.Id == deviceId, ct);
            if (device is null) return bad;

            bool match = System.Security.Cryptography.CryptographicOperations.FixedTimeEquals(
                System.Text.Encoding.UTF8.GetBytes(Passwords.HashToken(parts[1])), System.Text.Encoding.UTF8.GetBytes(device.RefreshTokenHash));
            var account = match && device.RefreshExpiresAt > DateTimeOffset.UtcNow
                ? await db.People.IgnoreQueryFilters().FirstOrDefaultAsync(a => a.Id == device.AccountId, ct) : null;
            if (account is null || !account.Enabled || account.Status == OfficerStatus.Left || account.SecurityStamp != device.SecurityStamp)
            {
                db.Devices.Remove(device);   // replayed, expired or no longer allowed: this phone signs in again
                await db.SaveChangesAsync(ct);
                return bad;
            }

            string secret = RotateRefresh(device);
            device.LastSeenAt = DateTimeOffset.UtcNow;
            if (http.Request.Headers["X-App-Version"].ToString() is { Length: > 0 and <= 32 } v) device.AppVersion = v;
            await db.SaveChangesAsync(ct);
            return Results.Ok(Issue(http, account, device, secret));
        }).AllowAnonymous();

        // Sign-out on the phone: forgets the device (and so its refresh token and push token).
        g.MapPost("/token/revoke", async (RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            if (http.User.DeviceId() is { } did) await db.Devices.Where(d => d.Id == did).ExecuteDeleteAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Session.SignedInPolicy);

        g.MapPost("/logout", async (HttpContext http) =>
        {
            await http.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return Results.NoContent();
        }).AllowAnonymous();

        g.MapGet("/me", async (RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            var account = await CurrentAsync(db, http, ct);
            return account is null ? Results.Unauthorized() : Results.Ok(await ToMeAsync(db, account, http.User.FacilityId(), ct));
        }).RequireAuthorization(Session.SignedInPolicy);

        // A master picks the hospital they work in (null = none, to manage hospitals and masters).
        g.MapPost("/facility", async (SetFacilityRequest req, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            var account = await CurrentAsync(db, http, ct);
            if (account is null) return Results.Unauthorized();
            if (req.FacilityId is { } fid && !await db.Facilities.AnyAsync(f => f.Id == fid, ct)) return Results.NotFound();
            await Session.SignInAsync(http, account, req.FacilityId);
            return Results.Ok(await ToMeAsync(db, account, req.FacilityId, ct));
        }).RequireAuthorization(Session.MasterPolicy);

        g.MapPost("/change-password", async (ChangePasswordRequest req, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            var account = await CurrentAsync(db, http, ct);
            if (account is null) return Results.Unauthorized();
            if (!Passwords.Verify(req.CurrentPassword, account.PasswordHash))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["currentPassword"] = ["Current password is wrong."] });
            if (NewPasswordError(req.NewPassword, req.CurrentPassword) is { } error)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["newPassword"] = [error] });

            SetPassword(account, req.NewPassword);
            Mapping.Log(db, http, "account.change-password", account.OnRota ? account.Id : null, null, account.Id);
            await db.SaveChangesAsync(ct);
            if (http.User.DeviceId() is { } did)
                // The phone's tokens carry the old stamp and are dead already; it signs in again with the new password.
                await db.Devices.Where(d => d.Id == did).ExecuteDeleteAsync(ct);
            else
                await Session.SignInAsync(http, account, http.User.FacilityId());   // new stamp, no temporary-password flag
            return Results.Ok(await ToMeAsync(db, account, http.User.FacilityId(), ct));
        }).RequireAuthorization(Session.SignedInPolicy);

        // Always 204 so the form can't be used to find out which emails have accounts.
        g.MapPost("/forgot", async (ForgotPasswordRequest req, RotaDbContext db, Mailer mailer, HttpContext http, CancellationToken ct) =>
        {
            string email = NormalizeEmail(req.Email);
            var account = await db.People.FirstOrDefaultAsync(a => a.Email == email && a.Enabled, ct);
            if (account is null) return Results.NoContent();

            var (token, hash) = Passwords.NewResetToken();
            account.ResetTokenHash = hash;
            account.ResetTokenExpiresAt = DateTimeOffset.UtcNow + ResetTokenLifetime;

            string link = $"{mailer.BaseUrl(http)}/reset-password?token={token}";
            mailer.Enqueue(db, account.Email!, new EmailContent(
                Subject: "Reset your On-Call Rota password",
                Heading: "Reset your On-Call Rota password",
                Paragraphs: [$"A password reset was requested for {account.Email}."],
                ButtonText: "Set new password",
                ButtonUrl: link,
                Note: $"This link works once and expires in {ResetTokenLifetime.TotalMinutes:0} minutes. " +
                      "If you didn't ask for this, you can ignore this email; your password won't change."), http);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).AllowAnonymous().AddEndpointFilter(AsVisitor).RequireRateLimiting(RateLimit);

        g.MapPost("/reset", async (ResetPasswordRequest req, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            string hash = Passwords.HashToken(req.Token ?? "");
            var account = await db.People.FirstOrDefaultAsync(a => a.ResetTokenHash == hash && a.Enabled, ct);
            if (account is null || account.ResetTokenExpiresAt < DateTimeOffset.UtcNow)
                return Results.Problem("This reset link is invalid or has expired. Ask for a new one.", statusCode: StatusCodes.Status400BadRequest);
            if (NewPasswordError(req.NewPassword, null) is { } error)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["newPassword"] = [error] });

            SetPassword(account, req.NewPassword);
            Mapping.Log(db, http, "account.reset-password", account.OnRota ? account.Id : null, new { account.Email }, account.Id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).AllowAnonymous().AddEndpointFilter(AsVisitor).RequireRateLimiting(RateLimit);
    }

    /// <summary>
    /// Runs the request as nobody, even when the browser still holds someone's session: the query filters would
    /// otherwise hide people outside that person's hospital and rotas, and their sign-in or reset would fail.
    /// </summary>
    private static ValueTask<object?> AsVisitor(EndpointFilterInvocationContext ctx, EndpointFilterDelegate next)
    {
        ctx.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity());
        return next(ctx);
    }

    /// <summary>New refresh secret for the device (only its hash is kept), good for 60 days from now.</summary>
    private static string RotateRefresh(Device device)
    {
        var (secret, hash) = Passwords.NewResetToken();   // 32 random bytes, base64url, and the SHA-256 to store
        device.RefreshTokenHash = hash;
        device.RefreshExpiresAt = DateTimeOffset.UtcNow + RefreshLifetime;
        return secret;
    }

    /// <summary>The access token (the same claims as the cookie, plus the device) and the new refresh token.</summary>
    private static TokenResponse Issue(HttpContext http, Person account, Device device, string secret)
    {
        var now = DateTimeOffset.UtcNow;
        var principal = new ClaimsPrincipal(new ClaimsIdentity(
            Session.BaseClaims(account, account.FacilityId, device.Id), BearerTokenDefaults.AuthenticationScheme));
        var ticket = new AuthenticationTicket(principal,
            new AuthenticationProperties { IssuedUtc = now, ExpiresUtc = now + AccessLifetime }, BearerTokenDefaults.AuthenticationScheme);
        string access = http.RequestServices.GetRequiredService<IOptionsMonitor<BearerTokenOptions>>()
            .Get(BearerTokenDefaults.AuthenticationScheme).BearerTokenProtector.Protect(ticket);
        return new TokenResponse(access, $"{device.Id}.{secret}", (int)AccessLifetime.TotalSeconds, device.Id, account.MustChangePassword);
    }

    public static string NormalizeEmail(string? email) => (email ?? "").Trim().ToLowerInvariant();

    private static Task<Person?> CurrentAsync(RotaDbContext db, HttpContext http, CancellationToken ct)
    {
        var id = http.User.AccountId();
        // A master's own account belongs to no hospital, so it is outside the filter of the hospital they picked.
        return db.People.IgnoreQueryFilters().FirstOrDefaultAsync(a => a.Id == id, ct);
    }

    private static async Task<MeDto> ToMeAsync(RotaDbContext db, Person a, Guid? facilityId, CancellationToken ct) =>
        new(a.Id, a.Email ?? "", a.Role, a.OnRota ? a.Id : null, a.Name, a.MustChangePassword,
            facilityId is null ? null : await db.Facilities.Where(f => f.Id == facilityId)
                .Select(f => new { f.Id, f.Name, f.Code, f.District!.State!.WeekendDays }).FirstOrDefaultAsync(ct) is { } f
                ? new FacilityRef(f.Id, f.Name, f.Code, Rota.Core.Leave.BlockedDays.FromMask(f.WeekendDays)) : null,
            a.OnRota ? a.Duty : null, Mapping.DutyList(a.VisibleDuties),
            new MeCardDto(a.Department,
                a.ClinicId is { } cid ? await db.Clinics.IgnoreQueryFilters().Where(c => c.Id == cid).Select(c => c.Name).FirstOrDefaultAsync(ct) : null,
                await db.Profiles.IgnoreQueryFilters().Where(o => o.PersonId == a.Id).Select(o => o.Jawatan).FirstOrDefaultAsync(ct),
                await db.Profiles.IgnoreQueryFilters().Where(o => o.PersonId == a.Id).Select(o => o.Gred).FirstOrDefaultAsync(ct),
                a.Phone),
            Mapping.DutyList(await db.ManualDutiesAsync(facilityId, ct)));

    private static string? NewPasswordError(string? password, string? current) =>
        (password?.Length ?? 0) < Passwords.MinLength ? $"Use at least {Passwords.MinLength} characters."
        : password == current ? "Choose a password different from the current one."
        : null;

    /// <summary>Sets a password chosen by the user: clears temporary-password and reset state, ends other sessions.</summary>
    private static void SetPassword(Person a, string password)
    {
        a.PasswordHash = Passwords.Hash(password);
        a.MustChangePassword = false;
        a.TempPasswordExpiresAt = null;
        a.ResetTokenHash = null;
        a.ResetTokenExpiresAt = null;
        a.SecurityStamp = Guid.NewGuid().ToString("N");
    }
}
