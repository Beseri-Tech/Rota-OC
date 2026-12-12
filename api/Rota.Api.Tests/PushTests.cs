using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Rota.Api.Data;
using Rota.Api.Services;

namespace Rota.Api.Tests;

public class PushTests(ApiFixture fixture) : IClassFixture<ApiFixture>
{
    private sealed record Tokens(string AccessToken, string RefreshToken, int ExpiresIn, Guid DeviceId, bool MustChangePassword);

    /// <summary>Stands in for exp.host: records the request bodies and answers with a canned status and body.</summary>
    private sealed class FakeExpo : HttpMessageHandler
    {
        public List<string> Bodies { get; } = [];
        public List<AuthenticationHeaderValue?> Auth { get; } = [];
        public HttpStatusCode Status { get; set; } = HttpStatusCode.OK;
        public Func<int, string> Reply { get; set; } = n => $$"""{"data":[{{string.Join(",", Enumerable.Repeat("""{"status":"ok"}""", n))}}]}""";

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            string body = await request.Content!.ReadAsStringAsync(ct);
            Bodies.Add(body);
            Auth.Add(request.Headers.Authorization);
            int n = JsonDocument.Parse(body).RootElement.GetArrayLength();
            return new HttpResponseMessage(Status) { Content = new StringContent(Reply(n), Encoding.UTF8, "application/json") };
        }
    }

    private WebApplicationFactory<Program> AppWith(FakeExpo expo, Dictionary<string, string?>? settings = null) =>
        fixture.CreateApp(settings).WithWebHostBuilder(b => b.ConfigureTestServices(s =>
            s.AddHttpClient(PushSender.ClientName).ConfigurePrimaryHttpMessageHandler(() => expo)));

    /// <summary>An officer signed in on a "phone"; returns the bearer client, the account id and the device id.</summary>
    private static async Task<(HttpClient Phone, Guid AccountId, Guid DeviceId)> PhoneAsync(WebApplicationFactory<Program> app, HttpClient admin, string name)
    {
        string email = ApiFixture.EmailFor(name);
        var saved = (await (await admin.PostAsJsonAsync("/api/admin/people", new UpsertPersonRequest(name, null, Email: email), ApiFixture.Json))
            .Content.ReadFromJsonAsync<SavePersonResult>(ApiFixture.Json))!;
        using (var scope = app.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<RotaDbContext>();
            var p = await db.People.FindAsync(saved.Id);
            p!.PasswordHash = Rota.Api.Auth.Passwords.Hash(ApiFixture.OfficerPasswordText);
            p.MustChangePassword = false;
            await db.SaveChangesAsync();
        }
        var phone = app.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        var res = await phone.PostAsJsonAsync("/api/auth/token", new TokenRequest(email, ApiFixture.OfficerPasswordText, "ios", "1.0.0"));
        res.EnsureSuccessStatusCode();
        var t = (await res.Content.ReadFromJsonAsync<Tokens>(ApiFixture.Json))!;
        phone.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", t.AccessToken);
        return (phone, saved.Id, t.DeviceId);
    }

    private static Task<HttpResponseMessage> SetToken(HttpClient c, string? token) =>
        c.PutAsJsonAsync("/api/devices/me/push-token", new { token });

    private static async Task<T> InDb<T>(WebApplicationFactory<Program> app, Func<RotaDbContext, Task<T>> f)
    {
        using var scope = app.Services.CreateScope();
        return await f(scope.ServiceProvider.GetRequiredService<RotaDbContext>());
    }

    private static Task Run(WebApplicationFactory<Program> app) =>
        app.Services.GetRequiredService<PushSender>().RunOnceAsync(CancellationToken.None);

    private static Task<long> Add(WebApplicationFactory<Program> app, Guid account, string kind) => InDb(app, async db =>
    {
        var n = new Notification { AccountId = account, Kind = kind, Title = "Dr X rejected: private reason", Body = "secret body", Link = "/swaps" };
        db.Notifications.Add(n);
        await db.SaveChangesAsync();
        return n.Id;
    });

    [Fact]
    public async Task Push_token_can_be_set_cleared_and_moves_between_devices()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        var (phone1, _, dev1) = await PhoneAsync(app, admin, "Dr One");
        var (phone2, _, dev2) = await PhoneAsync(app, admin, "Dr Two");

        Assert.Equal(HttpStatusCode.NoContent, (await SetToken(phone1, "ExponentPushToken[abc]")).StatusCode);
        Assert.Equal("ExponentPushToken[abc]", await InDb(app, db => db.Devices.Where(d => d.Id == dev1).Select(d => d.PushToken).SingleAsync()));

        Assert.Equal(HttpStatusCode.NoContent, (await SetToken(phone2, "ExpoPushToken[abc]")).StatusCode);   // other spelling, other token
        Assert.Equal(HttpStatusCode.NoContent, (await SetToken(phone2, "ExponentPushToken[abc]")).StatusCode);   // moves
        Assert.Null(await InDb(app, db => db.Devices.Where(d => d.Id == dev1).Select(d => d.PushToken).SingleAsync()));
        Assert.Equal("ExponentPushToken[abc]", await InDb(app, db => db.Devices.Where(d => d.Id == dev2).Select(d => d.PushToken).SingleAsync()));

        Assert.Equal(HttpStatusCode.NoContent, (await SetToken(phone2, null)).StatusCode);
        Assert.Null(await InDb(app, db => db.Devices.Where(d => d.Id == dev2).Select(d => d.PushToken).SingleAsync()));

        foreach (var bad in new[] { "", "not-a-token", "ExponentPushToken[]", "ExponentPushToken[" + new string('x', 200) + "]" })
            Assert.Equal(HttpStatusCode.BadRequest, (await SetToken(phone1, bad)).StatusCode);

        Assert.Equal(HttpStatusCode.NotFound, (await SetToken(admin, "ExponentPushToken[abc]")).StatusCode);   // cookie session: no device
        Assert.Equal(HttpStatusCode.Unauthorized, (await SetToken(app.CreateClient(), "ExponentPushToken[abc]")).StatusCode);
    }

    [Fact]
    public async Task Sender_pushes_once_with_generic_text_badge_and_data()
    {
        var expo = new FakeExpo();
        await using var app = AppWith(expo, new() { ["Push:ExpoAccessToken"] = "test-access" });
        var admin = await ApiFixture.AdminClientAsync(app);
        var (phone, account, _) = await PhoneAsync(app, admin, "Dr Push");
        await SetToken(phone, "ExponentPushToken[abc]");
        long id = await Add(app, account, Notifier.SwapRequest);
        await Add(app, account, Notifier.Feedback);   // not a push kind (admins only), still unread

        await Run(app);
        Assert.Single(expo.Bodies);
        Assert.Equal("test-access", expo.Auth[0]?.Parameter);
        var msg = JsonDocument.Parse(expo.Bodies[0]).RootElement[0];
        Assert.Equal("ExponentPushToken[abc]", msg.GetProperty("to").GetString());
        Assert.Equal("New swap request", msg.GetProperty("title").GetString());
        Assert.Equal("Open Rota-OC to respond.", msg.GetProperty("body").GetString());
        Assert.Equal("default", msg.GetProperty("sound").GetString());
        Assert.Equal(2, msg.GetProperty("badge").GetInt32());
        Assert.Equal(id, msg.GetProperty("data").GetProperty("notificationId").GetInt64());
        Assert.Equal("/swaps", msg.GetProperty("data").GetProperty("link").GetString());
        Assert.Equal(Notifier.SwapRequest, msg.GetProperty("data").GetProperty("kind").GetString());   // the app routes by it
        Assert.DoesNotContain("secret body", expo.Bodies[0]);
        Assert.DoesNotContain("private reason", expo.Bodies[0]);
        Assert.Equal(0, await InDb(app, db => db.Notifications.CountAsync(n => n.PushedAt == null)));

        await Run(app);
        Assert.Single(expo.Bodies);   // nothing left to push
    }

    [Fact]
    public async Task A_backlog_sends_at_most_100_messages_newest_first_and_marks_the_rest()
    {
        var expo = new FakeExpo();
        await using var app = AppWith(expo);
        var admin = await ApiFixture.AdminClientAsync(app);
        var (phone, account, _) = await PhoneAsync(app, admin, "Dr Backlog");
        await SetToken(phone, "ExponentPushToken[many]");
        long last = 0;
        for (int i = 0; i < 120; i++) last = await Add(app, account, Notifier.Published);

        await Run(app);
        Assert.Single(expo.Bodies);
        var sent = JsonDocument.Parse(expo.Bodies[0]).RootElement;
        Assert.Equal(100, sent.GetArrayLength());   // Expo's per-request limit
        Assert.Equal(last, sent[0].GetProperty("data").GetProperty("notificationId").GetInt64());
        Assert.Equal(0, await InDb(app, db => db.Notifications.CountAsync(n => n.PushedAt == null)));
    }

    [Fact]
    public async Task Failed_request_is_retried_and_DeviceNotRegistered_clears_the_token()
    {
        var expo = new FakeExpo { Status = HttpStatusCode.BadGateway };
        await using var app = AppWith(expo);
        var admin = await ApiFixture.AdminClientAsync(app);
        var (phone, account, dev) = await PhoneAsync(app, admin, "Dr Retry");
        await SetToken(phone, "ExponentPushToken[abc]");
        await Add(app, account, Notifier.Published);

        await Run(app);
        Assert.Equal(1, await InDb(app, db => db.Notifications.CountAsync(n => n.PushedAt == null)));

        expo.Status = HttpStatusCode.OK;
        expo.Reply = _ => """{"data":[{"status":"error","message":"gone","details":{"error":"DeviceNotRegistered"}}]}""";
        await Run(app);
        Assert.Equal(2, expo.Bodies.Count);
        Assert.Equal(0, await InDb(app, db => db.Notifications.CountAsync(n => n.PushedAt == null)));
        Assert.Null(await InDb(app, db => db.Devices.Where(d => d.Id == dev).Select(d => d.PushToken).SingleAsync()));
    }

    [Fact]
    public async Task Other_kinds_and_accounts_without_a_token_are_marked_without_sending()
    {
        var expo = new FakeExpo();
        await using var app = AppWith(expo);
        var admin = await ApiFixture.AdminClientAsync(app);
        var (phone, account, _) = await PhoneAsync(app, admin, "Dr Quiet");
        await Add(app, account, Notifier.Points);
        await Add(app, account, Notifier.ShiftChanged);   // push kind, but the phone has no token

        await Run(app);
        Assert.Empty(expo.Bodies);
        Assert.Equal(0, await InDb(app, db => db.Notifications.CountAsync(n => n.PushedAt == null)));
        _ = phone;
    }

    [Fact]
    public async Task Migration_marks_existing_notifications_as_pushed()
    {
        // The migration runs UPDATE ... SET "PushedAt" = now() on existing rows; replay that against a fresh row.
        var expo = new FakeExpo();
        await using var app = AppWith(expo);
        var admin = await ApiFixture.AdminClientAsync(app);
        var (phone, account, _) = await PhoneAsync(app, admin, "Dr Old");
        await SetToken(phone, "ExponentPushToken[abc]");
        await Add(app, account, Notifier.SwapRequest);
        await InDb(app, db => db.Database.ExecuteSqlRawAsync("UPDATE notifications SET \"PushedAt\" = now();"));

        await Run(app);
        Assert.Empty(expo.Bodies);
    }
}
