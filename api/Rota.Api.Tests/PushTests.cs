using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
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

    private const string FcmToken = "fcm-token:abc_123-XYZ";
    private static readonly string ApnsToken = new('a', 64);

    /// <summary>Stands in for Google (OAuth + FCM) and Apple: records every request and answers by host with a canned reply.</summary>
    private sealed class Fake : HttpMessageHandler
    {
        public sealed record Req(string Host, string Path, Dictionary<string, string> Headers, string Body);
        public ConcurrentQueue<Req> Requests { get; } = new();
        public Func<Req, (HttpStatusCode, string)> Fcm { get; set; } = _ => (HttpStatusCode.OK, """{"name":"projects/p/messages/1"}""");
        public Func<Req, (HttpStatusCode, string)> Apns { get; set; } = _ => (HttpStatusCode.OK, "");
        public IEnumerable<Req> To(string host) => Requests.Where(r => r.Host == host);

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            string body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(ct);
            var headers = request.Headers.ToDictionary(h => h.Key.ToLowerInvariant(), h => string.Join(",", h.Value));
            var r = new Req(request.RequestUri!.Host, request.RequestUri.AbsolutePath, headers, body);
            Requests.Enqueue(r);
            var (status, text) = r.Host switch
            {
                "oauth.test" => (HttpStatusCode.OK, """{"access_token":"ya29.fake","expires_in":3600,"token_type":"Bearer"}"""),
                "fcm.googleapis.com" => Fcm(r),
                _ => Apns(r),
            };
            return new HttpResponseMessage(status) { Content = new StringContent(text, Encoding.UTF8, "application/json") };
        }
    }

    private static string ServiceAccountJson() => JsonSerializer.Serialize(new Dictionary<string, string>
    {
        ["project_id"] = "rota-test", ["client_email"] = "sender@rota-test.iam.gserviceaccount.com",
        ["private_key"] = RSA.Create(2048).ExportPkcs8PrivateKeyPem(), ["token_uri"] = "https://oauth.test/token",
    });

    private static Dictionary<string, string?> FcmSettings() => new() { ["Push:Fcm:ServiceAccountJson"] = ServiceAccountJson() };

    private static Dictionary<string, string?> ApnsSettings() => new()
    {
        ["Push:Apns:KeyId"] = "KEY1234567", ["Push:Apns:TeamId"] = "TEAM123456", ["Push:Apns:BundleId"] = "my.rota.app",
        ["Push:Apns:Key"] = ECDsa.Create(ECCurve.NamedCurves.nistP256).ExportPkcs8PrivateKeyPem(),
    };

    private WebApplicationFactory<Program> AppWith(Fake fake, params Dictionary<string, string?>[] settings) =>
        fixture.CreateApp(settings.SelectMany(d => d).ToDictionary(kv => kv.Key, kv => kv.Value)).WithWebHostBuilder(b => b.ConfigureTestServices(s =>
        {
            foreach (var name in new[] { PushSender.FcmClientName, PushSender.OAuthClientName, PushSender.ApnsClientName })
                s.AddHttpClient(name).ConfigurePrimaryHttpMessageHandler(() => fake);
        }));

    private static byte[] Unb64(string s) => Convert.FromBase64String(s.Replace('-', '+').Replace('_', '/').PadRight((s.Length + 3) / 4 * 4, '='));

    /// <summary>An officer signed in on a "phone"; returns the bearer client, the account id and the device id.</summary>
    private static async Task<(HttpClient Phone, Guid AccountId, Guid DeviceId)> PhoneAsync(WebApplicationFactory<Program> app, HttpClient admin, string name, string platform = "android")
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
        var res = await phone.PostAsJsonAsync("/api/auth/token", new TokenRequest(email, ApiFixture.OfficerPasswordText, platform, "1.0.0"));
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
        var n = new Notification { AccountId = account, Kind = kind, Title = "Dr X asks to swap on-call dates", Body = "Note: secret body", Link = "/swaps" };
        db.Notifications.Add(n);
        await db.SaveChangesAsync();
        return n.Id;
    });

    [Fact]
    public async Task Push_token_is_checked_per_platform_and_moves_between_devices()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        var (android1, _, dev1) = await PhoneAsync(app, admin, "Dr One");
        var (android2, _, dev2) = await PhoneAsync(app, admin, "Dr Two");
        var (iphone, _, dev3) = await PhoneAsync(app, admin, "Dr Three", "ios");

        Assert.Equal(HttpStatusCode.NoContent, (await SetToken(android1, FcmToken)).StatusCode);
        Assert.Equal(FcmToken, await InDb(app, db => db.Devices.Where(d => d.Id == dev1).Select(d => d.PushToken).SingleAsync()));
        Assert.Equal(HttpStatusCode.NoContent, (await SetToken(android2, FcmToken)).StatusCode);   // moves
        Assert.Null(await InDb(app, db => db.Devices.Where(d => d.Id == dev1).Select(d => d.PushToken).SingleAsync()));
        Assert.Equal(FcmToken, await InDb(app, db => db.Devices.Where(d => d.Id == dev2).Select(d => d.PushToken).SingleAsync()));
        Assert.Equal(HttpStatusCode.NoContent, (await SetToken(android2, null)).StatusCode);
        Assert.Null(await InDb(app, db => db.Devices.Where(d => d.Id == dev2).Select(d => d.PushToken).SingleAsync()));
        Assert.Equal(HttpStatusCode.NoContent, (await SetToken(android1, new string('x', 4096))).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await SetToken(iphone, ApnsToken)).StatusCode);
        Assert.Equal(ApnsToken, await InDb(app, db => db.Devices.Where(d => d.Id == dev3).Select(d => d.PushToken).SingleAsync()));

        // android: not empty, [A-Za-z0-9_:-] only, at most 4096; ios: hex, 64 to 200
        foreach (var bad in new[] { "", "has space", "ExponentPushToken[abc]", "a/b", new string('x', 4097), ApnsToken + "!" })
            Assert.Equal(HttpStatusCode.BadRequest, (await SetToken(android1, bad)).StatusCode);
        foreach (var bad in new[] { "", FcmToken, new string('a', 63), new string('a', 201), new string('g', 64) })
            Assert.Equal(HttpStatusCode.BadRequest, (await SetToken(iphone, bad)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await SetToken(iphone, new string('F', 200))).StatusCode);

        Assert.Equal(HttpStatusCode.NotFound, (await SetToken(admin, FcmToken)).StatusCode);   // cookie session: no device
        Assert.Equal(HttpStatusCode.Unauthorized, (await SetToken(app.CreateClient(), FcmToken)).StatusCode);
    }

    [Fact]
    public async Task Fcm_message_has_the_expo_format_and_the_oauth_token_is_fetched_once()
    {
        var fake = new Fake();
        await using var app = AppWith(fake, FcmSettings());
        var admin = await ApiFixture.AdminClientAsync(app);
        var (phone, account, _) = await PhoneAsync(app, admin, "Dr Push");
        await SetToken(phone, FcmToken);
        long id = await Add(app, account, Notifier.SwapRequest);
        await Add(app, account, Notifier.Feedback);   // not a push kind (admins only)

        await Run(app);
        var sent = Assert.Single(fake.To("fcm.googleapis.com"));
        Assert.Equal("/v1/projects/rota-test/messages:send", sent.Path);
        Assert.Equal("Bearer ya29.fake", sent.Headers["authorization"]);
        var m = JsonDocument.Parse(sent.Body).RootElement.GetProperty("message");
        Assert.Equal(FcmToken, m.GetProperty("token").GetString());
        Assert.Equal("Dr X asks to swap on-call dates", m.GetProperty("notification").GetProperty("title").GetString());
        Assert.Equal("Note: secret body", m.GetProperty("notification").GetProperty("body").GetString());
        Assert.Equal("HIGH", m.GetProperty("android").GetProperty("priority").GetString());
        Assert.Equal("default", m.GetProperty("android").GetProperty("notification").GetProperty("channel_id").GetString());
        Assert.Equal("default", m.GetProperty("android").GetProperty("notification").GetProperty("sound").GetString());
        var data = m.GetProperty("data");
        Assert.Equal("default", data.GetProperty("channelId").GetString());
        Assert.Equal("Note: secret body", data.GetProperty("message").GetString());
        var inner = JsonDocument.Parse(data.GetProperty("body").GetString()!).RootElement;   // what the app reads as content.data
        Assert.Equal(id, inner.GetProperty("notificationId").GetInt64());
        Assert.Equal(Notifier.SwapRequest, inner.GetProperty("kind").GetString());
        Assert.Equal("/swaps", inner.GetProperty("link").GetString());
        Assert.Equal(0, await InDb(app, db => db.Notifications.CountAsync(n => n.PushedAt == null)));

        // the token request is a signed RS256 JWT bearer grant
        var oauth = Assert.Single(fake.To("oauth.test"));
        Assert.Contains("grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer", oauth.Body);
        var jwt = Uri.UnescapeDataString(oauth.Body.Split("assertion=")[1]).Split('.');
        var claims = JsonDocument.Parse(Unb64(jwt[1])).RootElement;
        Assert.Equal("sender@rota-test.iam.gserviceaccount.com", claims.GetProperty("iss").GetString());
        Assert.Equal("https://www.googleapis.com/auth/firebase.messaging", claims.GetProperty("scope").GetString());
        Assert.Equal("https://oauth.test/token", claims.GetProperty("aud").GetString());
        Assert.Equal(3600, claims.GetProperty("exp").GetInt64() - claims.GetProperty("iat").GetInt64());

        await Add(app, account, Notifier.Published);
        await Run(app);
        Assert.Equal(2, fake.To("fcm.googleapis.com").Count());
        Assert.Single(fake.To("oauth.test"));   // reused
    }

    [Fact]
    public async Task Apns_request_has_the_headers_alert_badge_and_data()
    {
        var fake = new Fake();
        await using var app = AppWith(fake, ApnsSettings());
        var admin = await ApiFixture.AdminClientAsync(app);
        var (phone, account, _) = await PhoneAsync(app, admin, "Dr Apple", "ios");
        await SetToken(phone, ApnsToken);
        long id = await Add(app, account, Notifier.SwapRequest);
        await Add(app, account, Notifier.Feedback);

        await Run(app);
        var sent = Assert.Single(fake.To("api.push.apple.com"));
        Assert.Equal("/3/device/" + ApnsToken, sent.Path);
        Assert.Equal("my.rota.app", sent.Headers["apns-topic"]);
        Assert.Equal("alert", sent.Headers["apns-push-type"]);
        Assert.Equal("10", sent.Headers["apns-priority"]);
        string[] jwt = sent.Headers["authorization"].Split(' ')[1].Split('.');
        Assert.StartsWith("bearer ", sent.Headers["authorization"]);
        var head = JsonDocument.Parse(Unb64(jwt[0])).RootElement;
        Assert.Equal("ES256", head.GetProperty("alg").GetString());
        Assert.Equal("KEY1234567", head.GetProperty("kid").GetString());
        var claims = JsonDocument.Parse(Unb64(jwt[1])).RootElement;
        Assert.Equal("TEAM123456", claims.GetProperty("iss").GetString());
        Assert.Equal(64, Unb64(jwt[2]).Length);   // r||s
        var p = JsonDocument.Parse(sent.Body).RootElement;
        var aps = p.GetProperty("aps");
        Assert.Equal("Dr X asks to swap on-call dates", aps.GetProperty("alert").GetProperty("title").GetString());
        Assert.Equal("Note: secret body", aps.GetProperty("alert").GetProperty("body").GetString());
        Assert.Equal("default", aps.GetProperty("sound").GetString());
        Assert.Equal(2, aps.GetProperty("badge").GetInt32());
        Assert.Equal(id, p.GetProperty("body").GetProperty("notificationId").GetInt64());   // the app reads this as content.data
        Assert.Equal(Notifier.SwapRequest, p.GetProperty("body").GetProperty("kind").GetString());
        Assert.Equal("/swaps", p.GetProperty("body").GetProperty("link").GetString());

        await Add(app, account, Notifier.Published);
        await Run(app);
        Assert.Equal(sent.Headers["authorization"], fake.To("api.push.apple.com").Last().Headers["authorization"]);   // provider token reused
    }

    [Fact]
    public async Task Sandbox_setting_uses_the_apple_sandbox_host()
    {
        var fake = new Fake();
        await using var app = AppWith(fake, ApnsSettings(), new() { ["Push:Apns:Sandbox"] = "true" });
        var admin = await ApiFixture.AdminClientAsync(app);
        var (phone, account, _) = await PhoneAsync(app, admin, "Dr Sand", "ios");
        await SetToken(phone, ApnsToken);
        await Add(app, account, Notifier.Published);
        await Run(app);
        Assert.Single(fake.To("api.sandbox.push.apple.com"));
    }

    [Fact]
    public async Task Dead_tokens_are_cleared_on_unregistered_and_410()
    {
        var fake = new Fake
        {
            Fcm = _ => (HttpStatusCode.NotFound, """{"error":{"code":404,"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}"""),
            Apns = _ => (HttpStatusCode.Gone, """{"reason":"Unregistered"}"""),
        };
        await using var app = AppWith(fake, FcmSettings(), ApnsSettings());
        var admin = await ApiFixture.AdminClientAsync(app);
        var (android, a1, dev1) = await PhoneAsync(app, admin, "Dr Droid");
        var (iphone, a2, dev2) = await PhoneAsync(app, admin, "Dr Phone", "ios");
        await SetToken(android, FcmToken);
        await SetToken(iphone, ApnsToken);
        await Add(app, a1, Notifier.Published);
        await Add(app, a2, Notifier.Published);

        await Run(app);
        Assert.Null(await InDb(app, db => db.Devices.Where(d => d.Id == dev1).Select(d => d.PushToken).SingleAsync()));
        Assert.Null(await InDb(app, db => db.Devices.Where(d => d.Id == dev2).Select(d => d.PushToken).SingleAsync()));
        Assert.Equal(0, await InDb(app, db => db.Notifications.CountAsync(n => n.PushedAt == null)));   // permanent: not retried
    }

    [Fact]
    public async Task Bad_device_token_400_clears_but_other_400_keeps_the_token()
    {
        var fake = new Fake { Apns = _ => (HttpStatusCode.BadRequest, """{"reason":"BadDeviceToken"}""") };
        await using var app = AppWith(fake, ApnsSettings());
        var admin = await ApiFixture.AdminClientAsync(app);
        var (phone, account, dev) = await PhoneAsync(app, admin, "Dr Bad", "ios");
        await SetToken(phone, ApnsToken);
        await Add(app, account, Notifier.Published);
        await Run(app);
        Assert.Null(await InDb(app, db => db.Devices.Where(d => d.Id == dev).Select(d => d.PushToken).SingleAsync()));

        await SetToken(phone, ApnsToken);
        fake.Apns = _ => (HttpStatusCode.BadRequest, """{"reason":"PayloadTooLarge"}""");
        await Add(app, account, Notifier.Published);
        await Run(app);
        Assert.Equal(ApnsToken, await InDb(app, db => db.Devices.Where(d => d.Id == dev).Select(d => d.PushToken).SingleAsync()));
    }

    [Fact]
    public async Task Transient_failure_leaves_the_notice_unpushed_and_it_is_retried()
    {
        var fake = new Fake { Fcm = _ => (HttpStatusCode.ServiceUnavailable, """{"error":{"status":"UNAVAILABLE"}}""") };
        await using var app = AppWith(fake, FcmSettings());
        var admin = await ApiFixture.AdminClientAsync(app);
        var (phone, account, dev) = await PhoneAsync(app, admin, "Dr Retry");
        await SetToken(phone, FcmToken);
        await Add(app, account, Notifier.Published);

        await Run(app);
        Assert.Equal(1, await InDb(app, db => db.Notifications.CountAsync(n => n.PushedAt == null)));
        Assert.Equal(FcmToken, await InDb(app, db => db.Devices.Where(d => d.Id == dev).Select(d => d.PushToken).SingleAsync()));

        fake.Fcm = _ => (HttpStatusCode.TooManyRequests, "{}");
        await Run(app);
        Assert.Equal(1, await InDb(app, db => db.Notifications.CountAsync(n => n.PushedAt == null)));

        fake.Fcm = _ => (HttpStatusCode.OK, "{}");
        await Run(app);
        Assert.Equal(3, fake.To("fcm.googleapis.com").Count());
        Assert.Equal(0, await InDb(app, db => db.Notifications.CountAsync(n => n.PushedAt == null)));
    }

    [Fact]
    public async Task One_run_handles_several_accounts_on_both_platforms_and_caps_a_flood()
    {
        var fake = new Fake();
        await using var app = AppWith(fake, FcmSettings(), ApnsSettings());
        var admin = await ApiFixture.AdminClientAsync(app);
        var (p1, a1, _) = await PhoneAsync(app, admin, "Dr A");
        var (p2, a2, _) = await PhoneAsync(app, admin, "Dr B", "ios");
        var (p3, a3, _) = await PhoneAsync(app, admin, "Dr C");
        await SetToken(p1, FcmToken);
        await SetToken(p2, ApnsToken);
        await SetToken(p3, "fcm-token:other");
        long last = 0;
        for (int i = 0; i < 8; i++) last = await Add(app, a1, Notifier.Published);   // a flood for one person
        await Add(app, a2, Notifier.Locked);
        await Add(app, a3, Notifier.Locked);

        await Run(app);
        Assert.Equal(6, fake.To("fcm.googleapis.com").Count());   // 5 newest for A + 1 for C
        Assert.Single(fake.To("api.push.apple.com"));
        var ids = fake.To("fcm.googleapis.com").Where(r => r.Body.Contains(FcmToken))
            .Select(r => JsonDocument.Parse(JsonDocument.Parse(r.Body).RootElement.GetProperty("message").GetProperty("data").GetProperty("body").GetString()!).RootElement.GetProperty("notificationId").GetInt64());
        Assert.Contains(last, ids);
        Assert.Equal(5, ids.Count());
        Assert.Equal(0, await InDb(app, db => db.Notifications.CountAsync(n => n.PushedAt == null)));   // the rest stay in the Inbox only
    }

    [Fact]
    public async Task A_platform_without_config_is_marked_pushed_without_sending()
    {
        var fake = new Fake();
        await using var app = AppWith(fake);   // neither FCM nor APNs configured
        var admin = await ApiFixture.AdminClientAsync(app);
        var (p1, a1, _) = await PhoneAsync(app, admin, "Dr NoFcm");
        var (p2, a2, _) = await PhoneAsync(app, admin, "Dr NoApns", "ios");
        await SetToken(p1, FcmToken);
        await SetToken(p2, ApnsToken);
        await Add(app, a1, Notifier.Published);
        await Add(app, a2, Notifier.Published);

        await Run(app);
        Assert.Empty(fake.Requests);
        Assert.Equal(0, await InDb(app, db => db.Notifications.CountAsync(n => n.PushedAt == null)));
    }

    [Fact]
    public async Task Other_kinds_and_accounts_without_a_token_are_marked_without_sending()
    {
        var fake = new Fake();
        await using var app = AppWith(fake, FcmSettings());
        var admin = await ApiFixture.AdminClientAsync(app);
        var (_, account, _) = await PhoneAsync(app, admin, "Dr Quiet");
        await Add(app, account, Notifier.Points);
        await Add(app, account, Notifier.ShiftChanged);   // push kind, but the phone has no token

        await Run(app);
        Assert.Empty(fake.Requests);
        Assert.Equal(0, await InDb(app, db => db.Notifications.CountAsync(n => n.PushedAt == null)));
    }

    [Fact]
    public async Task A_new_notice_wakes_the_sender_through_postgres_notify()
    {
        var fake = new Fake();
        await using var app = AppWith(fake, FcmSettings(), new() { ["Push:Enabled"] = "true", ["Push:FallbackSeconds"] = "3600" });
        var admin = await ApiFixture.AdminClientAsync(app);
        var (phone, account, _) = await PhoneAsync(app, admin, "Dr Wake");
        await SetToken(phone, FcmToken);
        await Task.Delay(1500);   // the sender ran once at start and now waits for a NOTIFY (the fallback is an hour away)
        Assert.Empty(fake.To("fcm.googleapis.com"));

        await Add(app, account, Notifier.Published);
        var watch = System.Diagnostics.Stopwatch.StartNew();
        while (!fake.To("fcm.googleapis.com").Any() && watch.Elapsed < TimeSpan.FromSeconds(10)) await Task.Delay(50);
        Assert.Single(fake.To("fcm.googleapis.com"));
        Assert.True(watch.Elapsed < TimeSpan.FromSeconds(2), $"took {watch.Elapsed}");
    }

    [Fact]
    public async Task Migration_marks_existing_notifications_as_pushed()
    {
        // The migration runs UPDATE ... SET "PushedAt" = now() on existing rows; replay that against a fresh row.
        var fake = new Fake();
        await using var app = AppWith(fake, FcmSettings());
        var admin = await ApiFixture.AdminClientAsync(app);
        var (phone, account, _) = await PhoneAsync(app, admin, "Dr Old");
        await SetToken(phone, FcmToken);
        await Add(app, account, Notifier.SwapRequest);
        await InDb(app, db => db.Database.ExecuteSqlRawAsync("UPDATE notifications SET \"PushedAt\" = now();"));

        await Run(app);
        Assert.Empty(fake.Requests);
    }
}
