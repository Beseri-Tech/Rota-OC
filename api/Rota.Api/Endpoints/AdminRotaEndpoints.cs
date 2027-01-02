using Microsoft.EntityFrameworkCore;
using Rota.Api.Data;
using Rota.Api.Auth;
using Rota.Api.Reports;
using Rota.Api.Services;
using Rota.Core.Excel;
using Rota.Core.Generation;
using Rota.Core.Leave;

namespace Rota.Api.Endpoints;

public static class AdminRotaEndpoints
{
    private const string Xlsx = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    public static void MapRotaEndpoints(this RouteGroupBuilder admin)
    {
        var g = admin.WithTags("Admin rota");

        g.MapPost("/periods/{id:guid}/generate", async (Guid id, GenerateRequest? req, RotaDbContext db, HttpContext http,
            ILogger<RotaGenerator> log, CancellationToken ct) =>
        {
            var period = await db.Periods.FindAsync([id], ct);
            if (period is null) return Results.NotFound();
            if (period.Status == PeriodStatus.Open)
                return Results.Problem("Lock the period first so leave can't change while you generate.",
                    statusCode: StatusCodes.Status409Conflict);

            // ponytail: specialists are always by hand for now; a block planner (length per department) when the owner wants one.
            if (await db.IsManualAsync(period.Duty, period.FacilityId, ct)) return Results.Ok(await BlankRunAsync(db, period, http, ct));
            var input = await BuildInputAsync(db, period, req?.Seed, ct);
            if (input.People.Count == 0)
                return Results.Problem("There are no active people.", statusCode: StatusCodes.Status409Conflict);

            // Second callers also get day call (weekly OMFS + PAEDS blocks); every other duty is one on-call a day.
            List<DayCall> dayCalls = [];
            RotaResult result;
            if (period.Duty == Duty.Second)
            {
                var callers = await SecondCallersAsync(db, period, input, ct);
                if (callers is null)
                    return Results.Problem("Give every second caller a department (OMFS or PAEDS) first.", statusCode: StatusCodes.Status409Conflict);
                var (carryOver, carryWarning) = await CarryOverAsync(db, period, ct);
                var second = await Task.Run(() => SecondCallPlanner.Generate(input, callers, carryOver, ct), ct);
                (result, dayCalls) = (carryWarning is null ? second.OnCall : second.OnCall with { Warnings = [carryWarning, .. second.OnCall.Warnings] },
                    second.DayCalls.ToList());
            }
            else result = await Task.Run(() => new RotaGenerator().Generate(input, cancellationToken: ct), ct);
            log.LogInformation("Generated rota for {Period}: seed {Seed}, objective {Objective:F1}", period.Name, result.Seed, result.Objective);

            var run = new RotaRun
            {
                PeriodId = id,
                Seed = result.Seed,
                Objective = result.Objective,
                Warnings = result.Warnings.ToList(),
                Assignments = result.Assignments.Select(a => new Data.ShiftAssignment
                {
                    Date = a.Date, PersonId = a.PersonId, IsWeekendHoliday = a.IsWeekendHoliday,
                }).Concat(dayCalls.Select(d => new Data.ShiftAssignment
                {
                    Slot = d.Omfs ? ShiftSlot.DayCallOmfs : ShiftSlot.DayCallPaeds, Date = d.Date, PersonId = d.PersonId,
                })).ToList(),
            };
            db.Runs.Add(run);
            Mapping.Log(db, http, "run.generate", null, new { period = period.Name, run.Seed, unassigned = run.Assignments.Count(a => a.PersonId == null) }, run.Id);
            await db.SaveChangesAsync(ct);

            return Results.Ok(await RunDetailAsync(db, run.Id, ct));
        });

        g.MapGet("/periods/{id:guid}/runs", async (Guid id, RotaDbContext db, CancellationToken ct) =>
        {
            var runs = await db.Runs.Include(r => r.Assignments).Where(r => r.PeriodId == id)
                .OrderByDescending(r => r.CreatedAt).ToListAsync(ct);
            return runs.Select(ToDto);
        });

        g.MapGet("/runs/{id:guid}", async (Guid id, RotaDbContext db, CancellationToken ct) =>
            await RunDetailAsync(db, id, ct) is { } detail ? Results.Ok(detail) : Results.NotFound());

        // What to look at before publishing (shown in the Publish confirmation; it warns, never blocks).
        g.MapGet("/runs/{id:guid}/checks", async (Guid id, RotaDbContext db, CancellationToken ct) =>
        {
            var run = await db.Runs.Include(r => r.Assignments).Include(r => r.Period).FirstOrDefaultAsync(r => r.Id == id, ct);
            return run?.Period is null ? Results.NotFound() : Results.Ok(await PublishChecksAsync(db, run, ct));
        });

        g.MapPut("/runs/{id:guid}/assignments/{date}", async (Guid id, DateOnly date, OverrideRequest req, RotaDbContext db,
            Notifier notify, HttpContext http, CancellationToken ct, ShiftSlot kind = ShiftSlot.OnCall) =>
        {
            var run = await db.Runs.Include(r => r.Assignments).Include(r => r.Period).FirstOrDefaultAsync(r => r.Id == id, ct);
            var slot = run?.Assignments.FirstOrDefault(a => a.Date == date && a.Slot == kind);
            if (run is null || slot is null) return Results.NotFound();
            if (run.IsPublished)
                return Results.Problem("Unpublish the rota before changing it.", statusCode: StatusCodes.Status409Conflict);
            if (req.Through is { } through && (through < date || through.DayNumber - date.DayNumber > 62))
                return Results.Problem("The last day must be on or after the first, and within about two months.", statusCode: StatusCodes.Status400BadRequest);

            // One day, or a block of days in the same slot (only the days this rota has).
            var block = run.Assignments.Where(a => a.Slot == kind && a.Date >= date && a.Date <= (req.Through ?? date)).OrderBy(a => a.Date).ToList();
            var warnings = new List<string>();
            if (req.PersonId is { } pid)
            {
                var person = await db.People.FindAsync([pid], ct);
                if (person is null) return Results.NotFound();
                foreach (var a in block)
                    foreach (var w in await PlacementWarningsAsync(db, run, person, a.Date, [], ct, kind))
                        if (!warnings.Contains(w)) warnings.Add(w);
            }

            var previous = slot.PersonId;
            foreach (var a in block)
            {
                a.PersonId = req.PersonId;
                a.IsManual = true;
            }

            // Officers are looking at a rota in review, so tell them when the admin moves them.
            if (run.IsInReview && previous != req.PersonId)
            {
                string day = SwapEndpoints.Day(date);
                if (previous is { } off)
                    await notify.ToPeopleAsync([off], Notifier.ShiftChanged, $"Removed from duty: {day}",
                        $"Changed in the {run.Period!.Name} draft rota.", $"/my-oncall?period={run.PeriodId}", email: false, ct);
                if (req.PersonId is { } on)
                    await notify.ToPeopleAsync([on], Notifier.ShiftChanged, $"Assigned on-call: {day}",
                        $"Changed in the {run.Period!.Name} draft rota.", $"/my-oncall?period={run.PeriodId}", email: false, ct);
                await SwapEndpoints.ExpireStaleAsync(db, run, notify, ct);
            }
            Mapping.Log(db, http, "run.override", req.PersonId, new { period = run.Period!.Name, date, through = req.Through, slot = kind }, id,
                new { date, Officer = await Audit.PersonNameAsync(db, previous, ct) },
                new { date, Officer = await Audit.PersonNameAsync(db, req.PersonId, ct) });
            await db.SaveChangesAsync(ct);

            var detail = await RunDetailAsync(db, id, ct);
            return Results.Ok(new OverrideResponse(detail!.Days.Single(d => d.Date == date && d.Slot == kind), warnings));
        });

        // Change a published rota without unpublishing it: swap two officers' dates, or give one date to someone else.
        // Only the officers involved are told (in the app and by email); everyone else's rota is untouched.
        g.MapPost("/runs/{id:guid}/published-change", async (Guid id, PublishedChangeRequest req, RotaDbContext db, Notifier notify,
            ReportArchive archive, HttpContext http, CancellationToken ct) =>
        {
            bool isSwap = req.Kind == "swap";
            if (!isSwap && req.Kind != "replace") return Results.Problem("Kind must be swap or replace.", statusCode: StatusCodes.Status400BadRequest);

            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var run = await db.Runs.Include(r => r.Assignments).Include(r => r.Period).FirstOrDefaultAsync(r => r.Id == id, ct);
            if (run?.Period is null) return Results.NotFound();
            if (!run.IsPublished)
                return Results.Problem("Only a published rota can be changed this way. Edit a draft rota directly.", statusCode: StatusCodes.Status409Conflict);

            var slotA = run.Assignments.FirstOrDefault(a => a.Date == req.DateA && a.Slot == req.Slot);
            if (slotA?.PersonId is not { } officerA)
                return Results.Problem($"Nobody is on call on {SwapEndpoints.Day(req.DateA)}.", statusCode: StatusCodes.Status400BadRequest);

            var warnings = new List<string>();
            Person? personA = await db.People.FindAsync([officerA], ct), personB;
            string day = SwapEndpoints.Day(req.DateA), period = run.Period.Name;

            if (isSwap)
            {
                var slotB = req.DateB is { } db2 ? run.Assignments.FirstOrDefault(a => a.Date == db2 && a.Slot == req.Slot) : null;
                if (slotB?.PersonId is not { } officerB)
                    return Results.Problem("Pick a second date where someone is on call.", statusCode: StatusCodes.Status400BadRequest);
                if (officerA == officerB)
                    return Results.Problem("Both dates belong to the same officer.", statusCode: StatusCodes.Status400BadRequest);
                personB = await db.People.FindAsync([officerB], ct);
                var dateB = slotB.Date;
                string dayB = SwapEndpoints.Day(dateB);
                HashSet<DateOnly> moved = [slotA.Date, dateB];
                warnings.AddRange(await PlacementWarningsAsync(db, run, personA!, dateB, moved, ct, req.Slot));
                warnings.AddRange(await PlacementWarningsAsync(db, run, personB!, slotA.Date, moved, ct, req.Slot));
                if (warnings.Count > 0 && !req.Force) return Results.Ok(new PublishedChangeResponse(false, warnings));

                (slotA.PersonId, slotB.PersonId) = (officerB, officerA);
                slotA.IsManual = slotB.IsManual = true;
                await notify.ToPeopleAsync([officerA], Notifier.ShiftChanged, $"On-call date changed ({period})",
                    $"New on-call date: {dayB} (was {day}).", $"/my-oncall?period={run.PeriodId}", email: true, ct,
                    emailBody: $"The admin changed the published {period} rota. You're now on call on {dayB} instead of {day}.");
                await notify.ToPeopleAsync([officerB], Notifier.ShiftChanged, $"On-call date changed ({period})",
                    $"New on-call date: {day} (was {dayB}).", $"/my-oncall?period={run.PeriodId}", email: true, ct,
                    emailBody: $"The admin changed the published {period} rota. You're now on call on {day} instead of {dayB}.");
                Mapping.Log(db, http, "run.swap-published", null,
                    new { period, dateA = slotA.Date, dateB, officerA = personA!.Name, officerB = personB!.Name }, id,
                    new Dictionary<string, string> { [day] = personA.Name, [dayB] = personB.Name },
                    new Dictionary<string, string> { [day] = personB.Name, [dayB] = personA.Name });
            }
            else
            {
                if (req.PersonId is not { } newId)
                    return Results.Problem("Pick the officer who takes this date.", statusCode: StatusCodes.Status400BadRequest);
                if (newId == officerA)
                    return Results.Problem("That officer is already on call on this date.", statusCode: StatusCodes.Status400BadRequest);
                personB = await db.People.FindAsync([newId], ct);
                if (personB is null) return Results.NotFound();
                warnings.AddRange(await PlacementWarningsAsync(db, run, personB, slotA.Date, [], ct, req.Slot));
                if (warnings.Count > 0 && !req.Force) return Results.Ok(new PublishedChangeResponse(false, warnings));

                slotA.PersonId = newId;
                slotA.IsManual = true;
                await notify.ToPeopleAsync([officerA], Notifier.ShiftChanged, $"Removed from duty: {day}",
                    $"{personB.Name} now covers {day} ({period} rota).", $"/my-oncall?period={run.PeriodId}", email: true, ct);
                await notify.ToPeopleAsync([newId], Notifier.ShiftChanged, $"Assigned on-call: {day}",
                    $"You cover {day} in place of {personA!.Name} ({period} rota).",
                    $"/my-oncall?period={run.PeriodId}", email: true, ct);
                Mapping.Log(db, http, "run.replace-published", null,
                    new { period, date = slotA.Date, officer = personA!.Name, replacement = personB.Name }, id,
                    new { date = slotA.Date, Officer = personA.Name }, new { date = slotA.Date, Officer = personB.Name });
            }

            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            // Keep the saved PDF record in step with the rota (never blocks the change).
            await archive.TrySaveAsync(id, http.User.AccountId(), ct);
            return Results.Ok(new PublishedChangeResponse(true, warnings));
        });

        // Show a draft to officers so they can check their dates and swap before it's published.
        g.MapPost("/runs/{id:guid}/review", async (Guid id, ReviewRequest? req, RotaDbContext db, Notifier notify, HttpContext http,
            CancellationToken ct) =>
        {
            var run = await db.Runs.Include(r => r.Period).Include(r => r.Assignments).FirstOrDefaultAsync(r => r.Id == id, ct);
            if (run?.Period is null) return Results.NotFound();
            if (run.IsPublished || run.Period.Status == PeriodStatus.Published)
                return Results.Problem("Unpublish the rota first.", statusCode: StatusCodes.Status409Conflict);
            if (run.Period.Status == PeriodStatus.Open)
                return Results.Problem("Lock the period first.", statusCode: StatusCodes.Status409Conflict);

            await using var tx = await db.Database.BeginTransactionAsync(ct);
            // Only one rota in review per period: an earlier one goes back to draft and its requests close.
            foreach (var other in await db.Runs.Include(r => r.Assignments)
                         .Where(r => r.PeriodId == run.PeriodId && r.IsInReview && r.Id != id).ToListAsync(ct))
            {
                other.IsInReview = false;
                await SwapEndpoints.ExpireStaleAsync(db, other, notify, ct, "a new version of the rota is under review");
            }
            await db.SaveChangesAsync(ct);

            run.IsInReview = true;
            run.Period.Status = PeriodStatus.Review;
            run.Period.SwapDeadline = req?.SwapDeadline;
            string swaps = req?.SwapDeadline is { } d ? $"Swaps close {SwapEndpoints.Day(d)}." : "Swaps are open until it's published.";
            await notify.ToOnCallOfficersAsync(run.Period.Duty, Notifier.Review, $"{run.Period.Name} draft rota ready",
                $"Check your dates. {swaps}", $"/my-oncall?period={run.PeriodId}", email: true, ct);
            Mapping.Log(db, http, "run.review", null, new { period = run.Period.Name, req?.SwapDeadline }, id);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/runs/{id:guid}/withdraw-review", async (Guid id, RotaDbContext db, Notifier notify, HttpContext http,
            CancellationToken ct) =>
        {
            var run = await db.Runs.Include(r => r.Period).Include(r => r.Assignments).FirstOrDefaultAsync(r => r.Id == id, ct);
            if (run?.Period is null) return Results.NotFound();
            if (!run.IsInReview) return Results.NoContent();

            run.IsInReview = false;
            run.Period.Status = PeriodStatus.Locked;
            await SwapEndpoints.ExpireStaleAsync(db, run, notify, ct, "the rota has been returned to draft");
            await notify.ToOnCallOfficersAsync(run.Period.Duty, Notifier.Review, $"{run.Period.Name} draft rota withdrawn",
                "The admin is revising it. You'll be told when it's ready.", $"/my-oncall?period={run.PeriodId}", email: false, ct);
            Mapping.Log(db, http, "run.withdraw-review", null, new { period = run.Period.Name }, id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/runs/{id:guid}/publish", async (Guid id, RotaDbContext db, Notifier notify, ReportArchive archive, HttpContext http,
            CancellationToken ct) =>
        {
            var run = await db.Runs.Include(r => r.Period).Include(r => r.Assignments).FirstOrDefaultAsync(r => r.Id == id, ct);
            if (run?.Period is null) return Results.NotFound();

            await using var tx = await db.Database.BeginTransactionAsync(ct);
            await db.Runs.Where(r => r.PeriodId == run.PeriodId && r.IsPublished && r.Id != id)
                .ExecuteUpdateAsync(s => s.SetProperty(r => r.IsPublished, false).SetProperty(r => r.PublishedAt, (DateTimeOffset?)null), ct);
            await db.Runs.Where(r => r.PeriodId == run.PeriodId && r.IsInReview && r.Id != id)
                .ExecuteUpdateAsync(s => s.SetProperty(r => r.IsInReview, false), ct);
            await db.SwapRequests.Where(s => s.Status == SwapStatus.Pending && s.RunId != id &&
                                             db.Runs.Any(r => r.Id == s.RunId && r.PeriodId == run.PeriodId))
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.Status, SwapStatus.Expired), ct);

            run.IsPublished = true;
            run.IsInReview = false;
            run.PublishedAt = DateTimeOffset.UtcNow;
            run.Period.Status = PeriodStatus.Published;
            await SwapEndpoints.ExpireStaleAsync(db, run, notify, ct, "the rota has been published");
            await notify.ToOnCallOfficersAsync(run.Period.Duty, Notifier.Published, $"{run.Period.Name} rota published",
                "The final rota is out. Check your on-call dates.", $"/my-oncall?period={run.PeriodId}", email: true, ct);
            Mapping.Log(db, http, "run.publish", null, new { period = run.Period.Name }, id);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);

            // Keep a PDF record of the published rota in R2 (never blocks the publish).
            await archive.TrySaveAsync(id, http.User.AccountId(), ct);
            return Results.NoContent();
        });

        g.MapPost("/runs/{id:guid}/unpublish", async (Guid id, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            var run = await db.Runs.Include(r => r.Period).FirstOrDefaultAsync(r => r.Id == id, ct);
            if (run?.Period is null) return Results.NotFound();
            if (!run.IsPublished) return Results.NoContent();

            run.IsPublished = false;
            run.PublishedAt = null;
            run.Period.Status = PeriodStatus.Locked;
            Mapping.Log(db, http, "run.unpublish", null, new { period = run.Period.Name }, id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapDelete("/runs/{id:guid}", async (Guid id, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            var run = await db.Runs.Include(r => r.Period).FirstOrDefaultAsync(r => r.Id == id, ct);
            if (run is null) return Results.NotFound();
            if (run.IsPublished)
                return Results.Problem("Unpublish the rota before deleting it.", statusCode: StatusCodes.Status409Conflict);
            if (run.IsInReview)
                return Results.Problem("Take the rota back to draft before deleting it.", statusCode: StatusCodes.Status409Conflict);

            db.Runs.Remove(run);
            Mapping.Log(db, http, "run.delete", null, new { period = run.Period?.Name, run.Seed }, id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        // ---------------- exports ----------------

        g.MapGet("/runs/{id:guid}/timetable.xlsx", async (Guid id, RotaDbContext db, CancellationToken ct) =>
        {
            var run = await db.Runs.Include(r => r.Period).Include(r => r.Assignments).FirstOrDefaultAsync(r => r.Id == id, ct);
            if (run?.Period is null) return Results.NotFound();

            var names = await Mapping.NamesAsync(db, run.Assignments.Select(a => a.PersonId), ct);
            var holidays = await Mapping.HolidaysAsync(db, run.Period.Id, ct);
            // Second caller and specialist rotas: a column per slot (day call, specialist OMFS/PAEDS).
            if (run.Assignments.Any(a => a.Slot != ShiftSlot.OnCall))
            {
                var (columns, grid) = Mapping.SlotGrid(run.Assignments, names, holidays);
                return Results.File(ExcelExports.Grid(columns, grid), Xlsx, $"Rota {run.Period.Name}.xlsx");
            }
            var days = run.Assignments.Where(a => a.Slot == ShiftSlot.OnCall).OrderBy(a => a.Date)
                .Select(a => new TimetableDay(a.Date, a.PersonId is { } p ? names.GetValueOrDefault(p) : null,
                    a.IsWeekendHoliday, holidays.ContainsKey(a.Date)))
                .ToList();

            return Results.File(ExcelExports.Timetable(days), Xlsx, $"Rota {run.Period.Name}.xlsx");
        });

        // Record of a published rota for the admin's files: assignments, reasons, swaps, overrides and the audit trail.
        g.MapGet("/runs/{id:guid}/report.pdf", async (Guid id, RotaDbContext db, LeaveLimits limits, LocalClock clock, ReportArchive archive,
            HttpContext http, CancellationToken ct) =>
        {
            var run = await db.Runs.Include(r => r.Period).FirstOrDefaultAsync(r => r.Id == id, ct);
            if (run?.Period is null) return Results.NotFound();
            if (!run.IsPublished)
                return Results.Problem("The report is only available once the rota is published.", statusCode: StatusCodes.Status409Conflict);

            string by = await archive.NameOfAsync(http.User.AccountId(), ct);
            var data = await RotaReportBuilder.BuildAsync(db, limits, clock, id, by, ct);
            if (data is null) return Results.NotFound();

            var pdf = await Task.Run(() => RotaReportPdf.Render(data), ct);
            Mapping.Log(db, http, "run.report", null, new { period = run.Period.Name }, id);
            await db.SaveChangesAsync(ct);
            return Results.File(pdf, "application/pdf", $"Rota report {run.Period.Name}.pdf");
        });

        // The saved PDF reports (kept in R2) and the published rotas that don't have one yet.
        g.MapGet("/reports", async (Guid? facilityId, ReportArchive archive, CancellationToken ct) => await archive.ListAsync(facilityId, ct));

        g.MapPost("/runs/{id:guid}/report/archive", async (Guid id, ReportArchive archive, RotaDbContext db, HttpContext http,
            ILogger<ReportArchive> log, CancellationToken ct) =>
        {
            if (!archive.Enabled)
                return Results.Problem("Document storage isn't set up yet. Ask the admin to configure Cloudflare R2.", statusCode: StatusCodes.Status503ServiceUnavailable);
            var run = await db.Runs.FindAsync([id], ct);
            if (run is null) return Results.NotFound();
            if (!run.IsPublished)
                return Results.Problem("The report is only available once the rota is published.", statusCode: StatusCodes.Status409Conflict);
            ArchivedReportDto? saved;
            try { saved = await archive.SaveAsync(id, http.User.AccountId(), ct); }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                log.LogError(e, "Could not save the PDF report for rota run {RunId}", id);
                return Results.Problem($"The report could not be saved ({e.GetType().Name}: {e.Message}). Check the R2 settings and try again.",
                    statusCode: StatusCodes.Status502BadGateway);
            }
            if (saved is null) return Results.NotFound();
            Mapping.Log(db, http, "run.report-save", null, new { period = saved.PeriodName }, id);
            await db.SaveChangesAsync(ct);
            return Results.Ok(saved);
        });

        g.MapGet("/periods/{id:guid}/leave.xlsx", async (Guid id, RotaDbContext db, CancellationToken ct) =>
        {
            var period = await db.Periods.FindAsync([id], ct);
            if (period is null) return Results.NotFound();

            var rows = await db.Pool(period.Duty).Where(p => p.Status == OfficerStatus.OnCall).OrderBy(p => p.SortOrder).ThenBy(p => p.Name)
                .Select(p => new LeaveExportRow(p.Name,
                    p.Leave.Where(l => l.Date >= period.StartDate && l.Date <= period.EndDate).Select(l => l.Date).ToList()))
                .ToListAsync(ct);
            return Results.File(ExcelExports.LeaveSheet(rows, period.StartDate, period.EndDate), Xlsx, $"Leave {period.Name}.xlsx");
        });
    }

    /// <summary>
    /// Reasons the admin may not want this officer on this date. <paramref name="ignoreDates"/> are dates whose current
    /// owner is being moved in the same change, so they don't count as the officer's other shifts.
    /// </summary>
    private static async Task<List<string>> PlacementWarningsAsync(RotaDbContext db, RotaRun run, Person person, DateOnly date,
        HashSet<DateOnly> ignoreDates, CancellationToken ct, ShiftSlot slot = ShiftSlot.OnCall)
    {
        var warnings = new List<string>();
        if (run.Period is { } period && person.Duty != period.Duty)
            warnings.Add($"{person.Name} is not on the {DutyText.Name(period.Duty)} rota.");
        if (slot.Department() is { } dept && person.Department != dept)
            warnings.Add($"{person.Name} is not in {(dept == Department.Omfs ? "OMFS" : "PAEDS")}.");
        // Day call and the on-call that evening are never the same officer; nor is one specialist on call for both departments.
        if (run.Assignments.Any(a => a.PersonId == person.Id && a.Date == date && a.Slot != slot && !ignoreDates.Contains(a.Date)))
            warnings.Add($"{person.Name} already has {(slot == ShiftSlot.OnCall ? "day call" : slot.IsDayCall() ? "the on-call" : "the other department")} on {LeaveText.Format(date)}.");
        if (person.Status != OfficerStatus.OnCall) warnings.Add($"{person.Name} is not on call ({person.StatusReason ?? person.Status.ToString()}).");
        if (await db.LeaveDays.AnyAsync(l => l.PersonId == person.Id && l.Date == date, ct))
            warnings.Add($"{person.Name} is on leave on {LeaveText.Format(date)}.");
        if (BlockedDays.IsBlocked(person.BlockedWeekdays, date))
            warnings.Add($"{person.Name} can't be on call on {date.DayOfWeek}s{(person.BlockedReason is null ? "" : $" ({person.BlockedReason})")}.");
        if (await ClinicBlocks.OnAsync(db, person.Id, date, ct) is (true, var clinicReason))
            warnings.Add($"{person.Name}'s clinic is blocked on {LeaveText.Format(date)}{(clinicReason is null ? "" : $" ({clinicReason})")}.");
        if (slot == ShiftSlot.OnCall)
        {
            var neighbours = run.Assignments.Where(a => a.Slot == ShiftSlot.OnCall && a.PersonId == person.Id && !ignoreDates.Contains(a.Date) &&
                                                        Math.Abs(a.Date.DayNumber - date.DayNumber) == 1);
            warnings.AddRange(neighbours.Select(a => $"{person.Name} also works {LeaveText.Format(a.Date)} (back-to-back)."));
        }
        return warnings;
    }

    /// <summary>
    /// Before publishing: empty days, each shift's placement warnings (leave, not on call, blocked days or clinic, back-to-back,
    /// two slots on one day: each listed once), day-call weeks split between people, people with no shifts and uneven totals.
    /// </summary>
    internal static async Task<List<RunCheckDto>> PublishChecksAsync(RotaDbContext db, RotaRun run, CancellationToken ct)
    {
        var period = run.Period!;
        var checks = new List<RunCheckDto>();
        string Dates(IEnumerable<DateOnly> ds) { var l = ds.ToList(); return string.Join(", ", l.Take(5).Select(LeaveText.Format)) + (l.Count > 5 ? $" and {l.Count - 5} more" : ""); }

        foreach (var g in run.Assignments.Where(a => a.PersonId is null).GroupBy(a => a.Slot).OrderBy(g => g.Key))
        {
            var dates = g.Select(a => a.Date).Order().ToList();
            checks.Add(new RunCheckDto(dates[0], $"{g.Key.Label()}: no one on {dates.Count} day(s): {Dates(dates)}."));
        }

        var assigned = run.Assignments.Where(a => a.PersonId is not null).OrderBy(a => a.Date).ThenBy(a => a.Slot).ToList();
        var ids = assigned.Select(a => a.PersonId!.Value).Distinct().ToList();
        var people = await db.People.Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id, ct);
        foreach (var a in assigned)
        {
            if (!people.TryGetValue(a.PersonId!.Value, out var person)) continue;
            foreach (var w in await PlacementWarningsAsync(db, run, person, a.Date, [], ct, a.Slot))
            {
                // Each pair once: back-to-back on its first day; two slots on one day from the on-call (or the OMFS specialist).
                if (w.EndsWith("(back-to-back).") && !run.Assignments.Any(x => x.Slot == ShiftSlot.OnCall && x.PersonId == person.Id && x.Date == a.Date.AddDays(1))) continue;
                if (w.Contains(" already has ") && a.Slot is not (ShiftSlot.OnCall or ShiftSlot.SpecialistOmfs)) continue;
                checks.Add(new RunCheckDto(a.Date, $"{LeaveText.Format(a.Date)}: {w}"));
            }
        }

        // Day call is a weekly block: a week shared between people (usually leave) is worth a look.
        foreach (var week in assigned.Where(a => a.Slot.IsDayCall()).GroupBy(a => (a.Slot, Monday: a.Date.AddDays(-(((int)a.Date.DayOfWeek + 6) % 7)))))
        {
            var who = week.Select(a => a.PersonId!.Value).Distinct().ToList();
            if (who.Count > 1)
                checks.Add(new RunCheckDto(week.Min(a => a.Date), $"{week.Key.Slot.Label()}, week of {LeaveText.Format(week.Key.Monday)}: split between " +
                    string.Join(" and ", who.Select(id => people.GetValueOrDefault(id)?.Name ?? "?")) + "."));
        }

        // The rota's own pool: anyone on call with nothing in this rota, and how far apart the on-call totals are.
        var left = await db.PeriodExclusions.Where(x => x.PeriodId == period.Id).Select(x => x.PersonId).ToListAsync(ct);
        var pool = await db.Pool(period.Duty).Where(p => p.Status == OfficerStatus.OnCall && !left.Contains(p.Id))
            .OrderBy(p => p.SortOrder).ThenBy(p => p.Name).Select(p => new { p.Id, p.Name }).ToListAsync(ct);
        var none = pool.Where(p => !ids.Contains(p.Id)).Select(p => p.Name).ToList();
        if (none.Count > 0) checks.Add(new RunCheckDto(null, $"No shifts in this rota: {string.Join(", ", none)}."));
        if (period.Duty != Duty.Specialist && pool.Count > 1)
        {
            var counts = pool.Select(p => (p.Name, N: assigned.Count(a => a.Slot == ShiftSlot.OnCall && a.PersonId == p.Id))).ToList();
            int lo = counts.Min(c => c.N), hi = counts.Max(c => c.N);
            if (hi - lo > 1)
                checks.Add(new RunCheckDto(null, $"On-call shifts per person range from {lo} to {hi} (fewest: {string.Join(", ", counts.Where(c => c.N == lo).Select(c => c.Name))}). " +
                    (run.Seed == 0 ? "Earlier rotas are not counted here." : "The generator also evens out earlier rotas, so this can be intended.")));
        }
        return checks;
    }

    internal static async Task<RotaInput> BuildInputAsync(RotaDbContext db, RotaPeriod period, int? seed, CancellationToken ct)
    {
        var totals = await Totals.ForPeopleAsync(db, excludePeriodId: period.Id, ct: ct);
        var holidays = (await Mapping.HolidaysAsync(db, period.Id, ct)).Keys;

        var left = await db.PeriodExclusions.Where(x => x.PeriodId == period.Id).Select(x => x.PersonId).ToListAsync(ct);
        var people = await db.Pool(period.Duty).Where(p => p.Status == OfficerStatus.OnCall && !left.Contains(p.Id)).OrderBy(p => p.SortOrder).ThenBy(p => p.Name)
            .Select(p => new
            {
                p.Id, p.Name, p.ExtraShift, p.PreferWeekendHoliday, p.WeekendWeight, p.BlockedWeekdays,
                Leave = p.Leave.Where(l => l.Date >= period.StartDate && l.Date <= period.EndDate).Select(l => l.Date).ToList(),
                Preferred = p.PreferredDates.Where(d => d.Date >= period.StartDate && d.Date <= period.EndDate).Select(d => d.Date).ToList(),
            })
            .ToListAsync(ct);

        var clinicBlocked = await ClinicBlocks.ByPersonAsync(db, period.StartDate, period.EndDate, ct);

        var rotaPeople = people.Select(p =>
        {
            var t = totals.GetValueOrDefault(p.Id, PersonTotals.Unknown);
            // Blocked weekdays are days the officer can't work: to the generator they are leave.
            var unavailable = p.Leave.Concat(BlockedDays.Dates(p.BlockedWeekdays, period.StartDate, period.EndDate))
                .Concat(clinicBlocked.GetValueOrDefault(p.Id) ?? []).ToHashSet();
            return new RotaPerson(p.Id, p.Name, unavailable, p.Preferred.ToHashSet(), p.ExtraShift,
                p.PreferWeekendHoliday, p.WeekendWeight, t.Known ? t.WeekendHoliday : null);
        }).ToList();

        return new RotaInput(rotaPeople, period.StartDate, period.EndDate, holidays.ToHashSet(), seed,
            await db.WeekendDaysAsync(period.FacilityId, ct));
    }

    /// <summary>The period's second callers for the day-call planner; null if one of them has no department.</summary>
    private static async Task<List<SecondCaller>?> SecondCallersAsync(RotaDbContext db, RotaPeriod period, RotaInput input, CancellationToken ct)
    {
        var ids = input.People.Select(p => p.Id).ToList();
        var departments = await db.People.Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id, p => p.Department, ct);
        if (departments.Values.Any(d => d is null)) return null;
        var totals = await Totals.ForPeopleAsync(db, excludePeriodId: period.Id, ct: ct);
        return ids.Select(id => new SecondCaller(id, departments[id] == Department.Omfs,
            totals.GetValueOrDefault(id) is { Known: true } t ? t.DayCallWeeks : null)).ToList();
    }

    /// <summary>
    /// A rota that starts mid-week continues that week's day call: who had it on the last working day before the start,
    /// in the same rota's published period. A warning when the week began before the start but nothing is published for it.
    /// </summary>
    private static async Task<(Dictionary<bool, Guid>? Carry, string? Warning)> CarryOverAsync(RotaDbContext db, RotaPeriod period, CancellationToken ct)
    {
        var monday = DateOnly.FromDayNumber(SecondCallPlanner.WeekOf(period.StartDate));
        if (monday == period.StartDate) return (null, null);
        var earlier = await db.Assignments
            .Where(a => a.Slot != ShiftSlot.OnCall && a.PersonId != null && a.Date >= monday && a.Date < period.StartDate &&
                        db.Runs.Any(r => r.Id == a.RunId && r.IsPublished && r.PeriodId != period.Id && r.Period!.Duty == period.Duty))
            .Select(a => new { a.Slot, a.Date, PersonId = a.PersonId!.Value })
            .ToListAsync(ct);
        if (earlier.Count == 0)
        {
            // Only a weekday before the start can have had day call (a rota starting on Saturday has nothing to carry).
            bool weekdayBefore = Enumerable.Range(0, period.StartDate.DayNumber - monday.DayNumber)
                .Any(i => monday.AddDays(i).DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday));
            return (null, weekdayBefore
                ? $"This rota starts mid-week, but no published rota has day call for {monday:d/M}–{period.StartDate.AddDays(-1):d/M}: " +
                  "the week is planned afresh. Publish the previous rota first to carry the week on."
                : null);
        }
        var carry = earlier.GroupBy(a => a.Slot == ShiftSlot.DayCallOmfs)
            .ToDictionary(g => g.Key, g => g.MaxBy(a => a.Date)!.PersonId);
        return (carry, null);
    }

    /// <summary>
    /// A rota to fill in by hand, nobody assigned yet. Specialists: an OMFS and a PAEDS slot every day. Others: the on-call every
    /// day, plus (second callers) the OMFS and PAEDS day call on working days. Seed 0 marks it as made by hand.
    /// </summary>
    internal static async Task<RunDetailDto> BlankRunAsync(RotaDbContext db, RotaPeriod period, HttpContext http, CancellationToken ct)
    {
        var holidays = (await Mapping.HolidaysAsync(db, period.Id, ct)).Keys.ToHashSet();
        int weekend = await db.WeekendDaysAsync(period.FacilityId, ct);
        var days = Enumerable.Range(0, period.EndDate.DayNumber - period.StartDate.DayNumber + 1).Select(period.StartDate.AddDays).ToList();
        var run = new RotaRun
        {
            PeriodId = period.Id,
            Warnings = [period.Duty == Duty.Dsa ? "This rota is assigned by hand: click a day to pick who is on call."
                : "This rota is assigned by hand: click a day to pick who is on, and give a last day to fill a block."],
            Assignments = [.. days.SelectMany(d =>
            {
                bool rest = holidays.Contains(d) || Rota.Core.Weekends.Is(d, weekend);
                ShiftSlot[] slots = period.Duty switch
                {
                    Duty.Specialist => [ShiftSlot.SpecialistOmfs, ShiftSlot.SpecialistPaeds],
                    Duty.Second when !rest => [ShiftSlot.OnCall, ShiftSlot.DayCallOmfs, ShiftSlot.DayCallPaeds],
                    _ => [ShiftSlot.OnCall],
                };
                return slots.Select(s => new Data.ShiftAssignment { Slot = s, Date = d, IsWeekendHoliday = rest });
            })],
        };
        db.Runs.Add(run);
        Mapping.Log(db, http, "run.generate", null, new { period = period.Name, blank = true }, run.Id);
        await db.SaveChangesAsync(ct);
        return (await RunDetailAsync(db, run.Id, ct))!;
    }

    private static RunDto ToDto(RotaRun r)
    {
        var assigned = r.Assignments.Where(a => a.PersonId != null && a.Slot == ShiftSlot.OnCall).OrderBy(a => a.Date).ToList();
        int consecutive = assigned.GroupBy(a => a.PersonId)
            .Sum(g => g.Zip(g.Skip(1)).Count(p => p.Second.Date.DayNumber - p.First.Date.DayNumber == 1));

        return new RunDto(r.Id, r.PeriodId, r.CreatedAt, r.Seed, r.IsPublished, r.IsInReview, r.Warnings,
            r.Assignments.Count(a => a.PersonId == null), consecutive, r.Assignments.Count(a => a.IsManual));
    }

    internal static async Task<RunDetailDto?> RunDetailAsync(RotaDbContext db, Guid id, CancellationToken ct)
    {
        var run = await db.Runs.Include(r => r.Period).Include(r => r.Assignments).AsNoTracking()
            .FirstOrDefaultAsync(r => r.Id == id, ct);
        if (run?.Period is null) return null;

        var period = run.Period;
        var people = await db.People.AsNoTracking().OrderBy(p => p.SortOrder).ThenBy(p => p.Name).ToListAsync(ct);
        var names = people.ToDictionary(p => p.Id, p => p.Name);
        var holidays = await Mapping.HolidaysAsync(db, period.Id, ct);
        var totals = await Totals.ForPeopleAsync(db, excludePeriodId: period.Id, ct: ct);
        var leaveCounts = await db.LeaveDays.Where(l => l.Date >= period.StartDate && l.Date <= period.EndDate)
            .GroupBy(l => l.PersonId).Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);

        var byPerson = run.Assignments.Where(a => a.PersonId != null).GroupBy(a => a.PersonId!.Value)
            .ToDictionary(g => g.Key, g => g.ToList());

        var left = await db.PeriodExclusions.Where(x => x.PeriodId == period.Id).Select(x => x.PersonId).ToListAsync(ct);
        var stats = people.Where(p => (p.OnRota && p.Duty == period.Duty && p.Status == OfficerStatus.OnCall && !left.Contains(p.Id)) || byPerson.ContainsKey(p.Id))
            .Select(p =>
            {
                var all = byPerson.GetValueOrDefault(p.Id, []);
                var mine = all.Where(a => !a.Slot.IsDayCall()).ToList();
                var t = totals.GetValueOrDefault(p.Id, PersonTotals.Unknown);
                return new RunStatDto(p.Id, p.Code, p.Name, mine.Count, mine.Count(a => !a.IsWeekendHoliday),
                    mine.Count(a => a.IsWeekendHoliday), leaveCounts.GetValueOrDefault(p.Id), t.Known ? t.WeekendHoliday : null,
                    all.Where(a => a.Slot.IsDayCall()).Select(a => (a.Slot, SecondCallPlanner.WeekOf(a.Date))).Distinct().Count());
            })
            .ToList();

        // On-call officers left out of this period: not in the stats, but an admin may pick them to cover a date.
        var others = people.Where(p => p.Status == OfficerStatus.OnCall && left.Contains(p.Id) && !byPerson.ContainsKey(p.Id))
            .Select(p => new RunOtherDto(p.Id, p.Name)).ToList();

        return new RunDetailDto(ToDto(run), Mapping.ToDays(run.Assignments, names, holidays), stats, others);
    }
}
