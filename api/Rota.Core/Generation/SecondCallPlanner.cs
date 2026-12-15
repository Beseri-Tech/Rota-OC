using System.Globalization;

namespace Rota.Core.Generation;

/// <param name="Omfs">OMFS (true) or Paeds (false): day call needs one of each.</param>
/// <param name="PriorDayCallWeeks">Day-call week blocks done before this rota; null = unknown (the department's average is used).</param>
public sealed record SecondCaller(Guid Id, bool Omfs, int? PriorDayCallWeeks = null);

/// <param name="PersonId">null = nobody in the department was free.</param>
public sealed record DayCall(DateOnly Date, bool Omfs, Guid? PersonId);

public sealed record SecondCallResult(RotaResult OnCall, IReadOnlyList<DayCall> DayCalls);

/// <summary>
/// Second-caller rota: day call (8am-5pm on working days, one OMFS and one Paeds officer) and the 5pm-8am on-call.
///
///  - Day call goes in weekly blocks: the same officer covers every working day of a week, as the department plans it.
///    Each week goes to the free officer of that department with the fewest day-call weeks so far (history + this rota):
///    a week counts as one block however many working days it has, so a short week (public holiday) is still a turn.
///    If nobody is free all week, the officer free on most of its days takes the block and the rest go day by day;
///    an officer who covers part of a week has that week counted too.
///  - A rota that starts mid-week (the last one ended on a Tuesday, say) carries that week on: the officer who had its
///    first days in the previous rota keeps the rest of it, and the week isn't counted again for them.
///  - The on-call is the primary rota's generator, with each officer's day-call days counted as leave: nobody is on call
///    the evening of their own day call, and the primary rules (equal totals, weekend balance, no back-to-back) hold.
/// </summary>
public static class SecondCallPlanner
{
    /// <summary>The Monday of the date's week, as a day number: day call is planned and counted per week.</summary>
    public static int WeekOf(DateOnly d) => d.DayNumber - ((int)d.DayOfWeek + 6) % 7;

    /// <param name="carryOver">
    /// Who had day call earlier in the week the rota starts in, from the previous rota: OMFS (true) and Paeds (false).
    /// </param>
    public static SecondCallResult Generate(RotaInput input, IReadOnlyList<SecondCaller> callers,
        IReadOnlyDictionary<bool, Guid>? carryOver = null, CancellationToken ct = default)
    {
        var warnings = new List<string>();
        var byId = input.People.ToDictionary(p => p.Id);
        var holidays = input.Holidays as IReadOnlySet<DateOnly> ?? input.Holidays.ToHashSet();
        var workingDays = Enumerable.Range(0, input.End.DayNumber - input.Start.DayNumber + 1)
            .Select(i => input.Start.AddDays(i))
            .Where(d => !Weekends.Is(d, input.WeekendDays) && !holidays.Contains(d))
            .ToList();

        var dayCalls = new List<DayCall>();
        foreach (bool omfs in new[] { true, false })
        {
            var dept = callers.Where(c => c.Omfs == omfs && byId.ContainsKey(c.Id)).ToList();
            Guid? carried = carryOver?.TryGetValue(omfs, out var c) == true && dept.Any(d => d.Id == c) ? c : null;
            dayCalls.AddRange(PlanDepartment(dept, omfs, workingDays, byId, carried, WeekOf(input.Start), warnings));
        }

        // Day call is unavailability for the on-call that evening.
        var busy = dayCalls.Where(d => d.PersonId != null).GroupBy(d => d.PersonId!.Value)
            .ToDictionary(g => g.Key, g => g.Select(d => d.Date).ToHashSet());
        var people = input.People.Select(p => busy.TryGetValue(p.Id, out var days)
            ? p with { Leave = p.Leave.Concat(days).ToHashSet(), Preferred = p.Preferred.Where(d => !days.Contains(d)).ToHashSet() }
            : p).ToList();

        var onCall = new RotaGenerator().Generate(input with { People = people }, cancellationToken: ct);
        return new SecondCallResult(onCall with { Warnings = [.. warnings, .. onCall.Warnings] }, dayCalls);
    }

    private static List<DayCall> PlanDepartment(List<SecondCaller> dept, bool omfs, List<DateOnly> workingDays,
        Dictionary<Guid, RotaPerson> byId, Guid? carried, int firstWeek, List<string> warnings)
    {
        string name = omfs ? "OMFS" : "Paeds";
        var result = new List<DayCall>();
        if (workingDays.Count == 0) return result;
        if (dept.Count == 0)
        {
            warnings.Add($"No {name} second callers: day call {name} left empty.");
            return workingDays.Select(d => new DayCall(d, omfs, null)).ToList();
        }

        var known = dept.Where(c => c.PriorDayCallWeeks.HasValue).Select(c => c.PriorDayCallWeeks!.Value).ToList();
        double average = known.Count > 0 ? known.Average() : 0;
        var load = dept.ToDictionary(c => c.Id, c => c.PriorDayCallWeeks ?? average);
        bool Free(Guid id, DateOnly d) => !byId[id].Leave.Contains(d);
        Guid? lastWeek = null;

        // Weeks start on Monday.
        foreach (var week in workingDays.GroupBy(WeekOf))
        {
            var days = week.ToList();
            // The week the previous rota started stays with its officer, if they can do any of what's left.
            var carry = week.Key == firstWeek && carried is { } cid && days.Any(d => Free(cid, d)) ? dept.Single(x => x.Id == cid) : null;
            // Free all week, fewest day-call weeks, and on a tie not the officer who just had last week; else the most free.
            var block = carry ?? dept.Where(c => days.All(d => Free(c.Id, d)))
                            .OrderBy(c => load[c.Id]).ThenBy(c => c.Id == lastWeek).FirstOrDefault()
                        ?? dept.OrderByDescending(c => days.Count(d => Free(c.Id, d))).ThenBy(c => load[c.Id]).First();
            if (carry is null && week.Key == firstWeek && carried is { } away)
                warnings.Add($"Day call {name}: {byId[away].Name} had the start of this week in the last rota but is on leave " +
                             $"for the rest, so {byId[block.Id].Name} takes it.");
            lastWeek = block.Id;
            var worked = new HashSet<Guid>();

            foreach (var d in days)
            {
                var who = Free(block.Id, d) ? block
                    : dept.Where(c => Free(c.Id, d)).OrderBy(c => load[c.Id]).FirstOrDefault();
                if (who is null)
                    warnings.Add($"Day call {name} {Fmt(d)}: every {name} second caller is on leave.");
                else
                {
                    worked.Add(who.Id);
                    if (who != block) warnings.Add($"Day call {name} {Fmt(d)}: {byId[who.Id].Name} covers ({byId[block.Id].Name} is on leave).");
                }
                result.Add(new DayCall(d, omfs, who?.Id));
            }
            // A carried week was already counted in the previous rota.
            foreach (var id in worked.Where(id => id != carry?.Id)) load[id]++;
        }

        var counts = dept.ToDictionary(c => c.Id, c => Weeks(result.Where(r => r.PersonId == c.Id).Select(r => r.Date)));
        warnings.Add($"Day call {name} per officer: {counts.Values.Min()}-{counts.Values.Max()} week(s).");
        return result;
    }

    /// <summary>Week blocks in one officer's day-call dates of one department.</summary>
    public static int Weeks(IEnumerable<DateOnly> dates) => dates.Select(WeekOf).Distinct().Count();

    private static string Fmt(DateOnly d) => d.ToString("d/M/yyyy", CultureInfo.InvariantCulture);
}
