using Rota.Core.Generation;

namespace Rota.Core.Tests;

public class SecondCallPlannerTests
{
    private static readonly DateOnly Dec1 = new(2026, 12, 1), Dec31 = new(2026, 12, 31), Christmas = new(2026, 12, 25);

    /// <summary>December 2026 like the department's timetable: 8 OMFS and 3 Paeds second callers, Christmas a holiday.</summary>
    private static (SecondCallResult Result, List<RotaPerson> People, List<SecondCaller> Callers) Run(
        Func<int, IEnumerable<DateOnly>>? leave = null)
    {
        var people = Enumerable.Range(0, 11)
            .Select(i => new RotaPerson(Guid.NewGuid(), $"S{i}", (leave?.Invoke(i) ?? []).ToHashSet(), new HashSet<DateOnly>()))
            .ToList();
        var callers = people.Select((p, i) => new SecondCaller(p.Id, Omfs: i < 8)).ToList();
        var input = new RotaInput(people, Dec1, Dec31, new HashSet<DateOnly> { Christmas }, Seed: 7);
        return (SecondCallPlanner.Generate(input, callers), people, callers);
    }

    [Fact]
    public void Day_call_is_one_omfs_and_one_paeds_per_working_day_in_weekly_blocks()
    {
        var (result, _, callers) = Run();
        var omfs = callers.Where(c => c.Omfs).Select(c => c.Id).ToHashSet();

        foreach (var g in result.DayCalls.GroupBy(d => d.Date))
        {
            Assert.False(g.Key.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday);
            Assert.NotEqual(Christmas, g.Key);
            Assert.Equal(2, g.Count());
            Assert.Contains(omfs, id => id == g.Single(d => d.Omfs).PersonId);
            Assert.DoesNotContain(omfs, id => id == g.Single(d => !d.Omfs).PersonId);
        }
        // 22 working days in December 2026 once Christmas is out.
        Assert.Equal(22, result.DayCalls.Count / 2);

        // Each week has one officer per department.
        foreach (var week in result.DayCalls.GroupBy(d => (d.Omfs, SecondCallPlanner.WeekOf(d.Date))))
            Assert.Single(week.Select(d => d.PersonId).Distinct());
    }

    [Fact]
    public void Nobody_is_on_call_the_evening_of_their_own_day_call()
    {
        var (result, _, _) = Run();
        var dayCall = result.DayCalls.Select(d => (d.Date, d.PersonId)).ToHashSet();

        Assert.All(result.OnCall.Assignments, a => Assert.NotNull(a.PersonId));
        Assert.DoesNotContain(result.OnCall.Assignments, a => dayCall.Contains((a.Date, a.PersonId)));
        var totals = result.OnCall.Stats.Select(s => s.Total).ToList();
        Assert.True(totals.Max() - totals.Min() <= 1, $"on-call totals {totals.Min()}-{totals.Max()}");
    }

    [Fact]
    public void Day_call_is_shared_by_weeks_and_leave_moves_a_week_to_someone_free()
    {
        // Paeds officer 8 is away the first week: the week goes to another Paeds officer whole.
        var (result, people, _) = Run(i => i == 8 ? Enumerable.Range(0, 7).Select(Dec1.AddDays) : []);
        var firstWeek = result.DayCalls.Where(d => !d.Omfs && d.Date < new DateOnly(2026, 12, 5)).Select(d => d.PersonId).Distinct().ToList();
        Assert.Single(firstWeek);
        Assert.NotEqual(people[8].Id, firstWeek[0]);

        // Paeds: 3 officers share 5 weeks, so two weeks each at most.
        var paeds = WeeksPerOfficer(result, omfs: false);
        Assert.Equal(3, paeds.Count);
        Assert.True(paeds.Values.Max() <= 2, string.Join(",", paeds.Values));
    }

    [Fact]
    public void Day_call_is_balanced_in_week_blocks_not_days()
    {
        // 2 Paeds officers, 5 weeks of 4, 5, 5, 4 (Christmas) and 4 working days: 3 and 2 blocks, whatever their length.
        var people = Enumerable.Range(0, 4)
            .Select(i => new RotaPerson(Guid.NewGuid(), $"S{i}", new HashSet<DateOnly>(), new HashSet<DateOnly>())).ToList();
        var input = new RotaInput(people, Dec1, Dec31, new HashSet<DateOnly> { Christmas }, Seed: 7);
        var even = SecondCallPlanner.Generate(input, people.Select((p, i) => new SecondCaller(p.Id, Omfs: i < 2, 0)).ToList());
        Assert.Equal([2, 3], WeeksPerOfficer(even, omfs: false).Values.Order());

        // History is in weeks too: three blocks behind catches up (3 + 1), then they alternate (4 and 4 overall).
        var behind = people[2].Id;
        var result = SecondCallPlanner.Generate(input, people.Select((p, i) => new SecondCaller(p.Id, Omfs: i < 2, p.Id == behind ? 0 : 3)).ToList());
        Assert.Equal(4, WeeksPerOfficer(result, omfs: false)[behind]);
        Assert.Contains("Day call Paeds per officer: 1-4 week(s).", result.OnCall.Warnings);
    }

    [Fact]
    public void A_rota_starting_mid_week_keeps_that_weeks_officer_unless_they_are_away()
    {
        // The last rota ended on Tuesday 1 Dec: its officers carry Wednesday to Friday, and it isn't a new week for them.
        var people = Enumerable.Range(0, 11)
            .Select(i => new RotaPerson(Guid.NewGuid(), $"S{i}", i == 9 ? Enumerable.Range(0, 3).Select(new DateOnly(2026, 12, 2).AddDays).ToHashSet()
                : new HashSet<DateOnly>(), new HashSet<DateOnly>())).ToList();
        var callers = people.Select((p, i) => new SecondCaller(p.Id, Omfs: i < 8, 0)).ToList();
        var input = new RotaInput(people, new DateOnly(2026, 12, 2), Dec31, new HashSet<DateOnly> { Christmas }, Seed: 7);
        var carry = new Dictionary<bool, Guid> { [true] = people[0].Id, [false] = people[9].Id };   // Paeds S9 is on leave 2-4 Dec
        var result = SecondCallPlanner.Generate(input, callers, carry);

        var firstWeek = result.DayCalls.Where(d => d.Date <= new DateOnly(2026, 12, 4)).ToList();
        Assert.All(firstWeek.Where(d => d.Omfs), d => Assert.Equal(people[0].Id, d.PersonId));
        Assert.Single(firstWeek.Where(d => !d.Omfs).Select(d => d.PersonId).Distinct());
        Assert.DoesNotContain(firstWeek, d => d.PersonId == people[9].Id);
        Assert.Contains(result.OnCall.Warnings, w => w.Contains("S9 had the start of this week in the last rota but is on leave"));

        // The carried week was counted last time, so S0 is still first in line and gets another week this month.
        Assert.Equal(2, WeeksPerOfficer(result, omfs: true)[people[0].Id]);
    }

    private static Dictionary<Guid, int> WeeksPerOfficer(SecondCallResult result, bool omfs) => result.DayCalls
        .Where(d => d.Omfs == omfs).GroupBy(d => d.PersonId!.Value).ToDictionary(g => g.Key, g => SecondCallPlanner.Weeks(g.Select(d => d.Date)));
}
