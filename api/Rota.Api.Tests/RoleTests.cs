using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Rota.Api.Data;
using Rota.Api.Services;

namespace Rota.Api.Tests;

/// <summary>Role=api runs no background jobs, Role=worker runs them and answers only /api/health, unset runs both.</summary>
public class RoleTests(ApiFixture fixture) : IClassFixture<ApiFixture>
{
    private static readonly Type[] Jobs = [typeof(Mailer), typeof(PeriodOpener), typeof(ShiftReminder), typeof(PushSender), typeof(DocumentCleanup), typeof(DatabaseBackup)];

    private static HashSet<Type> HostedTypes(IServiceProvider sp) =>
        sp.GetServices<IHostedService>().Select(h => h.GetType()).ToHashSet();

    [Fact]
    public async Task Unset_role_runs_the_jobs_and_the_endpoints()
    {
        await using var app = fixture.CreateApp();
        _ = app.Server;
        Assert.True(Jobs.All(HostedTypes(app.Services).Contains));
        Assert.Equal(HttpStatusCode.OK, (await app.CreateClient().GetAsync("/api/health")).StatusCode);
    }

    [Fact]
    public async Task Api_role_runs_no_jobs_but_serves_endpoints_and_can_queue_mail()
    {
        string dir = Path.Combine(Path.GetTempPath(), "rota-role-" + Guid.NewGuid().ToString("N"));
        await using var app = fixture.CreateApp(new() { ["Role"] = "api", ["Smtp:PickupDirectory"] = dir });
        var admin = await ApiFixture.AdminClientAsync(app);

        Assert.Empty(HostedTypes(app.Services).Intersect(Jobs));
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/api/periods")).StatusCode);

        (await app.CreateClient().PostAsJsonAsync("/api/auth/forgot", new ForgotPasswordRequest(ApiFixture.AdminEmail))).EnsureSuccessStatusCode();
        using var scope = app.Services.CreateScope();
        Assert.Single(await scope.ServiceProvider.GetRequiredService<RotaDbContext>().OutboxEmails.ToListAsync());
        await Task.Delay(300);
        Assert.False(Directory.Exists(dir) && Directory.EnumerateFiles(dir).Any());   // nobody sends it
    }

    [Fact]
    public async Task Worker_role_runs_the_jobs_and_answers_only_health()
    {
        await using var app = fixture.CreateApp(new() { ["Role"] = "worker" });
        var client = app.CreateClient();

        Assert.True(Jobs.All(HostedTypes(app.Services).Contains));
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/health")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/periods")).StatusCode);
    }

    [Fact]
    public async Task An_unknown_role_stops_startup()
    {
        await using var app = fixture.CreateApp(new() { ["Role"] = "wroker" });
        var ex = Assert.ThrowsAny<Exception>(() => app.CreateClient());
        Assert.Contains("Role must be", ex.ToString());
    }

    [Fact]
    public async Task Email_switched_off_through_the_api_is_respected_by_a_worker_on_the_same_database()
    {
        string dir = Path.Combine(Path.GetTempPath(), "rota-role-" + Guid.NewGuid().ToString("N"));
        await using var api = fixture.CreateApp(new() { ["Role"] = "api", ["Smtp:PickupDirectory"] = dir });
        var admin = await ApiFixture.AdminClientAsync(api);
        // Queue one email while email is on, then switch it off before any worker exists.
        (await api.CreateClient().PostAsJsonAsync("/api/auth/forgot", new ForgotPasswordRequest(ApiFixture.AdminEmail))).EnsureSuccessStatusCode();
        (await admin.PutAsJsonAsync("/api/admin/settings/email", new EmailSettingsRequest(false))).EnsureSuccessStatusCode();

        await using var worker = fixture.CreateApp(new()
        {
            ["Role"] = "worker", ["Smtp:PickupDirectory"] = dir,
            ["ConnectionStrings:Rota"] = api.Services.GetRequiredService<IConfiguration>()["ConnectionStrings:Rota"],
        });
        _ = worker.CreateClient();
        await Task.Delay(1500);
        Assert.False(Directory.Exists(dir) && Directory.EnumerateFiles(dir).Any());

        // Back on: the worker picks the queued mail up on its next poll (15 s).
        (await admin.PutAsJsonAsync("/api/admin/settings/email", new EmailSettingsRequest(true))).EnsureSuccessStatusCode();
        for (int i = 0; i < 300 && !(Directory.Exists(dir) && Directory.EnumerateFiles(dir).Any()); i++) await Task.Delay(100);
        Assert.True(Directory.Exists(dir) && Directory.EnumerateFiles(dir).Any());
    }

    [Fact]
    public async Task Api_role_health_is_503_until_the_database_is_migrated()
    {
        await using var app = fixture.CreateApp(new() { ["Role"] = "api", ["Database:MigrateOnStartup"] = "false" });
        var client = app.CreateClient();
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await client.GetAsync("/api/health")).StatusCode);

        using (var scope = app.Services.CreateScope())
            await scope.ServiceProvider.GetRequiredService<RotaDbContext>().Database.MigrateAsync();   // what the worker does
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/health")).StatusCode);
    }
}
