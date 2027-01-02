using System.Net;
using System.Net.Http.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc.Testing;
using Rota.Api.Data;

namespace Rota.Api.Tests;

public class AuthTests(ApiFixture fixture) : IClassFixture<ApiFixture>
{
    private static async Task<T> Read<T>(HttpResponseMessage res)
    {
        if (!res.IsSuccessStatusCode)
            Assert.Fail($"{(int)res.StatusCode} {res.ReasonPhrase}: {await res.Content.ReadAsStringAsync()}");
        return (await res.Content.ReadFromJsonAsync<T>(ApiFixture.Json))!;
    }

    private static async Task<List<AdminPersonDto>> SeedPeopleAsync(HttpClient admin, int count)
    {
        var names = string.Join("\n", Enumerable.Range(1, count).Select(i => $"Dr Auth {i}"));
        await ApiFixture.AddPeopleAsync(admin, names);
        return await Read<List<AdminPersonDto>>(await admin.GetAsync("/api/admin/people"));
    }

    private static HttpClient NewClient(WebApplicationFactory<Program> app) =>
        app.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });

    [Fact]
    public async Task Spoofed_forwarding_headers_do_not_dodge_the_sign_in_limit()
    {
        // No App:TrustedProxies, so forwarded headers are ignored. (A trusted-proxy case needs a real RemoteIpAddress, which TestServer doesn't set.)
        await using var app = fixture.CreateApp(new() { ["Auth:AttemptsPerMinute"] = "5" });
        var client = NewClient(app);
        var statuses = new List<HttpStatusCode>();
        for (var i = 1; i <= 6; i++)
        {
            var req = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login") { Content = JsonContent.Create(new { email = ApiFixture.AdminEmail, password = "wrong" }) };
            req.Headers.Add("CF-Connecting-IP", $"203.0.113.{i}");
            req.Headers.Add("X-Forwarded-For", $"198.51.100.{i}");
            statuses.Add((await client.SendAsync(req)).StatusCode);
        }
        Assert.Equal(HttpStatusCode.TooManyRequests, statuses[5]);
    }

    [Fact]
    public async Task Only_the_configured_web_origin_may_call_the_api_with_the_cookie()
    {
        await using var app = fixture.CreateApp(new() { ["App:WebOrigin"] = "https://rota.example.com/" });
        var client = NewClient(app);

        async Task<HttpResponseMessage> PreflightAsync(string origin)
        {
            var req = new HttpRequestMessage(HttpMethod.Options, "/api/auth/login");
            req.Headers.Add("Origin", origin);
            req.Headers.Add("Access-Control-Request-Method", "POST");
            req.Headers.Add("Access-Control-Request-Headers", "content-type");
            return await client.SendAsync(req);
        }

        var allowed = await PreflightAsync("https://rota.example.com");
        Assert.Equal("https://rota.example.com", allowed.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.Equal("true", allowed.Headers.GetValues("Access-Control-Allow-Credentials").Single());

        var other = await PreflightAsync("https://evil.example.net");
        Assert.False(other.Headers.Contains("Access-Control-Allow-Origin"));
    }

    [Fact]
    public async Task Everything_needs_login_except_the_login_itself()
    {
        await using var app = fixture.CreateApp();
        var anon = NewClient(app);

        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/people")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/periods")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await anon.GetAsync("/api/health")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await anon.PostAsJsonAsync("/api/auth/forgot", new ForgotPasswordRequest("nobody@x.com"))).StatusCode);
    }

    [Fact]
    public async Task Invited_officer_must_replace_the_temporary_password_before_using_the_app()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);

        // An officer and their sign-in are one record: adding someone needs an email and invites them; emails are unique.
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/admin/people",
            new UpsertPersonRequest("Dr A", null), ApiFixture.Json)).StatusCode);
        var person = await Read<SavePersonResult>(await admin.PostAsJsonAsync("/api/admin/people",
            new UpsertPersonRequest("Dr A", null, Email: " A@Test.Local "), ApiFixture.Json));
        var invite = person.Invite!;
        Assert.False(invite.EmailSent);   // no SMTP in tests, so the admin gets the temporary password
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/admin/people",
            new UpsertPersonRequest("Dr B", null, Email: "a@test.local", Role: AccountRole.Supervisor), ApiFixture.Json)).StatusCode);

        var officer = NewClient(app);
        var me = await Read<MeDto>(await officer.PostAsJsonAsync("/api/auth/login", new { email = "a@test.local", password = invite.TempPassword }));
        Assert.True(me.MustChangePassword);
        Assert.Equal(HttpStatusCode.Forbidden, (await officer.GetAsync("/api/periods")).StatusCode);

        Assert.Equal(HttpStatusCode.BadRequest, (await officer.PostAsJsonAsync("/api/auth/change-password",
            new ChangePasswordRequest(invite.TempPassword!, "short"))).StatusCode);
        me = await Read<MeDto>(await officer.PostAsJsonAsync("/api/auth/change-password",
            new ChangePasswordRequest(invite.TempPassword!, "a-much-better-password")));
        Assert.False(me.MustChangePassword);
        Assert.Equal((person.Id, AccountRole.Officer), (me.PersonId, me.Role));
        Assert.Equal(HttpStatusCode.OK, (await officer.GetAsync("/api/periods")).StatusCode);
    }

    [Fact]
    public async Task Signing_in_works_while_someone_on_another_rota_is_still_signed_in()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        async Task<string> Add(string name, string email, Duty duty) => (await Read<SavePersonResult>(await admin.PostAsJsonAsync("/api/admin/people",
            new UpsertPersonRequest(name, null, Email: email, Duty: duty), ApiFixture.Json))).Invite!.TempPassword!;
        string first = await Add("Dr First", "first@test.local", Duty.Primary);
        string dsa = await Add("Dsa Two", "dsa@test.local", Duty.Dsa);

        var browser = NewClient(app);   // one browser, one cookie jar
        (await browser.PostAsJsonAsync("/api/auth/login", new { email = "first@test.local", password = first })).EnsureSuccessStatusCode();
        var me = await Read<MeDto>(await browser.PostAsJsonAsync("/api/auth/login", new { email = "dsa@test.local", password = dsa }));
        Assert.Equal("Dsa Two", me.PersonName);
        Assert.Equal("dsa@test.local", (await Read<MeDto>(await browser.GetAsync("/api/auth/me"))).Email);
    }

    [Fact]
    public async Task Officers_only_touch_their_own_leave_and_admins_bypass_the_limits()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        var people = await SeedPeopleAsync(admin, 3);
        var period = await Read<PeriodDto>(await admin.PostAsJsonAsync("/api/admin/periods",
            new UpsertPeriodRequest("Oct 2026", new DateOnly(2026, 10, 1), new DateOnly(2026, 10, 31), null), ApiFixture.Json));
        var officer = await ApiFixture.OfficerClientAsync(app, admin, people[0].Id);

        string Url(Guid id) => $"/api/people/{id}/entries?periodId={period.Id}";
        var weekends = new EntriesDto(new[] { 3, 4, 10, 11, 17 }.Select(d => new LeaveEntryDto(new DateOnly(2026, 10, d), null)).ToList(), []);

        Assert.Equal(HttpStatusCode.Forbidden, (await officer.GetAsync(Url(people[1].Id))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await officer.PutAsJsonAsync(Url(people[1].Id), weekends, ApiFixture.Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await officer.GetAsync("/api/admin/people")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await officer.PutAsJsonAsync(Url(people[0].Id), weekends, ApiFixture.Json)).StatusCode);

        // 5 weekend days is over the 3-point budget, but the admin may enter it on someone's behalf.
        (await admin.PutAsJsonAsync(Url(people[1].Id), weekends, ApiFixture.Json)).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task Disabling_the_account_or_marking_the_officer_as_left_ends_the_session()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        var people = await SeedPeopleAsync(admin, 2);
        var first = await ApiFixture.OfficerClientAsync(app, admin, people[0].Id);
        var second = await ApiFixture.OfficerClientAsync(app, admin, people[1].Id);
        (await admin.PutAsJsonAsync($"/api/admin/people/{people[0].Id}",
            new UpsertPersonRequest(people[0].Name, people[0].Code, Email: people[0].Email, Enabled: false), ApiFixture.Json))
            .EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Unauthorized, (await first.GetAsync("/api/periods")).StatusCode);

        var p = people[1];
        (await admin.PutAsJsonAsync($"/api/admin/people/{p.Id}",
            new UpsertPersonRequest(p.Name, p.Code, OfficerStatus.Left, StatusReason: "PINDAH", Email: p.Email), ApiFixture.Json)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Unauthorized, (await second.GetAsync("/api/periods")).StatusCode);

        // The admin can't lock themselves out.
        var me = await Read<MeDto>(await admin.GetAsync("/api/auth/me"));
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PutAsJsonAsync($"/api/admin/accounts/{me.AccountId}",
            new MasterRequest("Master", me.Email, Enabled: false), ApiFixture.Json)).StatusCode);
    }

    [Fact]
    public async Task Forgot_password_emails_a_one_time_reset_link()
    {
        string mail = Path.Combine(Path.GetTempPath(), "rota-mail-" + Guid.NewGuid().ToString("N"));
        await using var app = fixture.CreateApp(new() { ["Smtp:PickupDirectory"] = mail, ["App:BaseUrl"] = "https://rota.test" });
        var anon = NewClient(app);

        (await anon.PostAsJsonAsync("/api/auth/forgot", new ForgotPasswordRequest(ApiFixture.AdminEmail))).EnsureSuccessStatusCode();

        // Sent by the background worker, so wait for it.
        string[] files = [];
        for (int i = 0; i < 50 && files.Length == 0; i++)
        {
            await Task.Delay(100);
            files = Directory.Exists(mail) ? Directory.GetFiles(mail, "*.eml") : [];
        }

        // Quoted-printable: undo soft line breaks and the encoded "=".
        string eml = File.ReadAllText(files.Single()).Replace("=\r\n", "").Replace("=3D", "=");
        string token = Regex.Match(eml, @"https://rota\.test/reset-password\?token=([A-Za-z0-9_-]+)").Groups[1].Value;
        Assert.NotEmpty(token);

        (await anon.PostAsJsonAsync("/api/auth/reset", new ResetPasswordRequest(token, "brand-new-password"))).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.BadRequest,
            (await anon.PostAsJsonAsync("/api/auth/reset", new ResetPasswordRequest(token, "another-password-1"))).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.PostAsJsonAsync("/api/auth/login",
            new { email = ApiFixture.AdminEmail, password = ApiFixture.AdminPasswordText })).StatusCode);
        (await anon.PostAsJsonAsync("/api/auth/login", new { email = ApiFixture.AdminEmail, password = "brand-new-password" }))
            .EnsureSuccessStatusCode();

        Directory.Delete(mail, recursive: true);
    }

    private static DateTimeOffset? CookieExpiry(HttpResponseMessage res)
    {
        var header = res.Headers.GetValues("Set-Cookie").Single(h => h.StartsWith("rota_session="));
        var m = Regex.Match(header, @"expires=([^;]+)", RegexOptions.IgnoreCase);
        return m.Success ? DateTimeOffset.Parse(m.Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture) : null;
    }

    [Fact]
    public async Task Stay_signed_in_sets_a_persistent_cookie_that_lasts_7_days_for_admins()
    {
        await using var app = fixture.CreateApp();
        var client = app.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        var creds = new { email = ApiFixture.AdminEmail, password = ApiFixture.AdminPasswordText };

        // Not ticked: a session cookie (no Expires), as before.
        var plain = await client.PostAsJsonAsync("/api/auth/login", creds);
        plain.EnsureSuccessStatusCode();
        Assert.Null(CookieExpiry(plain));

        // Ticked: persistent, 7 days for an admin.
        var kept = await client.PostAsJsonAsync("/api/auth/login", new { creds.email, creds.password, rememberMe = true });
        kept.EnsureSuccessStatusCode();
        var days = (CookieExpiry(kept)!.Value - DateTimeOffset.UtcNow).TotalDays;
        Assert.InRange(days, 6.9, 7.1);

        // The cookie still works, and choosing a hospital re-issues it as persistent (not downgraded to a session cookie).
        var cookie = kept.Headers.GetValues("Set-Cookie").Single(h => h.StartsWith("rota_session=")).Split(';')[0];
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/auth/facility") { Content = JsonContent.Create(new SetFacilityRequest(Facility.HtfId)) };
        req.Headers.Add("Cookie", cookie);
        var switched = await client.SendAsync(req);
        switched.EnsureSuccessStatusCode();
        Assert.InRange((CookieExpiry(switched)!.Value - DateTimeOffset.UtcNow).TotalDays, 6.9, 7.1);
    }
}
