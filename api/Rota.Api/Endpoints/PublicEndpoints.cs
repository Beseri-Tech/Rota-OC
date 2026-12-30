using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Rota.Api.Auth;
using Rota.Api.Data;
using Rota.Api.Reports;
using Rota.Api.Services;
using Rota.Core.Excel;
using Rota.Core.Leave;

namespace Rota.Api.Endpoints;

/// <summary>Signed-in pages. Officers see and edit their own leave; admins any officer's. Edits are logged in change_log.</summary>
public static class PublicEndpoints
{
    private const int MaxNoteLength = 200;

    public static void MapPublicEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api").WithTags("Public");

        // Second callers and specialists of the hospital, for a case's Spoken to / Seen by: every officer picks from them,
        // whatever rota they're on (their names are on the shared timetable anyway).
        api.MapGet("/people/seniors", async (RotaDbContext db, CancellationToken ct) =>
        {
            var facility = db.FacilityId;
            return await db.People.IgnoreQueryFilters()
                .Where(p => (facility == null || p.FacilityId == facility) && p.Status == OfficerStatus.OnCall &&
                            (p.Role == AccountRole.Officer || p.Role == AccountRole.Admin) && (p.Duty == Duty.Second || p.Duty == Duty.Specialist))
                .OrderBy(p => p.Name)
                .Select(p => new PersonSummaryDto(p.Id, p.Code, p.Name, p.Duty))
                .ToListAsync(ct);
        });

        api.MapGet("/people", async (RotaDbContext db, CancellationToken ct) =>
            await db.Officers.Where(p => p.Status == OfficerStatus.OnCall)
                .OrderBy(p => p.SortOrder).ThenBy(p => p.Name)
                .Select(p => new PersonSummaryDto(p.Id, p.Code, p.Name, p.Duty))
                .ToListAsync(ct));

        // Where someone works, for the name popup: anyone signed in at the hospital, as names and phones on the timetable.
        api.MapGet("/people/{id:guid}/place", async (Guid id, RotaDbContext db, CancellationToken ct) =>
        {
            var facility = db.FacilityId;
            var place = await db.People.IgnoreQueryFilters().Where(p => p.Id == id && (facility == null || p.FacilityId == facility))
                .Select(p => new PersonPlaceDto(p.Clinic != null ? p.Clinic.Name : null, p.Department)).FirstOrDefaultAsync(ct);
            return place is null ? Results.NotFound() : Results.Ok(place);
        });

        api.MapGet("/people/{id:guid}", async (Guid id, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            if (!CanAccess(http, id)) return Results.Forbid();
            var p = await db.People.FindAsync([id], ct);
            if (p is null) return Results.NotFound();

            var totals = (await Totals.ForPeopleAsync(db, ct: ct)).GetValueOrDefault(id, PersonTotals.Unknown);
            var clinicDays = p.ClinicId is { } cid
                ? await db.ClinicBlockedDays.Where(d => d.ClinicId == cid).OrderBy(d => d.Date)
                    .Select(d => new ClinicBlockedDayDto(d.ClinicId, db.Clinics.Where(c => c.Id == d.ClinicId).Select(c => c.Name).First(), d.Date, d.Reason))
                    .ToListAsync(ct)
                : [];
            return Results.Ok(new PersonProfileDto(p.Id, p.Code, p.Name, totals.ToDto(), totals.Known, BlockedDays.FromMask(p.BlockedWeekdays), p.BlockedReason,
                clinicDays));
        });

        // Shifts in published rotas, plus rotas in review (flagged: they can still change).
        api.MapGet("/people/{id:guid}/shifts", async (Guid id, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            if (!CanAccess(http, id)) return Results.Forbid();

            var shifts = await (
                from a in db.Assignments
                join r in db.Runs on a.RunId equals r.Id
                join p in db.Periods on r.PeriodId equals p.Id
                where a.PersonId == id && (r.IsPublished || r.IsInReview)
                orderby a.Date, a.Slot
                select new { a.Date, a.IsWeekendHoliday, PeriodId = p.Id, PeriodName = p.Name, r.IsInReview, RunId = r.Id, a.Slot })
                .ToListAsync(ct);

            var periodIds = shifts.Select(s => s.PeriodId).Distinct().ToList();
            var holidays = await db.PeriodDays.Where(d => periodIds.Contains(d.PeriodId) && d.Kind == PeriodDayKind.Holiday)
                .ToDictionaryAsync(d => (d.PeriodId, d.Date), d => d.Name, ct);
            return Results.Ok(shifts.Select(s =>
                new ShiftDto(s.Date, s.IsWeekendHoliday, holidays.GetValueOrDefault((s.PeriodId, s.Date)), s.PeriodId, s.PeriodName,
                    s.IsInReview, s.RunId, s.Slot))
                .ToList());
        });

        api.MapGet("/periods", async (PeriodStatus? status, RotaDbContext db, LocalClock clock, CancellationToken ct) =>
        {
            var q = db.Periods.AsQueryable();
            if (status is { } s) q = q.Where(p => p.Status == s);
            var periods = await q.OrderBy(p => p.StartDate).ToListAsync(ct);
            return periods.Select(p => p.ToDto(clock.Today));
        }).AddEndpointFilter<ETagFilter>();

        // Holidays in effect: each period's own list, and the master list for dates outside every period.
        api.MapGet("/holidays", async (DateOnly? from, DateOnly? to, RotaDbContext db, CancellationToken ct) =>
        {
            DateOnly f = from ?? DateOnly.MinValue, t = to ?? DateOnly.MaxValue;
            var applied = await db.PeriodDays.Where(d => d.Kind == PeriodDayKind.Holiday && d.Date >= f && d.Date <= t)
                .Select(d => new HolidayDto(d.Date, d.Name)).ToListAsync(ct);
            var master = await db.Holidays
                .Where(h => h.Date >= f && h.Date <= t && !db.Periods.Any(p => p.StartDate <= h.Date && h.Date <= p.EndDate))
                .Select(h => new HolidayDto(h.Date, h.Name)).ToListAsync(ct);
            return applied.Concat(master).OrderBy(h => h.Date).ToList();
        }).AddEndpointFilter<ETagFilter>();

        api.MapGet("/people/{id:guid}/entries", async (Guid id, Guid periodId, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            if (!CanAccess(http, id)) return Results.Forbid();
            var period = await db.Periods.FindAsync([periodId], ct);
            if (period is null || !await db.People.AnyAsync(p => p.Id == id, ct)) return Results.NotFound();

            return Results.Ok(await LoadEntriesAsync(db, id, period, ct));
        }).AddEndpointFilter<ETagFilter>();

        api.MapGet("/periods/{id:guid}/leave-rules", async (Guid id, Guid personId, RotaDbContext db, LeaveLimits limits,
            HttpContext http, CancellationToken ct) =>
        {
            // The officer's grant reason, rewards and deductions are theirs (and the admins'), like their entries.
            if (!CanAccess(http, personId)) return Results.Forbid();
            var period = await db.Periods.FindAsync([id], ct);
            if (period is null) return Results.NotFound();

            var rules = await LeaveRules.LoadAsync(db, limits, period, ct);
            var grant = rules.Grants.GetValueOrDefault(personId);
            return Results.Ok(new LeaveRulesDto(
                rules.BaseBudget, grant?.Points ?? 0, grant?.Reason, rules.Policy.WeekdayAllowance,
                rules.Policy.BusyDayCap(rules.OnCall), rules.Policy.WeekdayCap(rules.OnCall), rules.OnCall, limits.WeekendCost, limits.HolidayCost, limits.PeakCost,
                rules.Peaks.Select(p => new HolidayDto(p.Date, p.Name)).ToList(), rules.OthersOff(personId),
                rules.ConfirmedDays(personId), rules.PeriodDays, rules.PointsDeducted(personId), rules.WeekdaysDeducted(personId),
                rules.Reward(personId).Points, rules.RewardFrom, rules.Reward(personId).Points > 0 ? rules.Reward(personId).Describe() : null,
                rules.DayCaps()));
        }).AddEndpointFilter<ETagFilter>();

        api.MapPut("/people/{id:guid}/entries", async (Guid id, Guid periodId, EntriesDto body, RotaDbContext db,
            LocalClock clock, LeaveLimits limits, HttpContext http, CancellationToken ct) =>
        {
            if (!CanAccess(http, id)) return Results.Forbid();
            // Admins edit on someone's behalf: no deadline and no leave limits (like the old spreadsheet).
            bool byAdmin = http.User.IsAdmin();

            var period = await db.Periods.FindAsync([periodId], ct);
            var person = await db.People.FindAsync([id], ct);
            if (period is null || person is null || person.Status != OfficerStatus.OnCall) return Results.NotFound();
            if (person.Duty != period.Duty)
                return Results.Problem($"{person.Name} is not on the {DutyText.Name(period.Duty)} rota, so there is no leave to enter here.",
                    statusCode: StatusCodes.Status409Conflict);
            if (!byAdmin && await db.PeriodExclusions.AnyAsync(x => x.PeriodId == periodId && x.PersonId == id, ct))
                return Results.Problem("You are not included in the rota for this period, so there is no leave to enter. Contact the admin if this is unexpected.",
                    statusCode: StatusCodes.Status409Conflict);

            var outside = body.Leave.Select(l => l.Date).Concat(body.Preferred)
                .Where(d => d < period.StartDate || d > period.EndDate).Distinct().Order().ToList();
            if (outside.Count > 0)
                return Results.ValidationProblem(new Dictionary<string, string[]>
                {
                    ["dates"] = [$"Dates outside {period.Name}: {LeaveText.Compact(outside)}"],
                });

            // Days the admin blocked for this officer (e.g. every Sunday): nothing to ask for there, no points involved.
            // Leave they already had on such days is left alone.
            var blocked = BlockedDays.Dates(person.BlockedWeekdays, period.StartDate, period.EndDate).ToHashSet();
            if (blocked.Count > 0)
            {
                var existing = (await LoadEntriesAsync(db, id, period, ct)).Leave.Select(l => l.Date).ToHashSet();
                var clash = body.Leave.Select(l => l.Date).Where(d => !existing.Contains(d)).Concat(body.Preferred)
                    .Where(blocked.Contains).Distinct().Order().ToList();
                if (clash.Count > 0)
                    return Results.ValidationProblem(new Dictionary<string, string[]>
                    {
                        ["dates"] = [$"You can't be on call on {BlockedDays.Describe(person.BlockedWeekdays)}, so there is nothing to mark on {LeaveText.Compact(clash)}."],
                    });
            }

            // Days the admin blocked for the officer's whole clinic (e.g. a clinic event): same, nothing to mark.
            var clinicBlocked = (await ClinicBlocks.ByPersonAsync(db, period.StartDate, period.EndDate, ct)).GetValueOrDefault(id) ?? [];
            if (clinicBlocked.Count > 0)
            {
                var existing = (await LoadEntriesAsync(db, id, period, ct)).Leave.Select(l => l.Date).ToHashSet();
                var clash = body.Leave.Select(l => l.Date).Where(d => !existing.Contains(d)).Concat(body.Preferred)
                    .Where(clinicBlocked.Contains).Distinct().Order().ToList();
                if (clash.Count > 0)
                    return Results.ValidationProblem(new Dictionary<string, string[]>
                    {
                        ["dates"] = [$"Your clinic can't be on call on {LeaveText.Compact(clash)}, so there is nothing to mark there."],
                    });
            }

            if (body.Leave.Any(l => l.Note?.Length > MaxNoteLength))
                return Results.ValidationProblem(new Dictionary<string, string[]>
                {
                    ["note"] = [$"Notes can be at most {MaxNoteLength} characters."],
                });

            await using var tx = await db.Database.BeginTransactionAsync(ct);

            // One save per period at a time (released on commit/rollback), so two officers can't both take the last spot on a day.
            await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({period.Id.ToString()}, 0))", ct);

            // Check the period only now, under the lock: locking the period takes the same lock, so a save can't slip through
            // while the admin is locking it.
            await db.Entry(period).ReloadAsync(ct);
            if (!byAdmin && !period.IsEditable(clock.Today))
                return Results.Problem(
                    !period.HasOpened(DateTimeOffset.UtcNow) ? "This period is not open for leave yet." :
                    period.Status == PeriodStatus.Open ? "The leave deadline for this period has passed." : "This period was locked, so leave can no longer be changed. Ask the admin.",
                    statusCode: StatusCodes.Status409Conflict);

            // Read after the lock so we see what the previous save just committed.
            var before = await LoadEntriesAsync(db, id, period, ct);
            if (body.Revision is not null && body.Revision != before.Revision)
            {
                // Another device saved since this one loaded. A retry of a save whose response was lost already matches: fine.
                bool same = before.Leave.Select(l => (l.Date, Note: Clean(l.Note))).Order().SequenceEqual(
                                body.Leave.Where(l => !l.Confirmed).GroupBy(l => l.Date).Select(g => (g.Key, Note: Clean(g.Last().Note))).Order()) &&
                            before.Preferred.Order().SequenceEqual(body.Preferred.Distinct().Order());
                if (same) return Results.Ok(before);
                return Results.Problem("Your leave changed on another device.", statusCode: StatusCodes.Status409Conflict,
                    extensions: new Dictionary<string, object?> { ["code"] = "stale", ["entries"] = before });
            }
            var rules = await LeaveRules.LoadAsync(db, limits, period, ct);

            // Confirmed leave is the admin's (Confirmed leave page): it stays as it is, whatever the body says about those days.
            var confirmed = await db.LeaveDays
                .Where(l => l.PersonId == id && l.ApprovalId != null && l.Date >= period.StartDate && l.Date <= period.EndDate)
                .Select(l => l.Date).ToHashSetAsync(ct);
            var ownLeave = body.Leave.Where(l => !confirmed.Contains(l.Date)).ToList();

            var beforeDates = before.Leave.Select(l => l.Date).ToList();
            var afterDates = ownLeave.Select(l => l.Date).Distinct().ToList();
            var noCover = rules.NoCoverDays(id, beforeDates, afterDates);
            if (noCover.Count > 0)
                return Results.ValidationProblem(new Dictionary<string, string[]>
                {
                    ["leave"] = [$"At least one officer must stay available. Nobody else could be on call on " +
                                 string.Join(", ", noCover.Select(d => d.ToString("d MMM", CultureInfo.InvariantCulture))) + "."],
                }, extensions: new Dictionary<string, object?> { ["code"] = "day-full", ["dates"] = noCover });

            // Admins may go past the limits (entering leave on someone's behalf); they get the limits back as warnings.
            var limitErrors = rules.Validate(id, beforeDates, afterDates);
            var warnings = byAdmin ? limitErrors : [];
            if (!byAdmin && limitErrors.Count > 0)
            {
                var full = rules.FullDays(id, beforeDates, afterDates);
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["leave"] = [.. limitErrors] },
                    extensions: full.Count == 0 ? null : new Dictionary<string, object?> { ["code"] = "day-full", ["dates"] = full });
            }

            await db.LeaveDays.Where(l => l.PersonId == id && l.ApprovalId == null && l.Date >= period.StartDate && l.Date <= period.EndDate)
                .ExecuteDeleteAsync(ct);
            await db.PreferredDates.Where(p => p.PersonId == id && p.Date >= period.StartDate && p.Date <= period.EndDate)
                .ExecuteDeleteAsync(ct);

            var leave = ownLeave.GroupBy(l => l.Date)
                .Select(g => new LeaveDay { PersonId = id, Date = g.Key, Note = Clean(g.Last().Note) })
                .ToList();
            var leaveDates = leave.Select(l => l.Date).Concat(confirmed).ToHashSet();
            var preferred = body.Preferred.Distinct()
                .Where(d => !leaveDates.Contains(d))   // can't prefer a day you're on leave
                .Select(d => new PreferredDate { PersonId = id, Date = d })
                .ToList();

            db.LeaveDays.AddRange(leave);
            db.PreferredDates.AddRange(preferred);
            // The officer entered their leave: the "leave open" notices for this period have done their job.
            if (!byAdmin) await Notifier.MarkReadAsync(db, id, $"/my-leave?period={period.Id}", Notifier.PeriodOpen, ct);
            Mapping.Log(db, http, "entries.update", id, new { period = period.Name, byAdmin, overLimits = warnings.Count > 0 }, id,
                new { Leave = LeaveText.Compact(before.Leave.Select(l => l.Date)), Preferred = LeaveText.Compact(before.Preferred) },
                new { Leave = LeaveText.Compact(leave.Select(l => l.Date)), Preferred = LeaveText.Compact(preferred.Select(p => p.Date)) });
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);

            var saved = await LoadEntriesAsync(db, id, period, ct);
            return Results.Ok(warnings.Count > 0 ? saved with { Warnings = warnings } : saved);
        });

        api.MapPost("/leave/parse", (ParseRequest req) =>
            LeaveText.TryParseDateList(req.Text, req.Reference, out var dates, out var error)
                ? new ParseResponse(dates, null)
                : new ParseResponse([], error));

        api.MapGet("/periods/{id:guid}/overview", async (Guid id, RotaDbContext db, LocalClock clock, HttpContext http, CancellationToken ct) =>
        {
            var period = await db.Periods.FindAsync([id], ct);
            if (period is null) return Results.NotFound();

            var holidays = await Mapping.HolidaysAsync(db, period.Id, ct);
            var left = await db.PeriodExclusions.Where(x => x.PeriodId == period.Id).Select(x => x.PersonId).ToListAsync(ct);
            var people = await db.Pool(period.Duty).Where(p => p.Status == OfficerStatus.OnCall && !left.Contains(p.Id))
                .OrderBy(p => p.SortOrder).ThenBy(p => p.Name)
                .Select(p => new
                {
                    p.Id, p.Code, p.Name,
                    Leave = p.Leave.Where(l => l.Date >= period.StartDate && l.Date <= period.EndDate)
                        .OrderBy(l => l.Date)
                        .Select(l => new { l.Date, l.Note, l.ApprovalId })
                        .ToList(),
                    Preferred = p.PreferredDates.Where(d => d.Date >= period.StartDate && d.Date <= period.EndDate)
                        .OrderBy(d => d.Date).Select(d => d.Date).ToList(),
                })
                .ToListAsync(ct);

            // Other officers see only that leave is confirmed; the reason is for admins and the officer.
            var approvalIds = people.SelectMany(p => p.Leave).Where(l => l.ApprovalId != null).Select(l => l.ApprovalId!.Value).Distinct().ToList();
            var reasons = await db.LeaveApprovals.Where(a => approvalIds.Contains(a.Id)).ToDictionaryAsync(a => a.Id, a => a.Reason, ct);
            bool admin = http.User.IsAdmin();
            Guid? me = http.User.PersonId();

            var onLeave = people.SelectMany(p => p.Leave.Select(l => l.Date)).GroupBy(d => d).ToDictionary(g => g.Key, g => g.Count());
            int weekendDays = await db.WeekendDaysAsync(period.FacilityId, ct);
            var days = Mapping.Days(period.StartDate, period.EndDate)
                .Select(d => new OverviewDay(d, Rota.Core.Weekends.Is(d, weekendDays) || holidays.ContainsKey(d), holidays.GetValueOrDefault(d),
                    people.Count - onLeave.GetValueOrDefault(d)))
                .ToList();

            return Results.Ok(new OverviewDto(
                period.ToDto(clock.Today), days,
                people.Select(p => new OverviewPerson(p.Id, p.Code, p.Name,
                    p.Leave.Select(l => l.ApprovalId is { } aid
                        ? new LeaveEntryDto(l.Date, admin || me == p.Id ? reasons.GetValueOrDefault(aid) : null, true)
                        : new LeaveEntryDto(l.Date, l.Note)).ToList(),
                    p.Preferred)).ToList()));
        });

        api.MapGet("/timetable", async (string? month, RotaDbContext db, CancellationToken ct) =>
                await LoadTimetableAsync(month, db, ct, withReview: true) is var (m, error) && m is not null ? Results.Ok(m) : error!)
            .AddEndpointFilter<ETagFilter>();

        // Home's "who is on call now": yesterday, today and tomorrow only (before 08:00 it's still yesterday's people;
        // after 17:00 the next shift is tomorrow's), instead of whole months of every rota.
        api.MapGet("/oncall/now", async (RotaDbContext db, LocalClock clock, CancellationToken ct) =>
            {
                if (db.FacilityId is not { } facility) return Results.Problem("Pick a hospital first.", statusCode: StatusCodes.Status400BadRequest);
                var (duties, days) = await LoadDaysAsync(facility, clock.Today.AddDays(-1), clock.Today.AddDays(1), true, db, ct);
                return Results.Ok(new TimetableRangeDto(duties, days));
            })
            .AddEndpointFilter<ETagFilter>();

        // The month's timetable to print or share: every rota's columns side by side, as on the Timetable page.
        api.MapGet("/timetable.xlsx", async (string? month, RotaDbContext db, CancellationToken ct) =>
        {
            var (m, error) = await LoadTimetableAsync(month, db, ct);
            if (m is null) return error!;
            var (columns, days) = TimetableGrid(m);
            return Results.File(ExcelExports.Grid(columns, days), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                $"Timetable {m.Year}-{m.Month:00}.xlsx");
        });
        api.MapGet("/timetable.pdf", async (string? month, RotaDbContext db, CancellationToken ct) =>
        {
            var (m, error) = await LoadTimetableAsync(month, db, ct);
            if (m is null) return error!;
            var (columns, days) = TimetableGrid(m);
            string title = "On-call timetable, " + new DateOnly(m.Year, m.Month, 1).ToString("MMMM yyyy", CultureInfo.InvariantCulture);
            var pdf = await Task.Run(() => RotaReportPdf.Timetable(title, columns, days), ct);
            return Results.File(pdf, "application/pdf", $"Timetable {m.Year}-{m.Month:00}.pdf");
        });

        api.MapGet("/periods/{id:guid}/rota", async (Guid id, RotaDbContext db, LocalClock clock, CancellationToken ct) =>
        {
            var period = await db.Periods.FindAsync([id], ct);
            // The published rota, or else the one in review.
            var run = await db.Runs.Include(r => r.Assignments).Where(r => r.PeriodId == id && (r.IsPublished || r.IsInReview))
                .OrderByDescending(r => r.IsPublished).FirstOrDefaultAsync(ct);
            if (period is null || run is null) return Results.NotFound();

            var names = await Mapping.NamesAsync(db, run.Assignments.Select(a => a.PersonId), ct);
            var holidays = await Mapping.HolidaysAsync(db, period.Id, ct);
            var days = Mapping.ToDays(run.Assignments, names, holidays);
            // Each assigned officer's phone, so colleagues on the same rota can call or message whoever covers a day.
            var today = clock.Today;
            var ids = days.Where(d => d.PersonId is not null).Select(d => d.PersonId!.Value).Distinct().ToList();
            var phones = await db.People.Where(p => ids.Contains(p.Id) && p.Phone != null).ToDictionaryAsync(p => p.Id, p => p.Phone, ct);
            days = days.Select(d => d.PersonId is { } pid && phones.TryGetValue(pid, out var phone) ? d with { PersonPhone = phone } : d).ToList();
            return Results.Ok(new PublishedRotaDto(period.ToDto(today), run.Id, days, !run.IsPublished));
        }).AddEndpointFilter<ETagFilter>();
    }

    /// <summary>
    /// Everyone on call in a month across the duties (first caller, second caller, specialist, DSA): each duty's own published
    /// periods, put together here. Everyone in the hospital reads it, whichever rota they are on. With withReview, a period
    /// not yet published shows its rota in review, each of its cells flagged (the printed exports stay published only).
    /// </summary>
    private static async Task<(TimetableMonthDto? Month, IResult? Error)> LoadTimetableAsync(string? month, RotaDbContext db, CancellationToken ct,
        bool withReview = false)
    {
        if (db.FacilityId is not { } facility)
            return (null, Results.Problem("Pick a hospital first.", statusCode: StatusCodes.Status400BadRequest));
        if (!DateOnly.TryParseExact((month ?? "") + "-01", "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var first))
            return (null, Results.ValidationProblem(new Dictionary<string, string[]> { ["month"] = ["Use YYYY-MM."] }));
        var (duties, days) = await LoadDaysAsync(facility, first, first.AddMonths(1).AddDays(-1), withReview, db, ct);
        return (new TimetableMonthDto(first.Year, first.Month, duties, days), null);
    }

    /// <summary>Every rota's cells from first to last (see <see cref="LoadTimetableAsync"/>).</summary>
    private static async Task<(List<TimetableDutyDto> Duties, List<TimetableDayDto> Days)> LoadDaysAsync(Guid facility, DateOnly first,
        DateOnly last, bool withReview, RotaDbContext db, CancellationToken ct)
    {
        // Past the duty filter (it keeps each officer to their own rota's pages), but still only this hospital.
        var periods = db.Periods.IgnoreQueryFilters().Where(p => p.FacilityId == facility && p.StartDate <= last && p.EndDate >= first);
        var runs = (await db.Runs.IgnoreQueryFilters()
                .Where(r => (r.IsPublished || (withReview && r.IsInReview)) && periods.Any(p => p.Id == r.PeriodId))
                .Select(r => new { r.Id, r.PeriodId, r.Period!.Name, r.Period.Duty, r.IsPublished }).ToListAsync(ct))
            .GroupBy(r => r.PeriodId).Select(g => g.OrderByDescending(r => r.IsPublished).First()).ToList();
        var runIds = runs.Select(r => r.Id).ToList();
        var shifts = await db.Assignments.IgnoreQueryFilters()
            .Where(a => runIds.Contains(a.RunId) && a.Date >= first && a.Date <= last).ToListAsync(ct);
        var ids = shifts.Where(a => a.PersonId != null).Select(a => a.PersonId!.Value).Distinct().ToList();
        var people = await db.People.IgnoreQueryFilters().Where(p => ids.Contains(p.Id))
            .ToDictionaryAsync(p => p.Id, p => new { p.Name, p.Phone }, ct);
        var periodIds = runs.Select(r => r.PeriodId).ToList();
        var holidays = (await db.PeriodDays.IgnoreQueryFilters()
                .Where(d => periodIds.Contains(d.PeriodId) && d.Kind == PeriodDayKind.Holiday && d.Date >= first && d.Date <= last)
                .Select(d => new { d.Date, d.Name }).ToListAsync(ct))
            .GroupBy(d => d.Date).ToDictionary(g => g.Key, g => g.First().Name);
        int weekendDays = await db.WeekendDaysAsync(facility, ct);
        var dutyOf = runs.ToDictionary(r => r.Id, r => r.Duty);
        var inReview = runs.Where(r => !r.IsPublished).Select(r => r.Id).ToHashSet();

        var days = Mapping.Days(first, last).Select(d => new TimetableDayDto(d,
                Rota.Core.Weekends.Is(d, weekendDays) || holidays.ContainsKey(d), holidays.GetValueOrDefault(d),
                shifts.Where(a => a.Date == d).OrderBy(a => dutyOf[a.RunId]).ThenBy(a => a.Slot)
                    .Select(a => a.PersonId is { } pid && people.TryGetValue(pid, out var p)
                        ? new TimetableCellDto(dutyOf[a.RunId], a.Slot, pid, p.Name, p.Phone, inReview.Contains(a.RunId))
                        : new TimetableCellDto(dutyOf[a.RunId], a.Slot, null, null, null, inReview.Contains(a.RunId)))
                    .ToList()))
            .ToList();
        var duties = Enum.GetValues<Duty>().Select(duty => new TimetableDutyDto(duty,
            runs.Where(r => r.Duty == duty).Select(r => r.Name).Distinct().ToList())).ToList();
        return (duties, days);
    }

    /// <summary>The Timetable page's columns, in the department timetable's order.</summary>
    private static readonly (Duty Duty, ShiftSlot Slot, string Title)[] TimetableColumns =
    [
        (Duty.Primary, ShiftSlot.OnCall, "First caller"),
        (Duty.Second, ShiftSlot.DayCallOmfs, "Day call OMFS"),
        (Duty.Second, ShiftSlot.DayCallPaeds, "Day call PAEDS"),
        (Duty.Second, ShiftSlot.OnCall, "Second caller"),
        (Duty.Dsa, ShiftSlot.OnCall, "DSA"),
        (Duty.Specialist, ShiftSlot.SpecialistOmfs, "Specialist OMFS"),
        (Duty.Specialist, ShiftSlot.SpecialistPaeds, "Specialist PAEDS"),
    ];

    /// <summary>The month as rows for the exports: only the rotas with something published that month get a column.</summary>
    private static (List<string> Columns, List<GridDay> Days) TimetableGrid(TimetableMonthDto m)
    {
        var cols = TimetableColumns.Where(c => m.Duties.Any(d => d.Duty == c.Duty && d.Periods.Count > 0)).ToList();
        var days = m.Days.Select(d => new GridDay(d.Date, d.IsWeekendHoliday, d.HolidayName,
            cols.Select(c => d.Cells.FirstOrDefault(x => x.Duty == c.Duty && x.Slot == c.Slot)?.Name).ToList())).ToList();
        return (cols.Select(c => c.Title).ToList(), days);
    }

    private static bool CanAccess(HttpContext http, Guid personId) => http.User.IsAdmin() || http.User.PersonId() == personId;

    private static string? Clean(string? note) => string.IsNullOrWhiteSpace(note) ? null : note.Trim();

    private static async Task<EntriesDto> LoadEntriesAsync(RotaDbContext db, Guid personId, RotaPeriod period, CancellationToken ct)
    {
        var leave = await db.LeaveDays
            .Where(l => l.PersonId == personId && l.ApprovalId == null && l.Date >= period.StartDate && l.Date <= period.EndDate)
            .OrderBy(l => l.Date).Select(l => new LeaveEntryDto(l.Date, l.Note, false)).ToListAsync(ct);
        var preferred = await db.PreferredDates
            .Where(p => p.PersonId == personId && p.Date >= period.StartDate && p.Date <= period.EndDate)
            .OrderBy(p => p.Date).Select(p => p.Date).ToListAsync(ct);
        var confirmed = await db.LeaveApprovals
            .Where(a => a.PersonId == personId && a.StartDate <= period.EndDate && a.EndDate >= period.StartDate)
            .OrderBy(a => a.StartDate)
            .Select(a => new ConfirmedLeaveDto(a.Id, a.StartDate, a.EndDate, a.Reason, a.Reference)).ToListAsync(ct);
        bool excluded = await db.PeriodExclusions.AnyAsync(x => x.PeriodId == period.Id && x.PersonId == personId, ct);
        return new EntriesDto(leave, preferred, confirmed, excluded, Revision(leave, preferred));
    }

    /// <summary>Stable hash of the saved leave (date and note) and preferred dates, so a save can tell if another device changed them.</summary>
    private static string Revision(IEnumerable<LeaveEntryDto> leave, IEnumerable<DateOnly> preferred)
    {
        string text = string.Join('|', leave.OrderBy(l => l.Date).Select(l => $"{l.Date:O}={l.Note}")) + "#" +
                      string.Join('|', preferred.Order().Select(d => d.ToString("O")));
        return Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(text)))[..16].ToLowerInvariant();
    }
}
