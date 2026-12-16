using Microsoft.EntityFrameworkCore;
using Rota.Api.Data;
using Rota.Api.Endpoints;

namespace Rota.Api.Services;

/// <summary>
/// Reminds people of their shifts on published rotas (in-app and phone push, no email), twice:
/// <list type="bullet">
/// <item>On call: 09:00 the day before; then 15:00 on the day ("tonight from 17:00"), or 20:00 the evening before for a
/// weekend or holiday shift that starts at 08:00.</item>
/// <item>Day call: once a week block, 09:00 and 20:00 the day before its first day.</item>
/// <item>Specialist: 09:00 the day before a block starts.</item>
/// </list>
/// A reminder is sent once per person, date and kind (its notification is the record), and not after the shift has
/// started, so a late run or a swap still reaches whoever holds the date. Checks every 5 minutes.
/// </summary>
public sealed class ShiftReminder(IServiceScopeFactory scopes, TimeProvider time, ILogger<ShiftReminder> log) : BackgroundService
{
    public const string Kind = "shift-reminder";

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try { await Task.Delay(TimeSpan.FromSeconds(30), stoppingToken); }
        catch (OperationCanceledException) { return; }

        while (!stoppingToken.IsCancellationRequested)
        {
            try { await RunOnceAsync(stoppingToken); }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                log.LogError(e, "Sending shift reminders failed; trying again shortly.");
            }
            try { await Task.Delay(TimeSpan.FromMinutes(5), stoppingToken); }
            catch (OperationCanceledException) { return; }
        }
    }

    /// <summary>One check; returns how many reminders were sent. Public so tests can run it on demand.</summary>
    public async Task<int> RunOnceAsync(CancellationToken ct, DateTimeOffset? at = null)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<RotaDbContext>();   // no signed-in hospital here: sees every hospital
        var notify = scope.ServiceProvider.GetRequiredService<Notifier>();
        var clock = scope.ServiceProvider.GetRequiredService<LocalClock>();
        var now = TimeZoneInfo.ConvertTime(at ?? time.GetUtcNow(), clock.Zone).DateTime;   // clinic-local wall time
        var today = DateOnly.FromDateTime(now);

        // Tomorrow's and today's shifts (all reminders fall on the shift's day or the one before), plus the days before them
        // to tell where a day-call or specialist block starts.
        DateOnly lo = today.AddDays(-3), hi = today.AddDays(1);
        var shifts = await (from a in db.Assignments.IgnoreQueryFilters()
                            join r in db.Runs.IgnoreQueryFilters() on a.RunId equals r.Id
                            where r.IsPublished && a.PersonId != null && a.Date >= lo && a.Date <= hi
                            select new { a.RunId, r.PeriodId, a.Date, a.Slot, PersonId = a.PersonId!.Value, a.IsWeekendHoliday })
            .ToListAsync(ct);

        var due = new List<(Guid Person, string Link, string Title, string Body)>();
        foreach (var a in shifts.Where(a => a.Date >= today))
        {
            var dayBefore = a.Date.AddDays(-1).ToDateTime(TimeOnly.MinValue);
            bool weekend = a.IsWeekendHoliday;
            var start = a.Date.ToDateTime(new TimeOnly(a.Slot == ShiftSlot.OnCall && !weekend ? 17 : 8, 0));
            string day = SwapEndpoints.Day(a.Date);
            // A block's first day: the same person wasn't in the same slot just before (day call skips the weekend).
            bool firstOfBlock = !shifts.Any(x => x.RunId == a.RunId && x.Slot == a.Slot && x.PersonId == a.PersonId &&
                                                 x.Date < a.Date && x.Date >= a.Date.AddDays(a.Slot.IsDayCall() ? -3 : -1));
            void Add(string tag, DateTime at, string title, string body)
            {
                if (now >= at && now < start)
                    due.Add((a.PersonId, $"/my-oncall?period={a.PeriodId}&date={a.Date:yyyy-MM-dd}&r={tag}", title, body));
            }

            if (a.Slot == ShiftSlot.OnCall)
            {
                string from = weekend ? "08:00" : "17:00";
                Add("day", dayBefore.AddHours(9), $"On call tomorrow, {day}", $"From {from} to 08:00 the next morning.");
                if (weekend) Add("evening", dayBefore.AddHours(20), "You're on call tomorrow from 08:00", $"{day}, until 08:00 the next morning.");
                else Add("evening", a.Date.ToDateTime(new TimeOnly(15, 0)), "You're on call tonight from 17:00", $"{day}, until 08:00 tomorrow.");
            }
            else if (a.Slot.IsDayCall() && firstOfBlock)
            {
                string title = $"{a.Slot.Label()} from tomorrow, {day}";
                Add("day", dayBefore.AddHours(9), title, "08:00 to 17:00 on the working days of the week.");
                Add("evening", dayBefore.AddHours(20), title, "Starts 08:00 tomorrow.");
            }
            else if (a.Slot is ShiftSlot.SpecialistOmfs or ShiftSlot.SpecialistPaeds && firstOfBlock)
                Add("day", dayBefore.AddHours(9), $"{a.Slot.Label()} from tomorrow, {day}", "Your specialist on-call block starts tomorrow.");
        }
        if (due.Count == 0) return 0;

        // Once each: the notification already sent is the record.
        var links = due.Select(d => d.Link).Distinct().ToList();
        var sent = (await db.Notifications.Where(n => n.Kind == Kind && links.Contains(n.Link!)).Select(n => new { n.AccountId, n.Link }).ToListAsync(ct))
            .Select(n => (n.AccountId, n.Link!)).ToHashSet();
        int count = 0;
        foreach (var d in due.Where(d => !sent.Contains((d.Person, d.Link))))
        {
            await notify.ToPeopleAsync([d.Person], Kind, d.Title, d.Body, d.Link, email: false, ct);
            count++;
        }
        await db.SaveChangesAsync(ct);
        if (count > 0) log.LogInformation("Sent {Count} shift reminder(s).", count);
        return count;
    }
}
