using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Rota.Api.Data;
using Rota.Api.Services;

namespace Rota.Api.Tests;

/// <summary>Shift reminders (a day before, then the evening) and the checks shown before publishing.</summary>
public class ShiftReminderTests(ApiFixture fixture) : IClassFixture<ApiFixture>
{
    private static readonly TimeSpan Myt = TimeSpan.FromHours(8);   // App:TimeZone, Asia/Kuala_Lumpur

    private static async Task<T> Read<T>(HttpResponseMessage res)
    {
        if (!res.IsSuccessStatusCode)
            Assert.Fail($"{(int)res.StatusCode} {res.ReasonPhrase}: {await res.Content.ReadAsStringAsync()}");
        return (await res.Content.ReadFromJsonAsync<T>(ApiFixture.Json))!;
    }

    /// <summary>Four second callers who can sign in, and a December draft for them.</summary>
    private static async Task<RunDetailDto> DraftAsync(Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactory<Program> app, HttpClient admin)
    {
        foreach (var (name, dept) in new[] { ("Dr Nadiah", Department.Omfs), ("Dr Khong", Department.Omfs), ("Dr Fumin", Department.Paeds), ("Dr Joseph", Department.Paeds) })
        {
            var p = await Read<AdminPersonDto>(await admin.PostAsJsonAsync("/api/admin/people", new UpsertPersonRequest(name, null,
                Email: ApiFixture.EmailFor(name), Duty: Duty.Second, Department: dept), ApiFixture.Json));
            await ApiFixture.OfficerClientAsync(app, admin, p.Id);   // sets a password: reminders only go to people who can sign in
        }
        var period = await Read<PeriodDto>(await admin.PostAsJsonAsync("/api/admin/periods",
            new UpsertPeriodRequest("Dec 2026 second", new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 31), null, Duty: Duty.Second), ApiFixture.Json));
        (await admin.PostAsync($"/api/admin/periods/{period.Id}/lock", null)).EnsureSuccessStatusCode();
        return await Read<RunDetailDto>(await admin.PostAsJsonAsync($"/api/admin/periods/{period.Id}/generate", new GenerateRequest(3)));
    }

    private static async Task<List<Notification>> RemindersAsync(Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactory<Program> app)
    {
        using var scope = app.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<RotaDbContext>().Notifications.Where(n => n.Kind == ShiftReminder.Kind).ToListAsync();
    }

    [Fact]
    public async Task Shifts_are_reminded_the_day_before_and_in_the_evening_once_each()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        var run = await DraftAsync(app, admin);
        var job = app.Services.GetRequiredService<ShiftReminder>();
        DateTimeOffset At(int day, int hour, int minute = 30) => new(2026, 12, day, hour, minute, 0, Myt);

        // Drafts are never reminded.
        Assert.Equal(0, await job.RunOnceAsync(CancellationToken.None, At(7, 15)));
        (await admin.PostAsync($"/api/admin/runs/{run.Run.Id}/publish", null)).EnsureSuccessStatusCode();

        // Tuesday 8 Dec, a working day: 09:00 the day before, then 15:00 on the day, each once; nothing once it has started.
        var tue = run.Days.Single(d => d.Date == new DateOnly(2026, 12, 8) && d.Slot == ShiftSlot.OnCall);
        await job.RunOnceAsync(CancellationToken.None, At(7, 8, 59));
        Assert.DoesNotContain(await RemindersAsync(app), n => n.Link!.Contains("date=2026-12-08"));
        await job.RunOnceAsync(CancellationToken.None, At(7, 9));
        await job.RunOnceAsync(CancellationToken.None, At(7, 9, 45));
        var day = Assert.Single(await RemindersAsync(app), n => n.Link!.Contains("date=2026-12-08&r=day"));
        Assert.Equal(tue.PersonId, day.AccountId);
        Assert.StartsWith("On call tomorrow", day.Title);
        await job.RunOnceAsync(CancellationToken.None, At(8, 15));
        Assert.Equal("You're on call tonight from 17:00", Assert.Single(await RemindersAsync(app), n => n.Link!.Contains("date=2026-12-08&r=evening")).Title);
        await job.RunOnceAsync(CancellationToken.None, At(8, 18));
        Assert.Equal(2, (await RemindersAsync(app)).Count(n => n.Link!.Contains("date=2026-12-08")));

        // Saturday 12 Dec starts at 08:00: its evening reminder is at 20:00 on Friday.
        await job.RunOnceAsync(CancellationToken.None, At(11, 20));
        Assert.Equal("You're on call tomorrow from 08:00", Assert.Single(await RemindersAsync(app), n => n.Link!.Contains("date=2026-12-12&r=evening")).Title);

        // Day call: once for the week block (Monday 14 Dec), for the OMFS and the PAEDS officer; not for Tuesday.
        await job.RunOnceAsync(CancellationToken.None, At(13, 20));
        var week = (await RemindersAsync(app)).Where(n => n.Link!.Contains("date=2026-12-14&r=evening") && n.Title.StartsWith("Day call")).ToList();
        Assert.Equal(2, week.Count);
        await job.RunOnceAsync(CancellationToken.None, At(14, 20));
        Assert.DoesNotContain(await RemindersAsync(app), n => n.Link!.Contains("date=2026-12-15") && n.Title.StartsWith("Day call"));
    }

    [Fact]
    public async Task Publishing_lists_what_to_look_at()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        var run = await DraftAsync(app, admin);

        // A day with no one, and one officer on two nights in a row.
        var d8 = run.Days.Single(d => d.Date == new DateOnly(2026, 12, 8) && d.Slot == ShiftSlot.OnCall);
        (await admin.PutAsJsonAsync($"/api/admin/runs/{run.Run.Id}/assignments/2026-12-09", new OverrideRequest(null), ApiFixture.Json)).EnsureSuccessStatusCode();
        (await admin.PutAsJsonAsync($"/api/admin/runs/{run.Run.Id}/assignments/2026-12-10", new OverrideRequest(null), ApiFixture.Json)).EnsureSuccessStatusCode();
        var day7 = run.Days.Single(d => d.Date == new DateOnly(2026, 12, 7) && d.Slot == ShiftSlot.OnCall);
        (await admin.PutAsJsonAsync($"/api/admin/runs/{run.Run.Id}/assignments/2026-12-07", new OverrideRequest(d8.PersonId), ApiFixture.Json)).EnsureSuccessStatusCode();

        var checks = await Read<List<RunCheckDto>>(await admin.GetAsync($"/api/admin/runs/{run.Run.Id}/checks"));
        Assert.Contains(checks, c => c.Text.StartsWith("On call: no one on 2 day(s)") && c.Date == new DateOnly(2026, 12, 9));
        Assert.Single(checks, c => c.Text.Contains("(back-to-back)") && c.Date == new DateOnly(2026, 12, 7));   // the pair, once
        Assert.NotEqual(day7.PersonId, d8.PersonId);
    }
}
