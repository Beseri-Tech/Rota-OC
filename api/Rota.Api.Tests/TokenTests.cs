using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Rota.Api.Data;

namespace Rota.Api.Tests;

public class TokenTests(ApiFixture fixture) : IClassFixture<ApiFixture>
{
    private sealed record Tokens(string AccessToken, string RefreshToken, int ExpiresIn, Guid DeviceId, bool MustChangePassword);

    private static HttpClient Plain(WebApplicationFactory<Program> app) =>
        app.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });

    private static Task<HttpResponseMessage> Get(HttpClient c, string url, string? token)
    {
        var req = new HttpRequestMessage(HttpMethod.Get, url);
        if (token is not null) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return c.SendAsync(req);
    }

    private static Task<HttpResponseMessage> Post(HttpClient c, string url, object body, string? token = null)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, url) { Content = JsonContent.Create(body) };
        if (token is not null) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return c.SendAsync(req);
    }

    private static async Task<Tokens> SignIn(HttpClient c, string email, string password)
    {
        var res = await Post(c, "/api/auth/token", new TokenRequest(email, password, "ios", "1.0.0"));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<Tokens>(ApiFixture.Json))!;
    }

    private static Task<HttpResponseMessage> Refresh(HttpClient c, string token) => Post(c, "/api/auth/token/refresh", new RefreshRequest(token));

    private static async Task<Tokens> RefreshOk(HttpClient c, string token)
    {
        var res = await Refresh(c, token);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<Tokens>(ApiFixture.Json))!;
    }

    /// <summary>An invited officer who has not yet changed the temporary password.</summary>
    private static async Task<(Guid Id, string Email, string Temp)> InviteAsync(HttpClient admin, string name)
    {
        string email = ApiFixture.EmailFor(name);
        var res = await admin.PostAsJsonAsync("/api/admin/people", new UpsertPersonRequest(name, null, Email: email), ApiFixture.Json);
        res.EnsureSuccessStatusCode();
        var saved = (await res.Content.ReadFromJsonAsync<SavePersonResult>(ApiFixture.Json))!;
        return (saved.Id, email, saved.Invite!.TempPassword!);
    }

    private static async Task ChangeAsync(WebApplicationFactory<Program> app, Guid id, Action<Person> change)
    {
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<RotaDbContext>();
        var p = await db.People.FindAsync(id);
        change(p!);
        await db.SaveChangesAsync();
    }

    [Fact]
    public async Task Phone_journey_from_temporary_password_to_the_rota()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        var (_, email, temp) = await InviteAsync(admin, "Dr Phone");
        var phone = Plain(app);

        var first = await SignIn(phone, email, temp);
        Assert.True(first.MustChangePassword);
        Assert.Equal(900, first.ExpiresIn);
        Assert.Equal(HttpStatusCode.OK, (await Get(phone, "/api/auth/me", first.AccessToken)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Get(phone, "/api/periods", first.AccessToken)).StatusCode);

        var change = await Post(phone, "/api/auth/change-password", new ChangePasswordRequest(temp, ApiFixture.OfficerPasswordText), first.AccessToken);
        Assert.Equal(HttpStatusCode.OK, change.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Get(phone, "/api/auth/me", first.AccessToken)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Refresh(phone, first.RefreshToken)).StatusCode);

        var second = await SignIn(phone, email, ApiFixture.OfficerPasswordText);
        Assert.False(second.MustChangePassword);
        Assert.Equal(HttpStatusCode.OK, (await Get(phone, "/api/auth/me", second.AccessToken)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Get(phone, "/api/periods", second.AccessToken)).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(phone, "/api/auth/token", new TokenRequest(email, "wrong-password-1", "ios", "1.0.0"))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Post(phone, "/api/auth/token/revoke", new { }, second.AccessToken)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Refresh(phone, second.RefreshToken)).StatusCode);
    }

    [Fact]
    public async Task Refresh_rotates_and_a_replayed_token_revokes_the_device()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        var (id, email, temp) = await InviteAsync(admin, "Dr Rotate");
        var phone = Plain(app);
        await ChangeAsync(app, id, p => { p.PasswordHash = Rota.Api.Auth.Passwords.Hash("officer-password-123"); p.MustChangePassword = false; });

        var t1 = await SignIn(phone, email, "officer-password-123");
        var t2 = await RefreshOk(phone, t1.RefreshToken);
        Assert.NotEqual(t1.RefreshToken, t2.RefreshToken);
        Assert.Equal(t1.DeviceId, t2.DeviceId);
        Assert.Equal(HttpStatusCode.OK, (await Get(phone, "/api/periods", t2.AccessToken)).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await Refresh(phone, t1.RefreshToken)).StatusCode);   // replay
        Assert.Equal(HttpStatusCode.Unauthorized, (await Refresh(phone, t2.RefreshToken)).StatusCode);   // device is gone
    }

    [Fact]
    public async Task Disabled_or_left_accounts_are_refused_at_once()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        var phone = Plain(app);
        var (a, ea, _) = await InviteAsync(admin, "Dr Disabled");
        var (b, eb, _) = await InviteAsync(admin, "Dr Left");
        foreach (var id in new[] { a, b })
            await ChangeAsync(app, id, p => { p.PasswordHash = Rota.Api.Auth.Passwords.Hash("officer-password-123"); p.MustChangePassword = false; });

        var ta = await SignIn(phone, ea, "officer-password-123");
        Assert.Equal(HttpStatusCode.OK, (await Get(phone, "/api/periods", ta.AccessToken)).StatusCode);   // now cached as fine
        await ChangeAsync(app, a, p => p.Enabled = false);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Get(phone, "/api/periods", ta.AccessToken)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Refresh(phone, ta.RefreshToken)).StatusCode);

        var tb = await SignIn(phone, eb, "officer-password-123");
        await ChangeAsync(app, b, p => p.Status = OfficerStatus.Left);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Refresh(phone, tb.RefreshToken)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Get(phone, "/api/periods", tb.AccessToken)).StatusCode);
    }

    [Fact]
    public async Task Old_app_versions_get_426_and_the_web_is_never_blocked()
    {
        await using var app = fixture.CreateApp(new() { ["App:MinMobileVersion"] = "1.2.0" });
        var c = Plain(app);

        async Task<HttpResponseMessage> Call(string url, string? version)
        {
            var req = new HttpRequestMessage(HttpMethod.Get, url);
            if (version is not null) req.Headers.Add("X-App-Version", version);
            return await c.SendAsync(req);
        }

        var old = await Call("/api/periods", "1.1.9");
        Assert.Equal((HttpStatusCode)426, old.StatusCode);
        Assert.Contains("update-required", await old.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.Unauthorized, (await Call("/api/periods", "1.2.0")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Call("/api/periods", null)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Call("/api/health", "0.1.0")).StatusCode);
    }

    [Fact]
    public async Task Cookie_login_still_works()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/api/periods")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/api/auth/me")).StatusCode);
    }
}
