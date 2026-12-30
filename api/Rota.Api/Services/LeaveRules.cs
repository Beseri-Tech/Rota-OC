using Microsoft.EntityFrameworkCore;
using Rota.Api.Data;
using Rota.Api.Endpoints;
using Rota.Core.Leave;

namespace Rota.Api.Services;

/// <summary>Everything the leave limits need for one period: the policy, budgets, grants and who is off when.</summary>
public sealed class LeaveRules
{
    public required LeavePolicy Policy { get; init; }
    public required RotaPeriod Period { get; init; }
    public required List<PeriodDay> Peaks { get; init; }

    /// <summary>Leave dates in the period per on-call officer (officers without leave included).</summary>
    public required Dictionary<Guid, List<DateOnly>> LeaveByPerson { get; init; }

    /// <summary>Confirmed-leave dates in the period per on-call officer (also included in <see cref="LeaveByPerson"/>).</summary>
    public required Dictionary<Guid, HashSet<DateOnly>> ConfirmedByPerson { get; init; }

    public required Dictionary<Guid, PointGrant> Grants { get; init; }

    /// <summary>Confirmed-leave dates that are relief duty: the officer is off call but nothing is deducted.</summary>
    public Dictionary<Guid, HashSet<DateOnly>> ReliefByPerson { get; init; } = [];

    /// <summary>Weekdays each on-call officer can never be on call (bitmask, see <see cref="BlockedDays"/>).</summary>
    public Dictionary<Guid, int> BlockedWeekdays { get; init; } = [];

    /// <summary>Dates the admin blocked for each officer's whole clinic (e.g. a clinic event) in the period.</summary>
    public Dictionary<Guid, HashSet<DateOnly>> ClinicBlocked { get; init; } = [];

    private bool IsBlocked(Guid personId, DateOnly date) =>
        BlockedDays.IsBlocked(BlockedWeekdays.GetValueOrDefault(personId), date) || ClinicBlocked.GetValueOrDefault(personId)?.Contains(date) == true;

    /// <summary>
    /// Leave that makes the officer unavailable on a day they could otherwise work: leave on a weekday the admin blocked for them
    /// (e.g. confirmed leave over a blocked Sunday) changes nothing, they weren't available anyway.
    /// </summary>
    private IEnumerable<DateOnly> EffectiveOff(Guid personId) =>
        LeaveByPerson.GetValueOrDefault(personId, []).Where(d => !IsBlocked(personId, d));

    /// <summary>The number of officers off on <paramref name="date"/>, apart from <paramref name="except"/>, as counted for the daily limit.</summary>
    public List<Guid> OffOn(DateOnly date, Guid? except = null) =>
        LeaveByPerson.Keys.Where(id => id != except && EffectiveOff(id).Contains(date)).ToList();

    /// <summary>The rota just before this one (if it was published) and what each officer earned there for working busy days.</summary>
    public string? RewardFrom { get; init; }
    public Dictionary<Guid, ShiftReward> Rewards { get; init; } = [];

    public ShiftReward Reward(Guid personId) => Rewards.GetValueOrDefault(personId) ?? ShiftReward.None;

    /// <summary>The officer's own leave, which uses points and the weekday allowance: everything but confirmed leave.</summary>
    public List<DateOnly> OwnLeave(Guid personId)
    {
        var confirmed = ConfirmedByPerson.GetValueOrDefault(personId);
        return LeaveByPerson.GetValueOrDefault(personId, []).Where(d => confirmed?.Contains(d) != true).ToList();
    }

    /// <summary>Per day, how many on-call officers are off in total (confirmed leave included).</summary>
    public Dictionary<DateOnly, int> AllOff() =>
        LeaveByPerson.Keys.SelectMany(EffectiveOff).GroupBy(d => d).ToDictionary(g => g.Key, g => g.Count());

    public bool IsConfirmedOff(Guid personId, DateOnly date) =>
        ConfirmedByPerson.GetValueOrDefault(personId)?.Contains(date) == true && !IsBlocked(personId, date);

    /// <summary>Per day, how many on-call officers are away on confirmed leave (trip, CR, relief duty).</summary>
    public Dictionary<DateOnly, int> ConfirmedOff() =>
        ConfirmedByPerson.Keys.Where(LeaveByPerson.ContainsKey).SelectMany(id => ConfirmedByPerson[id].Where(d => !IsBlocked(id, d)))
            .GroupBy(d => d).ToDictionary(g => g.Key, g => g.Count());

    /// <summary>Officers available on <paramref name="date"/>: all on-call officers minus those on confirmed leave. The daily limits are shares of this.</summary>
    public int Available(DateOnly date, Dictionary<DateOnly, int>? confirmedOff = null) =>
        LeavePolicy.Available(date, OnCall, confirmedOff ?? ConfirmedOff());

    /// <summary>The daily limit on <paramref name="date"/>: 30% (weekend, public holiday, peak) or 50% of the officers available that day.</summary>
    public int DayCap(DateOnly date, Dictionary<DateOnly, int>? confirmedOff = null) => Policy.DayCap(date, Available(date, confirmedOff));

    /// <summary>The daily limit for every day of the period.</summary>
    public Dictionary<DateOnly, int> DayCaps()
    {
        var confirmed = ConfirmedOff();
        return Mapping.Days(Period.StartDate, Period.EndDate).ToDictionary(d => d, d => DayCap(d, confirmed));
    }

    public int OnCall => LeaveByPerson.Count;
    public int BaseBudget => Period.PointsBudget ?? Policy.DefaultBudget;
    public int Budget(Guid personId) => BaseBudget + (Grants.GetValueOrDefault(personId)?.Points ?? 0) + Reward(personId).Points;

    /// <summary>
    /// Per day, how many on-call officers other than <paramref name="personId"/> are off on ordinary leave. Confirmed leave is
    /// not counted here: it shrinks the officers available that day instead (see DayCap).
    /// </summary>
    public Dictionary<DateOnly, int> OthersOff(Guid personId) =>
        LeaveByPerson.Keys.Where(id => id != personId).SelectMany(id => EffectiveOff(id).Where(d => !IsConfirmedOff(id, d)))
            .GroupBy(d => d).ToDictionary(g => g.Key, g => g.Count());

    public int PeriodDays => Period.EndDate.DayNumber - Period.StartDate.DayNumber + 1;

    /// <summary>Days of confirmed leave the officer has in the period.</summary>
    public int ConfirmedDays(Guid personId) => ConfirmedByPerson.GetValueOrDefault(personId)?.Count ?? 0;

    /// <summary>
    /// Confirmed leave doesn't use points itself, but it takes away a share (33% by default) of what its days would have cost
    /// as ordinary leave: points for the weekend, public holiday and peak days in it, weekdays for the ordinary weekdays in it.
    /// Rounded up, so any confirmed leave on such days costs at least 1, but never more than the officer has.
    /// </summary>
    public int PointsDeducted(Guid personId) => Policy.ConfirmedPointsDeduction(ConfirmedDates(personId), Budget(personId));

    public int WeekdaysDeducted(Guid personId) => Policy.ConfirmedWeekdayDeduction(ConfirmedDates(personId), Policy.WeekdayAllowance);

    /// <summary>Confirmed leave that counts for the deduction: blocked weekdays and clinic event days inside a trip could never have been marked as leave.</summary>
    private IEnumerable<DateOnly> ConfirmedDates(Guid personId) =>
        (ConfirmedByPerson.GetValueOrDefault(personId) ?? [])
            .Where(d => !IsBlocked(personId, d) && ReliefByPerson.GetValueOrDefault(personId)?.Contains(d) != true);

    /// <summary>What the officer has for their own leave once confirmed leave is taken into account.</summary>
    public int OwnBudget(Guid personId) => Budget(personId) - PointsDeducted(personId);

    public int OwnWeekdayAllowance(Guid personId) => Policy.WeekdayAllowance - WeekdaysDeducted(personId);

    /// <summary>Checks a change to the officer's own leave; <paramref name="before"/> and <paramref name="after"/> exclude confirmed leave.</summary>
    public List<string> Validate(Guid personId, IReadOnlyCollection<DateOnly> before, IReadOnlyCollection<DateOnly> after)
    {
        var errors = Policy.Validate(before, after, OthersOff(personId), OwnBudget(personId), OnCall, OwnWeekdayAllowance(personId), ConfirmedOff());
        if (errors.Count > 0 && ConfirmedDays(personId) > 0)
            errors.Add(DeductionText(personId, "Your"));
        return errors;
    }

    /// <summary>
    /// Days the change adds on which nobody would be left to be on call: every other on-call officer is already off or blocked.
    /// This holds for admins too (they may go past the leave limits, never below one officer available).
    /// </summary>
    public List<DateOnly> NoCoverDays(Guid personId, IReadOnlyCollection<DateOnly> before, IReadOnlyCollection<DateOnly> after) =>
        after.Except(before).Distinct()
            .Where(d => !IsBlocked(personId, d) &&
                        !LeaveByPerson.Any(kv => kv.Key != personId && !IsBlocked(kv.Key, d) && !kv.Value.Contains(d)))
            .Order().ToList();

    /// <summary>The days the change adds that are already full.</summary>
    public List<DateOnly> FullDays(Guid personId, IReadOnlyCollection<DateOnly> before, IReadOnlyCollection<DateOnly> after) =>
        Policy.FullDays(before, after, OthersOff(personId), OnCall, ConfirmedOff());

    /// <summary>E.g. "Your confirmed leave covers 6 points of busy days and 4 weekdays; 33% of that is taken off, so points are 6 - 2 = 4 and weekdays 21 - 2 = 19."</summary>
    public string DeductionText(Guid personId, string whose)
    {
        var dates = ConfirmedDates(personId).ToList();
        int percent = (int)Math.Round(Policy.Limits.ConfirmedLeavePercent * 100);
        return $"{whose} confirmed leave ({dates.Count} day(s)) covers {Policy.Points(dates)} point(s) of weekend/public holiday/peak days " +
               $"and {Policy.Weekdays(dates)} weekday(s); {percent}% of that is taken off, so points are {Budget(personId)} - " +
               $"{PointsDeducted(personId)} = {OwnBudget(personId)} and weekdays {Policy.WeekdayAllowance} - {WeekdaysDeducted(personId)} = " +
               $"{OwnWeekdayAllowance(personId)}.";
    }

    public static async Task<LeaveRules> LoadAsync(RotaDbContext db, LeaveLimits limits, RotaPeriod period, CancellationToken ct)
    {
        var holidays = (await Mapping.HolidaysAsync(db, period.Id, ct)).Keys.ToHashSet();
        var peaks = await db.PeriodDays.Where(d => d.PeriodId == period.Id && d.Kind == PeriodDayKind.Peak)
            .OrderBy(d => d.Date).ToListAsync(ct);

        var left = await db.PeriodExclusions.Where(x => x.PeriodId == period.Id).Select(x => x.PersonId).ToListAsync(ct);
        var onCallPeople = await db.Pool(period.Duty).Where(p => p.Status == OfficerStatus.OnCall && !left.Contains(p.Id)).Select(p => new { p.Id, p.BlockedWeekdays }).ToListAsync(ct);
        var onCall = onCallPeople.Select(p => p.Id).ToList();
        var leave = await db.LeaveDays
            .Where(l => l.Date >= period.StartDate && l.Date <= period.EndDate)
            .Select(l => new { l.PersonId, l.Date, l.ApprovalId, Relief = db.LeaveApprovals.Any(a => a.Id == l.ApprovalId && a.Kind == LeaveKind.Relief) })
            .ToListAsync(ct);
        var byPerson = onCall.ToDictionary(id => id, _ => new List<DateOnly>());
        var confirmed = onCall.ToDictionary(id => id, _ => new HashSet<DateOnly>());
        var relief = onCall.ToDictionary(id => id, _ => new HashSet<DateOnly>());
        foreach (var l in leave)
        {
            if (!byPerson.TryGetValue(l.PersonId, out var dates)) continue;
            dates.Add(l.Date);
            if (l.ApprovalId is not null) confirmed[l.PersonId].Add(l.Date);
            if (l.Relief) relief[l.PersonId].Add(l.Date);
        }

        // Reward points: busy-day shifts in the rota right before this one, if it was published. They are for this rota only.
        int weekendDays = await db.WeekendDaysAsync(period.FacilityId, ct);
        var previous = await db.Periods.Where(p => p.Duty == period.Duty && p.EndDate < period.StartDate).OrderByDescending(p => p.EndDate).FirstOrDefaultAsync(ct);
        if (previous is not null && !await db.Runs.AnyAsync(r => r.PeriodId == previous.Id && r.IsPublished, ct)) previous = null;
        var rewards = new Dictionary<Guid, ShiftReward>();
        if (previous is not null)
        {
            var prevHolidays = (await Mapping.HolidaysAsync(db, previous.Id, ct)).Keys.ToHashSet();
            var prevPeaks = (await db.PeriodDays.Where(d => d.PeriodId == previous.Id && d.Kind == PeriodDayKind.Peak)
                .Select(d => d.Date).ToListAsync(ct)).ToHashSet();
            var worked = await db.Assignments
                .Where(a => a.PersonId != null && a.Slot == ShiftSlot.OnCall && db.Runs.Any(r => r.Id == a.RunId && r.PeriodId == previous.Id && r.IsPublished))
                .Select(a => new { PersonId = a.PersonId!.Value, a.Date }).ToListAsync(ct);
            foreach (var g in worked.GroupBy(a => a.PersonId))
            {
                var reward = ShiftRewardPolicy.For(limits, g.Select(a => a.Date), prevHolidays, prevPeaks, weekendDays);
                if (reward.Points > 0) rewards[g.Key] = reward;
            }
        }

        return new LeaveRules
        {
            RewardFrom = previous?.Name,
            BlockedWeekdays = onCallPeople.Where(p => p.BlockedWeekdays != 0).ToDictionary(p => p.Id, p => p.BlockedWeekdays),
            ClinicBlocked = await ClinicBlocks.ByPersonAsync(db, period.StartDate, period.EndDate, ct),
            Rewards = rewards,
            Policy = new LeavePolicy(limits, period.StartDate, period.EndDate, holidays, peaks.Select(p => p.Date).ToHashSet(), weekendDays),
            Period = period,
            Peaks = peaks,
            LeaveByPerson = byPerson,
            ConfirmedByPerson = confirmed,
            ReliefByPerson = relief,
            Grants = await db.PointGrants.Where(g => g.PeriodId == period.Id).ToDictionaryAsync(g => g.PersonId, ct),
        };
    }
}
