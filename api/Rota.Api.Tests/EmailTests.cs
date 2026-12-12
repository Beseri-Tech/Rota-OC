using System.Net.Http.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Rota.Api.Data;

namespace Rota.Api.Tests;

/// <summary>The email outbox: retries with backoff, gives up at the attempt cap, and respects the daily cap.</summary>
public class EmailTests(ApiFixture fixture) : IClassFixture<ApiFixture>
{
    private static async Task<List<OutboxEmail>> OutboxAsync(WebApplicationFactory<Program> app)
    {
        using var scope = app.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<RotaDbContext>().OutboxEmails.AsNoTracking().OrderBy(e => e.Id).ToListAsync();
    }

    private static async Task<List<OutboxEmail>> WaitForAsync(WebApplicationFactory<Program> app, Func<List<OutboxEmail>, bool> done, int tries = 100)
    {
        for (int i = 0; i < tries; i++)
        {
            var rows = await OutboxAsync(app);
            if (done(rows)) return rows;
            await Task.Delay(100);
        }
        return await OutboxAsync(app);
    }

    private static Task<HttpResponseMessage> ForgotAsync(WebApplicationFactory<Program> app) =>
        app.CreateClient().PostAsJsonAsync("/api/auth/forgot", new ForgotPasswordRequest(ApiFixture.AdminEmail));

    // Nothing listens on port 1, so every send fails like an unreachable mail server.
    private static readonly Dictionary<string, string?> DeadSmtp = new()
    {
        ["Smtp:Host"] = "127.0.0.1", ["Smtp:Port"] = "1", ["Smtp:EnableSsl"] = "false",
    };

    [Fact]
    public async Task A_master_can_switch_email_off_and_the_choice_is_kept()
    {
        string dir = Path.Combine(Path.GetTempPath(), "rota-mail-" + Guid.NewGuid().ToString("N"));
        var settings = new Dictionary<string, string?> { ["Smtp:PickupDirectory"] = dir, ["Smtp:Enabled"] = "false" };
        await using var app = fixture.CreateApp(settings);
        var master = await ApiFixture.AdminClientAsync(app);

        // Off by config (as on staging): invites fall back to showing the temporary password, nothing is queued.
        Assert.Equal(new EmailSettingsDto(true, false), await master.GetFromJsonAsync<EmailSettingsDto>("/api/admin/settings/email"));
        (await ForgotAsync(app)).EnsureSuccessStatusCode();
        Assert.Empty(await OutboxAsync(app));
        var person = await (await master.PostAsJsonAsync("/api/admin/people",
            new UpsertPersonRequest("Dr Mail", null, Email: "mail@test.local"), ApiFixture.Json)).Content.ReadFromJsonAsync<SavePersonResult>(ApiFixture.Json);
        var invite = person!.Invite;
        Assert.False(invite!.EmailSent);
        Assert.NotNull(invite.TempPassword);

        // Switched on: email is queued again, and the choice outlives a restart (it's saved, not taken from config).
        (await master.PutAsJsonAsync("/api/admin/settings/email", new EmailSettingsRequest(true))).EnsureSuccessStatusCode();
        (await ForgotAsync(app)).EnsureSuccessStatusCode();
        Assert.Single(await OutboxAsync(app));
        using (var scope = app.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<RotaDbContext>();
            Assert.Equal("True", (await db.Settings.SingleAsync(x => x.Key == "email.enabled")).Value);
        }

        // Officers and supervisors can't touch it.
        var officer = app.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        (await officer.PostAsJsonAsync("/api/auth/login", new { email = "mail@test.local", password = invite.TempPassword })).EnsureSuccessStatusCode();
        (await officer.PostAsJsonAsync("/api/auth/change-password", new ChangePasswordRequest(invite.TempPassword!, "officer-pass-123")))
            .EnsureSuccessStatusCode();
        Assert.Equal(System.Net.HttpStatusCode.Forbidden,
            (await officer.PutAsJsonAsync("/api/admin/settings/email", new EmailSettingsRequest(false))).StatusCode);
        if (Directory.Exists(dir)) Directory.Delete(dir, recursive: true);
    }

    private static async Task QueueDirectAsync(WebApplicationFactory<Program> app)
    {
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<RotaDbContext>();
        db.OutboxEmails.Add(new OutboxEmail { To = "queued@test.local", Subject = "Queued", Body = "Hi" });
        await db.SaveChangesAsync();
    }

    // Writes the row straight to the database, as another process would (no wake-up, no cache to update).
    private static async Task SetRowDirectAsync(WebApplicationFactory<Program> app, bool enabled)
    {
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<RotaDbContext>();
        await db.Settings.Where(x => x.Key == "email.enabled").ExecuteDeleteAsync();
        db.Settings.Add(new AppSetting { Key = "email.enabled", Value = enabled.ToString() });
        await db.SaveChangesAsync();
    }

    [Fact]
    public async Task Switching_email_off_stops_queued_mail_and_switching_on_sends_it()
    {
        string dir = Path.Combine(Path.GetTempPath(), "rota-mail-" + Guid.NewGuid().ToString("N"));
        await using var app = fixture.CreateApp(new() { ["Smtp:PickupDirectory"] = dir });
        var master = await ApiFixture.AdminClientAsync(app);

        (await master.PutAsJsonAsync("/api/admin/settings/email", new EmailSettingsRequest(false))).EnsureSuccessStatusCode();
        await QueueDirectAsync(app);
        (await master.PutAsJsonAsync("/api/admin/settings/email", new EmailSettingsRequest(false))).EnsureSuccessStatusCode();   // wakes the loop
        await Task.Delay(1500);
        Assert.All(await OutboxAsync(app), e => Assert.Null(e.SentAt));

        (await master.PutAsJsonAsync("/api/admin/settings/email", new EmailSettingsRequest(true))).EnsureSuccessStatusCode();
        var rows = await WaitForAsync(app, r => r.Count > 0 && r.All(e => e.SentAt != null));
        Assert.All(rows, e => Assert.NotNull(e.SentAt));
        if (Directory.Exists(dir)) Directory.Delete(dir, recursive: true);
    }

    [Fact]
    public async Task The_mail_loop_rereads_the_switch_from_the_database_each_batch()
    {
        string dir = Path.Combine(Path.GetTempPath(), "rota-mail-" + Guid.NewGuid().ToString("N"));
        await using var app = fixture.CreateApp(new() { ["Smtp:PickupDirectory"] = dir });
        await SetRowDirectAsync(app, false);   // as another process would: this app's Mailer is never told
        await QueueDirectAsync(app);

        // Waits out at least one 15 s poll.
        var rows = await WaitForAsync(app, r => r.Any(e => e.SentAt != null), 170);
        Assert.All(rows, e => Assert.Null(e.SentAt));

        await SetRowDirectAsync(app, true);
        rows = await WaitForAsync(app, r => r.Count > 0 && r.All(e => e.SentAt != null), 170);
        Assert.All(rows, e => Assert.NotNull(e.SentAt));
        if (Directory.Exists(dir)) Directory.Delete(dir, recursive: true);
    }

    [Fact]
    public async Task A_failed_send_is_retried_later_without_blocking_the_request()
    {
        await using var app = fixture.CreateApp(DeadSmtp);
        (await ForgotAsync(app)).EnsureSuccessStatusCode();

        var email = (await WaitForAsync(app, r => r.Any(e => e.Attempts > 0))).Single();
        Assert.Equal((1, null, null), (email.Attempts, email.SentAt, email.FailedAt));
        Assert.NotNull(email.LastError);
        Assert.True(email.NextAttemptAt > DateTimeOffset.UtcNow.AddSeconds(20), "first retry waits about 30 seconds");
    }

    [Fact]
    public async Task Gives_up_after_the_attempt_cap()
    {
        await using var app = fixture.CreateApp(new(DeadSmtp) { ["Smtp:MaxAttempts"] = "1" });
        (await ForgotAsync(app)).EnsureSuccessStatusCode();

        var email = (await WaitForAsync(app, r => r.Any(e => e.FailedAt != null))).Single();
        Assert.Equal(1, email.Attempts);
        Assert.Null(email.SentAt);
        Assert.NotNull(email.FailedAt);
    }

    // "" is what Compose passes for an unset ${SMTP_FROM}; a bare name is what people naturally type.
    [Theory]
    [InlineData("", "From: rota@example.com")]
    [InlineData("Rota-Oc System", "From: \"Rota-Oc System\" <rota@example.com>")]
    [InlineData("Rota <other@example.com>", "From: \"Rota\" <other@example.com>")]
    public async Task Sender_falls_back_to_the_smtp_user_and_a_malformed_recipient_does_not_block_the_queue(string from, string fromLine)
    {
        string mail = Path.Combine(Path.GetTempPath(), "rota-mail-" + Guid.NewGuid().ToString("N"));
        await using var app = fixture.CreateApp(new()
        {
            ["Smtp:PickupDirectory"] = mail, ["Smtp:From"] = from, ["Smtp:User"] = "rota@example.com", ["Smtp:MaxPerMinute"] = "600",
        });
        using (var scope = app.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<RotaDbContext>();
            db.OutboxEmails.Add(new OutboxEmail { To = "not an address", Subject = "Bad", Body = "x" });
            await db.SaveChangesAsync();
        }
        (await ForgotAsync(app)).EnsureSuccessStatusCode();

        var rows = await WaitForAsync(app, r => r.Count == 2 && r.All(e => e.SentAt != null || e.FailedAt != null));
        Assert.NotNull(rows.Single(e => e.Subject == "Bad").FailedAt);
        Assert.NotNull(rows.Single(e => e.Subject != "Bad").SentAt);
        Assert.Contains(fromLine, File.ReadAllLines(Assert.Single(Directory.GetFiles(mail, "*.eml"))));
        Directory.Delete(mail, recursive: true);
    }

    [Fact]
    public async Task Emails_carry_a_plain_text_and_a_branded_html_version()
    {
        string mail = Path.Combine(Path.GetTempPath(), "rota-mail-" + Guid.NewGuid().ToString("N"));
        await using var app = fixture.CreateApp(new() { ["Smtp:PickupDirectory"] = mail, ["App:BaseUrl"] = "https://rota.test" });
        (await ForgotAsync(app)).EnsureSuccessStatusCode();

        await WaitForAsync(app, r => r.Any(e => e.SentAt != null));
        // Undo quoted-printable soft line breaks and escapes so the parts can be searched.
        string eml = File.ReadAllText(Assert.Single(Directory.GetFiles(mail, "*.eml"))).Replace("=\r\n", "").Replace("=3D", "=");
        Assert.Contains("multipart/alternative", eml);
        Assert.Contains("text/plain", eml);
        Assert.Contains("text/html", eml);
        Assert.Contains("""<img src="https://rota.test/email-logo.png" """, eml);
        Assert.Contains(">Choose a new password</a>", eml);
        Directory.Delete(mail, recursive: true);
    }

    [Fact]
    public async Task The_daily_cap_holds_the_rest_back()
    {
        string mail = Path.Combine(Path.GetTempPath(), "rota-mail-" + Guid.NewGuid().ToString("N"));
        await using var app = fixture.CreateApp(new()
        {
            ["Smtp:PickupDirectory"] = mail, ["Smtp:MaxPerDay"] = "1", ["Smtp:MaxPerMinute"] = "600",
        });
        (await ForgotAsync(app)).EnsureSuccessStatusCode();
        (await ForgotAsync(app)).EnsureSuccessStatusCode();

        await WaitForAsync(app, r => r.Count(e => e.SentAt != null) == 1);
        await Task.Delay(1000);   // give the sender a chance to (wrongly) send the second one
        var rows = await OutboxAsync(app);
        Assert.Equal(2, rows.Count);
        Assert.Single(rows, e => e.SentAt != null);
        Assert.Single(rows, e => e.SentAt == null && e.FailedAt == null);
        Assert.Single(Directory.GetFiles(mail, "*.eml"));
        Directory.Delete(mail, recursive: true);
    }
}
