using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Rota.Api.Auth;
using Rota.Api.Data;
using Rota.Api.Services;
using Rota.Core.Leave;

namespace Rota.Api.Endpoints;

public static class AdminEndpoints
{
    public static void MapAdminEndpoints(this IEndpointRouteBuilder app)
    {
        var admin = app.MapGroup("/api/admin").RequireAuthorization(Session.AdminPolicy);
        MapPeople(admin.MapGroup("/people").WithTags("Admin people"));
        admin.MapLocationEndpoints();
        app.MapFacilityList();
        admin.MapImportEndpoints();
        MapPeriods(admin.MapGroup("/periods").WithTags("Admin periods"));
        MapHolidays(admin.MapGroup("/holidays").WithTags("Admin holidays"));
        MapPeakDays(admin.MapGroup("/peak-days").WithTags("Admin peak days"));
        admin.MapRotaEndpoints();
        admin.MapTallyEndpoints();
        admin.MapAccountEndpoints();
        admin.MapAuditEndpoints();
        admin.MapAdminFeedbackEndpoints();
        admin.MapLeaveApprovalEndpoints();
        MapSettings(admin.MapGroup("/settings").WithTags("Admin settings").RequireAuthorization(Session.MasterPolicy));
    }

    // ---------------- app-wide settings (masters) ----------------

    private static void MapSettings(RouteGroupBuilder g)
    {
        g.MapGet("/email", (RotaDbContext db, Mailer mailer) => new EmailSettingsDto(mailer.IsConfigured, mailer.IsEnabled(db)));

        g.MapPut("/email", async (EmailSettingsRequest req, RotaDbContext db, Mailer mailer, HttpContext http, CancellationToken ct) =>
        {
            bool before = mailer.IsEnabled(db);
            await mailer.SetEnabledAsync(db, req.Enabled, ct);
            Mapping.Log(db, http, "settings.email", null, null, Mailer.EnabledSetting, new { Enabled = before }, new { req.Enabled });
            await db.SaveChangesAsync(ct);
            return new EmailSettingsDto(mailer.IsConfigured, req.Enabled);
        });
    }

    // ---------------- people ----------------

    private static void MapPeople(RouteGroupBuilder g)
    {
        g.MapGet("/", async (RotaDbContext db, CancellationToken ct) => await AdminPeopleAsync(db, ct));

        // Adds the person and invites them in the same step (email is required).
        g.MapPost("/", async (UpsertPersonRequest req, RotaDbContext db, Mailer mailer, HttpContext http, CancellationToken ct) =>
        {
            var person = new Person { SortOrder = await NextSortOrderAsync(db, ct) };
            if (await ValidateAsync(db, http, req, null, ct) is { } problem) return problem;

            Apply(person, req, http.User.DutyMask() is null);
            person.Code = string.IsNullOrWhiteSpace(req.Code)
                ? (await NextCodeAsync(db, 1, ct))[0]
                : req.Code.Trim();
            db.People.Add(person);
            Mapping.Log(db, http, "person.create", person.Id, null, person.Id, after: await Audit.PersonAsync(db, person, ct));
            var invite = person.Status == OfficerStatus.Left || person.Email is null ? null : AdminAccountEndpoints.Invite(db, mailer, http, person);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/admin/people/{person.Id}", new SavePersonResult(person.Id, invite));
        });

        // Someone who has never been invited (e.g. given their first email) is invited by the save.
        g.MapPut("/{id:guid}", async (Guid id, UpsertPersonRequest req, RotaDbContext db, Mailer mailer, HttpContext http,
            CancellationToken ct) =>
        {
            var person = await db.People.FindAsync([id], ct);
            if (person is null) return Results.NotFound();
            // Blocking self-demotion/disable also guarantees at least one enabled admin remains.
            if (id == http.User.AccountId() && (!req.Enabled || req.Role != person.Role || req.Status == OfficerStatus.Left))
                return Results.Problem("You can't disable yourself, change your own role or mark yourself as left.",
                    statusCode: StatusCodes.Status409Conflict);
            if (await ValidateAsync(db, http, req, id, ct) is { } problem) return problem;

            var before = await Audit.PersonAsync(db, person, ct);
            var oldDuties = person.VisibleDuties;
            bool rightsChanged = person.Role != req.Role || person.Enabled != req.Enabled;
            Apply(person, req, http.User.DutyMask() is null);
            rightsChanged |= person.VisibleDuties != oldDuties;
            if (rightsChanged) person.SecurityStamp = Guid.NewGuid().ToString("N");   // new rights apply at their next request
            if (!string.IsNullOrWhiteSpace(req.Code)) person.Code = req.Code.Trim();
            person.UpdatedAt = DateTimeOffset.UtcNow;
            Mapping.Log(db, http, "person.update", id, null, id, before, await Audit.PersonAsync(db, person, ct));
            var invite = person.PasswordHash is null && person.Status != OfficerStatus.Left && person.Email is not null
                ? AdminAccountEndpoints.Invite(db, mailer, http, person) : null;
            await db.SaveChangesAsync(ct);
            return Results.Ok(new SavePersonResult(id, invite));
        });

        g.MapPost("/reorder", async (ReorderRequest req, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            var people = await db.People.Where(p => req.Ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id, ct);
            for (int i = 0; i < req.Ids.Count; i++)
                if (people.TryGetValue(req.Ids[i], out var p)) p.SortOrder = i;
            Mapping.Log(db, http, "person.reorder", null, new { order = req.Ids.Where(people.ContainsKey).Select(id => people[id].Name) });
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        // New temporary password: re-sends a lost invite, and is how the admin resets someone's password.
        g.MapPost("/{id:guid}/resend", (Guid id, RotaDbContext db, Mailer mailer, HttpContext http, CancellationToken ct) =>
            AdminAccountEndpoints.ResendAsync(id, db, mailer, http, ct));

        // Hospitals other than this one, for "Transfer to another hospital".
        g.MapGet("/transfer-targets", async (RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            var mine = http.User.FacilityId();
            return await db.Facilities.Where(f => f.Id != mine)
                .OrderBy(f => f.District!.State!.Name).ThenBy(f => f.Name)
                .Select(f => new TransferTargetDto(f.Id, f.Name, f.Code, f.District!.Name, f.District.State!.Name))
                .ToListAsync(ct);
        });

        // Moves an officer (also one already marked as left) to another hospital, done by their current hospital's admin or supervisor. The old record stays
        // here as Left (PINDAH) so this hospital's rotas, tally and history keep their name; a new record at the new hospital
        // takes the sign-in (email, password), phone and ETAP profile, and starts that hospital's tally at zero.
        g.MapPost("/{id:guid}/transfer", async (Guid id, TransferPersonRequest req, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            var old = await db.People.FindAsync([id], ct);
            if (old is null) return Results.NotFound();
            if (id == http.User.AccountId())
                return Results.Problem("You can't transfer yourself. Ask another admin.", statusCode: StatusCodes.Status409Conflict);
            if (!old.OnRota)
                return Results.Problem("Only officers and admins on the rota can be transferred. Ask a master to move a supervisor.",
                    statusCode: StatusCodes.Status409Conflict);
            // Someone already marked as left (e.g. PINDAH before transfers existed) can still take their sign-in along.
            if (old.Status == OfficerStatus.Left && old.Email is null)
                return Results.Problem($"{old.Name} has left and has no sign-in to move. Add them as a new person at the new hospital.",
                    statusCode: StatusCodes.Status409Conflict);
            var target = await db.Facilities.FindAsync([req.FacilityId], ct);
            if (target is null || target.Id == old.FacilityId)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["facilityId"] = ["Choose another hospital."] });
            var there = db.People.IgnoreQueryFilters().Where(p => p.FacilityId == target.Id);
            if (await there.AnyAsync(p => p.Name.ToLower() == old.Name.ToLower(), ct))
                return Results.Problem($"{target.Name} already has someone named {old.Name}. Ask its admin to remove or rename that record first.",
                    statusCode: StatusCodes.Status409Conflict);

            var moved = new Person
            {
                Name = old.Name, FacilityId = target.Id, Role = AccountRole.Officer,   // admin rights don't travel: the new hospital grants them
                Email = old.Email, PasswordHash = old.PasswordHash, Enabled = old.Enabled,
                MustChangePassword = old.MustChangePassword, TempPasswordExpiresAt = old.TempPasswordExpiresAt,
                LastLoginAt = old.LastLoginAt, Phone = old.Phone,
                Code = (await NextCodeAsync(db, 1, ct, facilityId: target.Id))[0],
                SortOrder = (await there.MaxAsync(p => (int?)p.SortOrder, ct) ?? -1) + 1,
            };
            var before = await Audit.PersonAsync(db, old, ct);
            await using var tx = await db.Database.BeginTransactionAsync(ct);

            // The old record keeps its name for history but loses the sign-in; signed-in sessions and app devices end.
            old.Status = OfficerStatus.Left;
            old.StatusReason = Clean($"PINDAH: {target.Name}");
            old.ExcludedUntil = null;
            old.Email = null; old.PasswordHash = null; old.Enabled = false;
            old.MustChangePassword = false; old.TempPasswordExpiresAt = null; old.ResetTokenHash = null; old.ResetTokenExpiresAt = null;
            old.SecurityStamp = Guid.NewGuid().ToString("N");
            old.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);   // frees the email before the new record takes it

            db.People.Add(moved);
            Mapping.Log(db, http, "person.transfer", id, new { to = target.Name }, id, before, await Audit.PersonAsync(db, old, ct));
            await db.SaveChangesAsync(ct);
            await db.Profiles.IgnoreQueryFilters().Where(x => x.PersonId == id)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.PersonId, moved.Id), ct);
            await db.Devices.Where(d => d.AccountId == id).ExecuteDeleteAsync(ct);
            await tx.CommitAsync(ct);
            return Results.Ok(new TransferPersonResult(moved.Id, target.Name));
        });

        g.MapDelete("/{id:guid}", async (Guid id, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            var person = await db.People.FindAsync([id], ct);
            if (person is null) return Results.NotFound();
            if (id == http.User.AccountId())
                return Results.Problem("You can't remove yourself.", statusCode: StatusCodes.Status409Conflict);
            if (await db.Assignments.AnyAsync(a => a.PersonId == id, ct) || await db.Cases.AnyAsync(c => c.PersonId == id, ct))
                return Results.Problem("This person has shifts in a rota or recorded cases. Mark them as Left instead so their history is kept.",
                    statusCode: StatusCodes.Status409Conflict);

            Mapping.Log(db, http, "person.delete", id, null, id, before: await Audit.PersonAsync(db, person, ct));
            db.People.Remove(person);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    internal static async Task<List<AdminPersonDto>> AdminPeopleAsync(RotaDbContext db, CancellationToken ct)
    {
        var people = await db.People.Include(p => p.Clinic).ThenInclude(c => c!.District).ThenInclude(d => d!.State)
            .OrderBy(p => p.SortOrder).ThenBy(p => p.Name).ToListAsync(ct);
        return people.Select(p => new AdminPersonDto(p.Id, p.Code, p.Name, p.Status, p.StatusReason, p.ExcludedUntil,
                p.ClinicId, p.Clinic?.Name, p.Clinic?.DistrictId, p.Clinic?.District?.Name, p.Clinic?.District?.StateId,
                p.Clinic?.District?.State?.Name, p.Phone, p.SortOrder, p.ExtraShift, p.PreferWeekendHoliday, p.WeekendWeight,
                p.Email, p.Role, p.MustChangePassword, p.Enabled && p.Email != null && p.PasswordHash != null,
                BlockedDays.FromMask(p.BlockedWeekdays), p.BlockedReason, p.Enabled, p.PasswordHash != null, p.LastLoginAt,
                p.Duty, p.Department, Mapping.DutyList(p.ManagesDuties)))
            .ToList();
    }

    /// <param name="allDuties">The admin runs every duty, so they can give someone other duties to run.</param>
    private static void Apply(Person p, UpsertPersonRequest req, bool allDuties)
    {
        p.Name = Regex.Replace(req.Name.Trim(), @"\s+", " ");
        p.Duty = req.Duty;
        p.Department = req.Duty is Duty.Second or Duty.Specialist ? req.Department : null;
        if (allDuties) p.ManagesDuties = req.Role is AccountRole.Admin or AccountRole.Supervisor ? Mapping.DutyMask(req.ManagesDuties) : 0;
        p.Email = AuthEndpoints.NormalizeEmail(req.Email) is { Length: > 0 } email ? email : null;   // none: on the rota without a sign-in
        p.Role = req.Role;
        p.Enabled = req.Enabled;
        // Rota status is for people on the rota; supervisors leave by being switched off.
        if (!p.OnRota) req = req with { Status = OfficerStatus.OnCall, StatusReason = null, ExcludedUntil = null };
        p.Status = req.Status;
        p.StatusReason = req.Status == OfficerStatus.OnCall ? null : Clean(req.StatusReason);
        p.ExcludedUntil = req.Status == OfficerStatus.Excluded ? req.ExcludedUntil : null;
        p.ClinicId = req.ClinicId;
        p.Phone = Clean(req.Phone);
        p.ExtraShift = req.ExtraShift;
        p.PreferWeekendHoliday = req.PreferWeekendHoliday;
        p.WeekendWeight = req.WeekendWeight;
        p.BlockedWeekdays = BlockedDays.ToMask(req.BlockedWeekdays);
        p.BlockedReason = p.BlockedWeekdays == 0 ? null : Clean(req.BlockedReason);
    }

    private static async Task<IResult?> ValidateAsync(RotaDbContext db, HttpContext http, UpsertPersonRequest req, Guid? id,
        CancellationToken ct)
    {
        var errors = new Dictionary<string, string[]>();
        string name = Regex.Replace(req.Name?.Trim() ?? "", @"\s+", " ");

        if (name.Length == 0) errors["name"] = ["Name is required."];
        else if (await db.People.AnyAsync(p => p.Id != id && p.Name.ToLower() == name.ToLower(), ct))
            errors["name"] = [$"{name} is already in the list."];

        if (!string.IsNullOrWhiteSpace(req.Code) &&
            await db.People.AnyAsync(p => p.Id != id && p.Code == req.Code.Trim(), ct))
            errors["code"] = [$"Code {req.Code.Trim()} is already used."];

        if (!Enum.IsDefined(req.Status)) errors["status"] = ["Unknown status."];
        else if (req.Role is AccountRole.Officer or AccountRole.Admin && req.Status != OfficerStatus.OnCall && Clean(req.StatusReason) is null)
            errors["statusReason"] = ["Give a reason (e.g. CUTI BERSALIN, PINDAH)."];
        if (Clean(req.StatusReason)?.Length > 200) errors["statusReason"] = ["Reason is too long (max 200)."];
        if (Clean(req.Phone)?.Length > 32) errors["phone"] = ["Phone number is too long."];
        if (req.ClinicId is { } clinicId && !await db.Clinics.AnyAsync(c => c.Id == clinicId, ct))
            errors["clinicId"] = ["Unknown clinic."];

        if (req.WeekendWeight is < 1 or > 5) errors["weekendWeight"] = ["Weekend weight must be 1-5."];

        // Duties: one rota each; second callers and specialists belong to OMFS or PAEDS.
        if (!Enum.IsDefined(req.Duty)) errors["duty"] = ["Unknown duty."];
        else if (req.Duty is Duty.Second or Duty.Specialist && req.Department is null)
            errors["department"] = ["Choose OMFS or PAEDS."];
        var mine = http.User.DutyMask();
        if (mine is { } m)
        {
            // An admin who runs some duties only adds and edits people on those, and can't hand out more.
            var current = id is { } pid ? await db.People.Where(p => p.Id == pid).Select(p => (Duty?)p.Duty).FirstOrDefaultAsync(ct) : null;
            if (!m.HasFlag(req.Duty) || current is { } c && !m.HasFlag(c))
                errors["duty"] = ["You can only add or change people on the rotas you run."];
            if (req.Role == AccountRole.Supervisor)
                errors["role"] = ["Only a supervisor who runs every rota, or a master, can add supervisors."];
        }

        // People without a sign-in (e.g. DSAs during the trial): only on a rota other than the first callers'.
        bool noLogin = string.IsNullOrWhiteSpace(req.Email) && req.Duty != Duty.Primary && req.Role == AccountRole.Officer;
        if (!noLogin && await AdminAccountEndpoints.EmailErrorAsync(db, AuthEndpoints.NormalizeEmail(req.Email), id, ct) is { } emailError)
            errors["email"] = [emailError];
        if (req.Role is not (AccountRole.Officer or AccountRole.Admin or AccountRole.Supervisor))
            errors["role"] = ["Role is Officer, Admin or Supervisor (masters are added on All hospitals)."];
        if (id is null && req.Role is AccountRole.Officer or AccountRole.Admin && req.Status == OfficerStatus.Left) errors["status"] = ["Someone new can't start as left."];

        return errors.Count > 0 ? Results.ValidationProblem(errors) : null;
    }

    internal static string? Clean(string? s) => string.IsNullOrWhiteSpace(s) ? null : Regex.Replace(s.Trim(), @"\s+", " ");

    internal static async Task<int> NextSortOrderAsync(RotaDbContext db, CancellationToken ct) =>
        (await db.People.MaxAsync(p => (int?)p.SortOrder, ct) ?? -1) + 1;

    /// <summary>Next free codes D001, D002, ... after the highest existing D-number (and any in <paramref name="alsoTaken"/>).</summary>
    internal static async Task<List<string>> NextCodeAsync(RotaDbContext db, int count, CancellationToken ct,
        IEnumerable<string>? alsoTaken = null, Guid? facilityId = null)
    {
        var people = facilityId is { } f ? db.People.IgnoreQueryFilters().Where(p => p.FacilityId == f) : db.People;
        var codes = (await people.Select(p => p.Code).ToListAsync(ct)).Concat(alsoTaken ?? []);
        int max = codes.Select(c => Regex.Match(c, @"^D(\d+)$")).Where(m => m.Success)
            .Select(m => int.Parse(m.Groups[1].Value)).DefaultIfEmpty(0).Max();
        return Enumerable.Range(max + 1, count).Select(n => $"D{n:000}").ToList();
    }

    // ---------------- periods ----------------

    private static void MapPeriods(RouteGroupBuilder g)
    {
        g.MapGet("/", async (RotaDbContext db, LocalClock clock, CancellationToken ct) =>
        {
            var periods = await db.Periods.OrderByDescending(p => p.StartDate).ToListAsync(ct);
            var excluded = (await db.PeriodExclusions.ToListAsync(ct)).GroupBy(x => x.PeriodId)
                .ToDictionary(x => x.Key, x => (IReadOnlyList<Guid>)x.Select(e => e.PersonId).ToList());
            return periods.Select(p => p.ToDto(clock.Today) with { ExcludedPersonIds = excluded.GetValueOrDefault(p.Id, []) });
        });

        g.MapPost("/", async (UpsertPeriodRequest req, RotaDbContext db, LocalClock clock, Notifier notify, HttpContext http,
            CancellationToken ct) =>
        {
            if (await ValidatePeriodAsync(db, http, req, null, clock, ct) is { } problem) return problem;
            // A rota assigned by hand has no leave entry: the admin fills in a blank draft.
            if (await db.IsManualAsync(req.Duty, null, ct)) return Results.Ok(await ManualPeriodAsync(db, req, clock, http, ct));

            var now = DateTimeOffset.UtcNow;
            var period = new RotaPeriod
            {
                Name = req.Name.Trim(), Duty = req.Duty, StartDate = req.StartDate, EndDate = req.EndDate, LeaveDeadline = req.LeaveDeadline,
                PointsBudget = req.PointsBudget, OpensAt = req.OpensAt?.ToUniversalTime() > now ? req.OpensAt?.ToUniversalTime() : null,
            };
            db.Periods.Add(period);
            var excluded = await SetExclusionsAsync(db, period.Id, req.ExcludedPersonIds, ct);
            await PeriodDays.CopyFromMasterAsync(db, period, period.StartDate, period.EndDate, ct);
            string deadline = req.LeaveDeadline is { } d ? $" Enter dates by {SwapEndpoints.Day(d)}." : "";
            string range = $"{SwapEndpoints.Day(req.StartDate)} – {SwapEndpoints.Day(req.EndDate)}";
            if (period.OpensAt is { } opensAt)
            {
                // Scheduled: officers are told when it opens (in-app and email); PeriodOpener sends the reminders and the opening notice.
                MarkRemindersSent(period, now);
                await notify.ToOnCallOfficersAsync(period.Duty, Notifier.PeriodOpen, $"{period.Name} leave scheduled",
                    $"Opens {clock.Format(opensAt)} for {range}.{deadline}", $"/my-leave?period={period.Id}", email: true, ct, except: excluded,
                    emailBody: $"Leave entry for the {period.Name} rota ({range}) opens on {clock.Format(opensAt)}. You'll be told when it opens.{deadline}");
            }
            else
                await notify.ToOnCallOfficersAsync(period.Duty, Notifier.PeriodOpen, $"Apply leave: {period.Name}",
                    $"Open now for {range}.{deadline}", $"/my-leave?period={period.Id}", email: true, ct, except: excluded,
                    emailBody: $"Leave entry for the {period.Name} rota ({range}) is now open.{deadline}");
            Mapping.Log(db, http, "period.create", null, null, period.Id, after: Audit.Period(period));
            await db.SaveChangesAsync(ct);
            return Results.Ok(period.ToDto(clock.Today) with { ExcludedPersonIds = excluded });
        });

        g.MapPut("/{id:guid}", async (Guid id, UpsertPeriodRequest req, RotaDbContext db, LocalClock clock, Notifier notify, HttpContext http,
            CancellationToken ct) =>
        {
            var period = await db.Periods.FindAsync([id], ct);
            if (period is null) return Results.NotFound();
            req = req with { Duty = period.Duty };   // a period's duty is fixed once it is made
            // Assigned by hand: the form has no leave settings, so keep what the period had.
            if (await db.IsManualAsync(period.Duty, period.FacilityId, ct))
                req = req with { LeaveDeadline = period.LeaveDeadline, PointsBudget = period.PointsBudget, OpensAt = period.OpensAt };
            if (await ValidatePeriodAsync(db, http, req, id, clock, ct) is { } problem) return problem;

            bool datesChanged = period.StartDate != req.StartDate || period.EndDate != req.EndDate;
            if (datesChanged && await db.Runs.AnyAsync(r => r.PeriodId == id, ct))
                return Results.Problem("Delete this period's rota drafts before changing its dates.", statusCode: StatusCodes.Status409Conflict);

            var (oldStart, oldEnd) = (period.StartDate, period.EndDate);
            var before = Audit.Period(period);
            period.Name = req.Name.Trim();
            period.StartDate = req.StartDate;
            period.EndDate = req.EndDate;
            period.LeaveDeadline = req.LeaveDeadline;
            period.PointsBudget = req.PointsBudget;
            await RescheduleAsync(db, notify, clock, period, req.OpensAt, ct);
            if (datesChanged) await PeriodDays.MoveAsync(db, period, oldStart, oldEnd, ct);
            if (req.ExcludedPersonIds is not null) await SetExclusionsAsync(db, id, req.ExcludedPersonIds, ct);
            Mapping.Log(db, http, "period.update", null, null, id, before, Audit.Period(period));
            await db.SaveChangesAsync(ct);
            var kept = await db.PeriodExclusions.Where(x => x.PeriodId == id).Select(x => x.PersonId).ToListAsync(ct);
            return Results.Ok(period.ToDto(clock.Today) with { ExcludedPersonIds = kept });
        });

        g.MapDelete("/{id:guid}", async (Guid id, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            var period = await db.Periods.FindAsync([id], ct);
            if (period is null) return Results.NotFound();
            if (await db.Runs.AnyAsync(r => r.PeriodId == id && r.IsPublished, ct))
                return Results.Problem("Unpublish the rota before deleting this period.", statusCode: StatusCodes.Status409Conflict);

            await using var tx = await db.Database.BeginTransactionAsync(ct);
            db.Periods.Remove(period);
            // Leave and preferred days belong to a person and a date, not to a period, so they would outlive the deleted
            // rota and later be picked up as "already marked" leave when confirmed leave is added. Drop what the officers
            // entered for this period (confirmed leave stays), except days another period still covers.
            DateOnly start = period.StartDate, end = period.EndDate;
            // Only this duty's people: other rotas' periods hold their own leave.
            var otherPeriods = await db.Periods.Where(p => p.Id != id && p.Duty == period.Duty && p.StartDate <= end && p.EndDate >= start)
                .Select(p => new { p.StartDate, p.EndDate }).ToListAsync(ct);
            bool Covered(DateOnly d) => otherPeriods.Any(p => p.StartDate <= d && p.EndDate >= d);
            var pool = db.People.IgnoreQueryFilters().Where(p => p.FacilityId == period.FacilityId && p.Duty == period.Duty).Select(p => p.Id);
            var staleLeave = (await db.LeaveDays.Where(l => l.ApprovalId == null && l.Date >= start && l.Date <= end && pool.Contains(l.PersonId)).ToListAsync(ct))
                .Where(l => !Covered(l.Date)).ToList();
            var stalePreferred = (await db.PreferredDates.Where(p => p.Date >= start && p.Date <= end && pool.Contains(p.PersonId)).ToListAsync(ct))
                .Where(p => !Covered(p.Date)).ToList();
            db.LeaveDays.RemoveRange(staleLeave);
            db.PreferredDates.RemoveRange(stalePreferred);
            Mapping.Log(db, http, "period.delete", null, new { clearedLeaveDays = staleLeave.Count, clearedPreferred = stalePreferred.Count },
                id, before: Audit.Period(period));
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return Results.NoContent();
        });

        g.MapGet("/{id:guid}/points", async (Guid id, RotaDbContext db, LeaveLimits limits, CancellationToken ct) =>
        {
            var period = await db.Periods.FindAsync([id], ct);
            if (period is null) return Results.NotFound();

            var rules = await LeaveRules.LoadAsync(db, limits, period, ct);
            var people = await db.Pool(period.Duty).Where(p => p.Status == OfficerStatus.OnCall)
                .OrderBy(p => p.SortOrder).ThenBy(p => p.Name).ToListAsync(ct);
            return Results.Ok(people.Select(p =>
            {
                var leave = rules.OwnLeave(p.Id);
                var grant = rules.Grants.GetValueOrDefault(p.Id);
                return new PointsRowDto(p.Id, p.Code, p.Name, rules.Policy.Points(leave), rules.BaseBudget, grant?.Points ?? 0,
                    grant?.Reason, rules.Policy.Weekdays(leave), rules.Policy.WeekdayAllowance,
                    rules.ConfirmedDays(p.Id), rules.PointsDeducted(p.Id), rules.WeekdaysDeducted(p.Id),
                    rules.Reward(p.Id).Points, rules.RewardFrom, rules.Reward(p.Id).Points > 0 ? rules.Reward(p.Id).Describe() : null);
            }).ToList());
        });

        // Extra leave points for one officer in one period; 0 removes the grant.
        g.MapPut("/{id:guid}/points/{personId:guid}", async (Guid id, Guid personId, PointGrantRequest req, RotaDbContext db,
            Notifier notify, HttpContext http, CancellationToken ct) =>
        {
            var period = await db.Periods.FindAsync([id], ct);
            if (period is null || !await db.People.AnyAsync(p => p.Id == personId, ct)) return Results.NotFound();
            string? reason = Clean(req.Reason);
            if (req.Points is < 0 or > 100 || reason?.Length > 200)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["points"] = ["Extra points must be 0-100 (reason max 200)."] });

            var grant = await db.PointGrants.FindAsync([id, personId], ct);
            var before = grant is null ? null : new { grant.Points, grant.Reason };
            if (req.Points == 0) { if (grant is not null) db.PointGrants.Remove(grant); }
            else if (grant is null) db.PointGrants.Add(new PointGrant { PeriodId = id, PersonId = personId, Points = req.Points, Reason = reason });
            else { grant.Points = req.Points; grant.Reason = reason; }

            if (req.Points > (grant?.Points ?? 0))
                await notify.ToPeopleAsync([personId], Notifier.Points, $"+{req.Points} leave point(s) credited",
                    reason ?? "Credited by the admin for this period.", "/my-leave", email: false, ct);
            Mapping.Log(db, http, "points.grant", personId, new { period = period.Name }, id, before,
                req.Points == 0 ? null : new { req.Points, Reason = reason });
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        // This period's own public holidays and peak days (started from the master lists).
        g.MapGet("/{id:guid}/days", async (Guid id, RotaDbContext db, CancellationToken ct) =>
            await db.Periods.AnyAsync(p => p.Id == id, ct)
                ? Results.Ok(await db.PeriodDays.Where(d => d.PeriodId == id).OrderBy(d => d.Date).ThenBy(d => d.Kind)
                    .Select(d => new PeriodDayDto(d.Date, d.Kind, d.Name)).ToListAsync(ct))
                : Results.NotFound());

        g.MapPut("/{id:guid}/days", async (Guid id, PeriodDayDto req, RotaDbContext db, Notifier notify, HttpContext http, CancellationToken ct) =>
        {
            var period = await db.Periods.FindAsync([id], ct);
            if (period is null) return Results.NotFound();
            if (req.Date < period.StartDate || req.Date > period.EndDate)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["date"] = ["The day must be inside this period."] });
            string name = Clean(req.Name) ?? (req.Kind == PeriodDayKind.Holiday ? "Public holiday" : "Peak day");
            if (name.Length > 100)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["name"] = ["Name max 100 characters."] });

            var day = await db.PeriodDays.FindAsync([id, req.Kind, req.Date], ct);
            var before = day is null ? null : new { day.Kind, day.Date, day.Name };
            if (day is null) db.PeriodDays.Add(new PeriodDay { PeriodId = id, Date = req.Date, Kind = req.Kind, Name = name });
            else day.Name = name;
            Mapping.Log(db, http, "period-day.upsert", null, new { period = period.Name }, id, before, new { req.Kind, req.Date, Name = name });
            await db.SaveChangesAsync(ct);
            if (req.Kind == PeriodDayKind.Holiday) await PeriodDays.SyncShiftFlagsAsync(db, period, ct);

            // A holiday added to a published rota changes what the shift counts as: tell whoever is on call that day.
            if (req.Kind == PeriodDayKind.Holiday && before is null)
            {
                var onCall = await db.Assignments
                    .Where(a => a.PersonId != null && a.Date == req.Date &&
                                db.Runs.Any(r => r.Id == a.RunId && r.PeriodId == id && r.IsPublished))
                    .Select(a => a.PersonId!.Value).Distinct().ToListAsync(ct);
                if (onCall.Count > 0)
                {
                    string dayText = SwapEndpoints.Day(req.Date);
                    await notify.ToPeopleAsync(onCall, Notifier.ShiftChanged, $"{dayText} is now a public holiday",
                        $"{name}: your on-call shift on {dayText} ({period.Name} rota) now counts as a holiday shift.",
                        $"/my-oncall?period={id}", email: true, ct,
                        emailBody: $"{dayText} was added as a public holiday ({name}) in the {period.Name} rota. You are on call that day, so it now counts as a holiday shift.");
                    await db.SaveChangesAsync(ct);
                }
            }
            return Results.NoContent();
        });

        g.MapDelete("/{id:guid}/days/{kind}/{date}", async (Guid id, PeriodDayKind kind, DateOnly date, RotaDbContext db,
            HttpContext http, CancellationToken ct) =>
        {
            var day = await db.PeriodDays.FindAsync([id, kind, date], ct);
            if (day is null) return Results.NotFound();
            db.PeriodDays.Remove(day);
            string? period = await db.Periods.Where(p => p.Id == id).Select(p => p.Name).FirstOrDefaultAsync(ct);
            Mapping.Log(db, http, "period-day.delete", null, new { period }, id, before: new { day.Kind, day.Date, day.Name });
            await db.SaveChangesAsync(ct);
            if (kind == PeriodDayKind.Holiday && await db.Periods.FindAsync([id], ct) is { } p) await PeriodDays.SyncShiftFlagsAsync(db, p, ct);
            return Results.NoContent();
        });

        // Adds master-list days in the period's dates that it doesn't have (e.g. after adding to the master list).
        g.MapPost("/{id:guid}/days/copy-master", async (Guid id, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            var period = await db.Periods.FindAsync([id], ct);
            if (period is null) return Results.NotFound();
            int added = await PeriodDays.CopyFromMasterAsync(db, period, period.StartDate, period.EndDate, ct);
            Mapping.Log(db, http, "period-day.copy-master", null, new { period = period.Name, added }, id);
            await db.SaveChangesAsync(ct);
            if (added > 0) await PeriodDays.SyncShiftFlagsAsync(db, period, ct);
            return Results.Ok(new { added });
        });

        // Assign a rota by hand (no leave entry, no generator) or go back to the normal flow. Periods keep their rotas either way.
        g.MapPut("/manual", async (ManualDutyRequest req, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            if (req.Duty is not (Duty.Second or Duty.Dsa))
                return Results.Problem("Only the second caller and DSA rotas can be switched.", statusCode: StatusCodes.Status400BadRequest);
            if (http.User.DutyMask() is { } mine && !mine.HasFlag(req.Duty))
                return Results.Problem("You don't run this rota.", statusCode: StatusCodes.Status403Forbidden);
            if (await db.Facilities.FirstOrDefaultAsync(f => f.Id == db.FacilityId, ct) is not { } facility) return Results.NotFound();
            // People may be entering leave in an open (or scheduled) period: it has to be closed first.
            if (req.Manual && await db.Periods.Where(p => p.Duty == req.Duty && p.Status == PeriodStatus.Open).Select(p => p.Name).FirstOrDefaultAsync(ct) is { } open)
                return Results.Problem($"{open} is open for leave. Lock it first.", statusCode: StatusCodes.Status409Conflict);

            var before = Mapping.DutyList(facility.ManualDuties);
            facility.ManualDuties = req.Manual ? facility.ManualDuties | req.Duty : facility.ManualDuties & ~req.Duty;
            Mapping.Log(db, http, "rota.manual", null, new { rota = DutyText.Name(req.Duty), req.Manual }, facility.Id,
                new { ManualDuties = before }, new { ManualDuties = Mapping.DutyList(facility.ManualDuties) });
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/{id:guid}/lock", (Guid id, RotaDbContext db, Notifier notify, LocalClock clock, HttpContext http, CancellationToken ct) =>
            SetStatusAsync(id, PeriodStatus.Open, PeriodStatus.Locked, db, clock, http, ct, notify));

        g.MapPost("/{id:guid}/unlock", (Guid id, RotaDbContext db, LocalClock clock, HttpContext http, CancellationToken ct) =>
            SetStatusAsync(id, PeriodStatus.Locked, PeriodStatus.Open, db, clock, http, ct));
    }

    /// <param name="notify">Given when locking: officers in the period are told leave entry has closed.</param>
    private static async Task<IResult> SetStatusAsync(Guid id, PeriodStatus from, PeriodStatus to, RotaDbContext db,
        LocalClock clock, HttpContext http, CancellationToken ct, Notifier? notify = null)
    {
        var period = await db.Periods.FindAsync([id], ct);
        if (period is null) return Results.NotFound();
        if (to == PeriodStatus.Open && await db.IsManualAsync(period.Duty, period.FacilityId, ct))
            return Results.Problem("This rota is assigned by hand, so there is no leave entry: assign people on the rota.", statusCode: StatusCodes.Status409Conflict);

        // Same lock as an officer's leave save, so a save in flight finishes before the period locks.
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({id.ToString()}, 0))", ct);
        await db.Entry(period).ReloadAsync(ct);
        if (period.Status != from)
            return Results.Problem($"The period is {period.Status}, not {from}.", statusCode: StatusCodes.Status409Conflict);

        var before = Audit.Period(period);
        period.Status = to;
        if (notify is not null)
        {
            var excluded = await db.PeriodExclusions.Where(x => x.PeriodId == id).Select(x => x.PersonId).ToListAsync(ct);
            await notify.ToOnCallOfficersAsync(period.Duty, Notifier.Locked, $"{period.Name} leave closed",
                "Entries are locked. The rota is being prepared.", $"/my-leave?period={id}", email: false, ct, except: excluded);
        }
        Mapping.Log(db, http, $"period.{to.ToString().ToLowerInvariant()}", null, null, id, before, Audit.Period(period));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.Ok(period.ToDto(clock.Today));
    }

    /// <summary>A period of a rota assigned by hand: closed to leave from the start (nobody is told), with a blank draft ready to fill.</summary>
    private static async Task<PeriodDto> ManualPeriodAsync(RotaDbContext db, UpsertPeriodRequest req, LocalClock clock, HttpContext http,
        CancellationToken ct)
    {
        var period = new RotaPeriod { Name = req.Name.Trim(), Duty = req.Duty, StartDate = req.StartDate, EndDate = req.EndDate,
            Status = PeriodStatus.Locked };
        db.Periods.Add(period);
        await PeriodDays.CopyFromMasterAsync(db, period, period.StartDate, period.EndDate, ct);
        Mapping.Log(db, http, "period.create", null, null, period.Id, after: Audit.Period(period));
        await db.SaveChangesAsync(ct);
        await AdminRotaEndpoints.BlankRunAsync(db, period, http, ct);
        return period.ToDto(clock.Today);
    }

    /// <summary>Replaces the period's left-out officers. Unknown ids are dropped. Returns the saved list.</summary>
    private static async Task<IReadOnlyList<Guid>> SetExclusionsAsync(RotaDbContext db, Guid periodId, IReadOnlyList<Guid>? ids, CancellationToken ct)
    {
        var wanted = (ids ?? []).Distinct().ToList();
        var valid = await db.People.Where(p => wanted.Contains(p.Id)).Select(p => p.Id).ToListAsync(ct);
        var current = await db.PeriodExclusions.Where(x => x.PeriodId == periodId).ToListAsync(ct);
        db.PeriodExclusions.RemoveRange(current.Where(x => !valid.Contains(x.PersonId)));
        db.PeriodExclusions.AddRange(valid.Where(v => current.All(x => x.PersonId != v))
            .Select(v => new PeriodExclusion { PeriodId = periodId, PersonId = v }));
        return valid;
    }

    /// <summary>A period scheduled less than a day (an hour) ahead skips the reminder that would already be late.</summary>
    internal static void MarkRemindersSent(RotaPeriod period, DateTimeOffset now)
    {
        var left = (period.OpensAt ?? now) - now;
        period.OpenNoticeSentAt = null;
        period.DayReminderSentAt = left <= TimeSpan.FromHours(24) ? now : null;
        period.HourReminderSentAt = left <= TimeSpan.FromHours(1) ? now : null;
    }

    /// <summary>
    /// Changes when a still-scheduled period opens: a later or earlier time tells officers the new time; "open now" opens it
    /// and says so. Once a period is open its opening time is history and is left alone.
    /// </summary>
    private static async Task RescheduleAsync(RotaDbContext db, Notifier notify, LocalClock clock, RotaPeriod period,
        DateTimeOffset? requested, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        if (period.OpensAt is not { } current || current <= now) return;
        DateTimeOffset? next = requested?.ToUniversalTime() > now ? requested?.ToUniversalTime() : null;
        if (next == current) return;

        var excluded = await db.PeriodExclusions.Where(x => x.PeriodId == period.Id).Select(x => x.PersonId).ToListAsync(ct);
        string range = $"{SwapEndpoints.Day(period.StartDate)} – {SwapEndpoints.Day(period.EndDate)}";
        if (next is { } at)
        {
            period.OpensAt = at;
            MarkRemindersSent(period, now);
            await notify.ToOnCallOfficersAsync(period.Duty, Notifier.PeriodOpen, $"{period.Name} leave rescheduled",
                $"Now opens {clock.Format(at)} ({range}).", $"/my-leave?period={period.Id}", email: true, ct,
                except: excluded, facilityId: period.FacilityId);
        }
        else
        {
            period.OpensAt = null;
            string deadline = period.LeaveDeadline is { } d ? $" Enter dates by {SwapEndpoints.Day(d)}." : "";
            await notify.ToOnCallOfficersAsync(period.Duty, Notifier.PeriodOpen, $"Apply leave: {period.Name}",
                $"Open now for {range}.{deadline}", $"/my-leave?period={period.Id}", email: true, ct, except: excluded, facilityId: period.FacilityId,
                emailBody: $"Leave entry for the {period.Name} rota ({range}) is now open.{deadline}");
        }
    }

    private static async Task<IResult?> ValidatePeriodAsync(RotaDbContext db, HttpContext http, UpsertPeriodRequest req, Guid? id, LocalClock clock,
        CancellationToken ct)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(req.Name)) errors["name"] = ["Name is required."];
        if (req.EndDate < req.StartDate) errors["endDate"] = ["End date is before the start date."];
        else if (req.EndDate.DayNumber - req.StartDate.DayNumber > 366) errors["endDate"] = ["A period can be at most a year."];
        if (req.LeaveDeadline > req.EndDate) errors["leaveDeadline"] = ["The deadline should be before the period ends."];
        if (req.OpensAt is { } opens)
        {
            var opensDay = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(opens, clock.Zone).DateTime);
            if (opensDay > (req.LeaveDeadline ?? req.EndDate)) errors["opensAt"] = ["It should open before the leave deadline."];
        }
        if (req.PointsBudget is < 0 or > 100) errors["pointsBudget"] = ["Leave points must be 0-100."];
        if (!Enum.IsDefined(req.Duty)) errors["duty"] = ["Unknown duty."];
        else if (http.User.DutyMask() is { } mine && !mine.HasFlag(req.Duty)) errors["duty"] = ["You don't run this rota."];

        // Each duty has its own periods: only the same duty's periods can't overlap.
        var overlap = await db.Periods
            .Where(p => p.Id != id && p.Duty == req.Duty && p.StartDate <= req.EndDate && req.StartDate <= p.EndDate)
            .Select(p => p.Name).FirstOrDefaultAsync(ct);
        if (overlap is not null) errors["startDate"] = [$"Overlaps with {overlap}."];

        return errors.Count > 0 ? Results.ValidationProblem(errors) : null;
    }

    // ---------------- peak days ----------------

    private static void MapPeakDays(RouteGroupBuilder g)
    {
        g.MapGet("/", async (RotaDbContext db, CancellationToken ct) =>
            await db.PeakDays.OrderBy(p => p.Date).Select(p => new HolidayDto(p.Date, p.Name)).ToListAsync(ct));

        g.MapPut("/", async (UpsertHolidayRequest req, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            string name = Clean(req.Name) ?? "Peak day";
            var p = await db.PeakDays.FirstOrDefaultAsync(x => x.Date == req.Date, ct);
            var before = p is null ? null : new { p.Date, p.Name };
            if (p is null) db.PeakDays.Add(new PeakDay { Date = req.Date, Name = name });
            else p.Name = name;
            Mapping.Log(db, http, "peak-day.upsert", null, null, req.Date, before, new { req.Date, Name = name });
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapDelete("/{date}", async (DateOnly date, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            var p = await db.PeakDays.FirstOrDefaultAsync(x => x.Date == date, ct);
            if (p is null) return Results.NotFound();
            db.PeakDays.Remove(p);
            Mapping.Log(db, http, "peak-day.delete", null, null, date, before: new { p.Date, p.Name });
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    // ---------------- holidays ----------------

    private static void MapHolidays(RouteGroupBuilder g)
    {
        g.MapGet("/", async (RotaDbContext db, CancellationToken ct) =>
            await db.Holidays.OrderBy(h => h.Date).Select(h => new HolidayDto(h.Date, h.Name)).ToListAsync(ct));

        g.MapPut("/", async (UpsertHolidayRequest req, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            var h = await db.Holidays.FirstOrDefaultAsync(x => x.Date == req.Date, ct);
            var before = h is null ? null : new { h.Date, h.Name };
            if (h is null) db.Holidays.Add(new PublicHoliday { Date = req.Date, Name = req.Name.Trim() });
            else h.Name = req.Name.Trim();
            Mapping.Log(db, http, "holiday.upsert", null, null, req.Date, before, new { req.Date, Name = req.Name.Trim() });
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/bulk", async (BulkHolidayRequest req, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            if (!LeaveText.TryParseDateList(req.Text, req.Reference, out var dates, out var error))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["text"] = [error!] });

            var existing = (await db.Holidays.Where(h => dates.Contains(h.Date)).Select(h => h.Date).ToListAsync(ct)).ToHashSet();
            foreach (var d in dates.Where(d => !existing.Contains(d)))
                db.Holidays.Add(new PublicHoliday { Date = d, Name = string.IsNullOrWhiteSpace(req.Name) ? "Public holiday" : req.Name.Trim() });

            Mapping.Log(db, http, "holiday.bulk", null, new
            {
                req.Text, req.Name, added = LeaveText.Compact(dates.Where(d => !existing.Contains(d))),
            });
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { added = dates.Count - existing.Count });
        });

        g.MapDelete("/{date}", async (DateOnly date, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            var h = await db.Holidays.FirstOrDefaultAsync(x => x.Date == date, ct);
            if (h is null) return Results.NotFound();
            db.Holidays.Remove(h);
            Mapping.Log(db, http, "holiday.delete", null, null, date, before: new { h.Date, h.Name });
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }
}
