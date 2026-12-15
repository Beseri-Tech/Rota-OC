using System.Net;
using System.Net.Http.Json;
using Rota.Api.Data;

namespace Rota.Api.Tests;

public class ReviewTests(ApiFixture fixture) : IClassFixture<ApiFixture>
{
    private static async Task<T> Read<T>(HttpResponseMessage res)
    {
        if (!res.IsSuccessStatusCode)
            Assert.Fail($"{(int)res.StatusCode} {res.ReasonPhrase}: {await res.Content.ReadAsStringAsync()}");
        return (await res.Content.ReadFromJsonAsync<T>(ApiFixture.Json))!;
    }

    [Fact]
    public async Task Officers_swap_dates_while_the_rota_is_in_review_and_are_notified()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        await ApiFixture.AddPeopleAsync(admin, "Dr A\nDr B\nDr C\nDr D");
        var people = await Read<List<AdminPersonDto>>(await admin.GetAsync("/api/admin/people"));
        Guid a = people[0].Id, b = people[1].Id, c = people[2].Id, d = people[3].Id;
        var period = await Read<PeriodDto>(await admin.PostAsJsonAsync("/api/admin/periods",
            new UpsertPeriodRequest("Oct 2026", new DateOnly(2026, 10, 1), new DateOnly(2026, 10, 31), null), ApiFixture.Json));
        var officerA = await ApiFixture.OfficerClientAsync(app, admin, a);
        var officerB = await ApiFixture.OfficerClientAsync(app, admin, b);

        // Saving leave marks that period's "leave open" notice read (B, who saved nothing, keeps it unread).
        async Task<NotificationDto> Notice(HttpClient who, string kind) =>
            (await Read<NotificationsDto>(await who.GetAsync("/api/notifications"))).Items.First(n => n.Kind == kind);
        Assert.False((await Notice(officerA, "period-open")).Read);
        (await officerA.PutAsJsonAsync($"/api/people/{a}/entries?periodId={period.Id}", new EntriesDto([], []), ApiFixture.Json))
            .EnsureSuccessStatusCode();
        Assert.True((await Notice(officerA, "period-open")).Read);
        Assert.False((await Notice(officerB, "period-open")).Read);

        (await admin.PostAsync($"/api/admin/periods/{period.Id}/lock", null)).EnsureSuccessStatusCode();
        var run = await Read<RunDetailDto>(await admin.PostAsJsonAsync($"/api/admin/periods/{period.Id}/generate", new GenerateRequest(1)));
        (await admin.PostAsJsonAsync($"/api/admin/runs/{run.Run.Id}/review", new ReviewRequest(null))).EnsureSuccessStatusCode();

        // Everyone is told; officers see their draft dates; nothing counts yet.
        var bellA = (await Read<NotificationsDto>(await officerA.GetAsync("/api/notifications"))).Items;
        Assert.Contains(bellA, n => n.Kind == "review" && n.Link == $"/my-oncall?period={period.Id}");
        Assert.Contains(bellA, n => n.Kind == "locked" && n.Link == $"/my-leave?period={period.Id}");   // told when leave closed
        var rota = await Read<PublishedRotaDto>(await officerA.GetAsync($"/api/periods/{period.Id}/rota"));
        Assert.True(rota.InReview);
        Assert.All(await Read<List<ShiftDto>>(await officerA.GetAsync($"/api/people/{a}/shifts")), s => Assert.True(s.InReview));
        Assert.All(await Read<List<TallyRowDto>>(await admin.GetAsync("/api/admin/tally")), r => Assert.Equal(0, r.Total));

        DateOnly DayOf(Guid person, int nth = 0) => rota.Days.Where(x => x.PersonId == person).Select(x => x.Date).ElementAt(nth);
        Task<HttpResponseMessage> Ask(HttpClient who, DateOnly from, DateOnly to) =>
            who.PostAsJsonAsync("/api/swaps", new CreateSwapRequest(run.Run.Id, from, to, "family dinner"));

        // A asks B; B accepts; the rota updates immediately.
        DateOnly x = DayOf(a), y = DayOf(b);
        var swap = await Read<SwapDto>(await Ask(officerA, x, y));
        Assert.Equal((b, SwapStatus.Pending), (swap.ToPersonId, swap.Status));
        Assert.Equal(HttpStatusCode.Forbidden, (await officerA.PostAsync($"/api/swaps/{swap.Id}/accept", null)).StatusCode);
        var request = await Notice(officerB, "swap-request");
        Assert.Equal(($"/my-oncall?swap={swap.Id}", false), (request.Link, request.Read));
        (await officerB.PostAsync($"/api/swaps/{swap.Id}/accept", null)).EnsureSuccessStatusCode();
        Assert.True((await Notice(officerB, "swap-request")).Read);   // answered, wherever from: no longer unread

        rota = await Read<PublishedRotaDto>(await officerA.GetAsync($"/api/periods/{period.Id}/rota"));
        Assert.Equal(b, rota.Days.Single(z => z.Date == x).PersonId);
        Assert.Equal(a, rota.Days.Single(z => z.Date == y).PersonId);
        Assert.Contains((await Read<NotificationsDto>(await officerA.GetAsync("/api/notifications"))).Items, n => n.Kind == "swap-accepted");
        Assert.Equal(SwapStatus.Accepted, (await Read<List<SwapDto>>(await officerB.GetAsync("/api/swaps"))).Single(s => s.Id == swap.Id).Status);
        Assert.DoesNotContain((await Read<NotificationsDto>(await officerA.GetAsync("/api/notifications"))).Items, n => n.Kind == "swap-cancelled");

        // No swapping onto your own leave (admins can enter leave after the lock).
        DateOnly bDay = DayOf(b, 1), aDay = DayOf(a, 1);
        (await admin.PutAsJsonAsync($"/api/people/{b}/entries?periodId={period.Id}",
            new EntriesDto([new(aDay, "Course")], []), ApiFixture.Json)).EnsureSuccessStatusCode();
        var clash = await Ask(officerA, aDay, bDay);
        Assert.Equal(HttpStatusCode.BadRequest, clash.StatusCode);
        Assert.Contains("on leave", await clash.Content.ReadAsStringAsync());

        // A pending request closes when the admin changes one of its days.
        DateOnly cDay = DayOf(c), aDay2 = DayOf(a, 2);
        var stale = await Read<SwapDto>(await Ask(officerA, aDay2, cDay));
        (await admin.PutAsJsonAsync($"/api/admin/runs/{run.Run.Id}/assignments/{cDay:yyyy-MM-dd}", new OverrideRequest(d)))
            .EnsureSuccessStatusCode();
        var mine = await Read<List<SwapDto>>(await officerA.GetAsync("/api/swaps"));
        Assert.Equal(SwapStatus.Expired, mine.Single(s => s.Id == stale.Id).Status);

        // Publishing ends the review: shifts are final and count in the tally.
        var open = await Read<SwapDto>(await Ask(officerA, DayOf(a, 3), DayOf(b, 2)));
        (await admin.PostAsync($"/api/admin/runs/{run.Run.Id}/publish", null)).EnsureSuccessStatusCode();
        Assert.Equal(SwapStatus.Expired, (await Read<List<SwapDto>>(await officerA.GetAsync("/api/swaps"))).Single(s => s.Id == open.Id).Status);
        Assert.All(await Read<List<ShiftDto>>(await officerA.GetAsync($"/api/people/{a}/shifts")), s => Assert.False(s.InReview));
        Assert.Equal(31, (await Read<List<TallyRowDto>>(await admin.GetAsync("/api/admin/tally"))).Sum(r => r.Total));
        Assert.Equal(HttpStatusCode.BadRequest, (await Ask(officerB, DayOf(b), DayOf(a))).StatusCode);

        var bell = await Read<NotificationsDto>(await officerB.GetAsync("/api/notifications"));
        Assert.Contains(bell.Items, n => n.Kind == "published");
        Assert.True(bell.Unread > 0);
        (await officerB.PostAsync("/api/notifications/read-all", null)).EnsureSuccessStatusCode();
        Assert.Equal(0, (await Read<NotificationsDto>(await officerB.GetAsync("/api/notifications"))).Unread);
    }

    [Fact]
    public async Task No_swaps_after_the_swap_deadline()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        await ApiFixture.AddPeopleAsync(admin, "Dr A\nDr B");
        var people = await Read<List<AdminPersonDto>>(await admin.GetAsync("/api/admin/people"));
        var period = await Read<PeriodDto>(await admin.PostAsJsonAsync("/api/admin/periods",
            new UpsertPeriodRequest("Oct 2026", new DateOnly(2026, 10, 1), new DateOnly(2026, 10, 31), null), ApiFixture.Json));
        var officerA = await ApiFixture.OfficerClientAsync(app, admin, people[0].Id);
        (await admin.PostAsync($"/api/admin/periods/{period.Id}/lock", null)).EnsureSuccessStatusCode();
        var run = await Read<RunDetailDto>(await admin.PostAsJsonAsync($"/api/admin/periods/{period.Id}/generate", new GenerateRequest(1)));

        var yesterday = DateOnly.FromDateTime(DateTime.Today.AddDays(-2));
        (await admin.PostAsJsonAsync($"/api/admin/runs/{run.Run.Id}/review", new ReviewRequest(yesterday))).EnsureSuccessStatusCode();
        DateOnly mine = run.Days.First(x => x.PersonId == people[0].Id).Date, theirs = run.Days.First(x => x.PersonId == people[1].Id).Date;

        var late = await officerA.PostAsJsonAsync("/api/swaps", new CreateSwapRequest(run.Run.Id, mine, theirs, null));
        Assert.Equal(HttpStatusCode.BadRequest, late.StatusCode);
        Assert.Contains("Swaps closed", await late.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Admin_swaps_and_replaces_on_a_published_rota_and_only_those_officers_are_told()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        await ApiFixture.AddPeopleAsync(admin, "Dr A\nDr B\nDr C\nDr D");
        var people = await Read<List<AdminPersonDto>>(await admin.GetAsync("/api/admin/people"));
        Guid a = people[0].Id, b = people[1].Id, c = people[2].Id, d = people[3].Id;
        var period = await Read<PeriodDto>(await admin.PostAsJsonAsync("/api/admin/periods",
            new UpsertPeriodRequest("Oct 2026", new DateOnly(2026, 10, 1), new DateOnly(2026, 10, 31), null), ApiFixture.Json));
        var officers = new Dictionary<Guid, HttpClient>();
        foreach (var id in new[] { a, b, c, d }) officers[id] = await ApiFixture.OfficerClientAsync(app, admin, id);

        (await admin.PostAsync($"/api/admin/periods/{period.Id}/lock", null)).EnsureSuccessStatusCode();
        var run = await Read<RunDetailDto>(await admin.PostAsJsonAsync($"/api/admin/periods/{period.Id}/generate", new GenerateRequest(1)));
        string url = $"/api/admin/runs/{run.Run.Id}/published-change";

        // Only a published rota can be changed this way.
        var early = await admin.PostAsJsonAsync(url, new PublishedChangeRequest("swap", run.Days[0].Date, run.Days[1].Date, null), ApiFixture.Json);
        Assert.Equal(HttpStatusCode.Conflict, early.StatusCode);
        (await admin.PostAsync($"/api/admin/runs/{run.Run.Id}/publish", null)).EnsureSuccessStatusCode();

        async Task<int> Changed(Guid who) => (await Read<NotificationsDto>(await officers[who].GetAsync("/api/notifications")))
            .Items.Count(n => n.Kind == "shift-changed");
        async Task<List<RotaDayDto>> Days() => (await Read<RunDetailDto>(await admin.GetAsync($"/api/admin/runs/{run.Run.Id}"))).Days.ToList();
        async Task<int> TotalOf(Guid who) => (await Read<List<TallyRowDto>>(await admin.GetAsync("/api/admin/tally"))).Single(r => r.PersonId == who).Total;

        var days = await Days();
        DateOnly x = days.First(z => z.PersonId == a).Date, y = days.First(z => z.PersonId == b).Date;
        var response = await Read<PublishedChangeResponse>(await admin.PostAsJsonAsync(url,
            new PublishedChangeRequest("swap", x, y, null, true), ApiFixture.Json));
        Assert.True(response.Applied);

        days = await Days();
        Assert.Equal(b, days.Single(z => z.Date == x).PersonId);
        Assert.Equal(a, days.Single(z => z.Date == y).PersonId);
        Assert.Equal((1, 1, 0, 0), (await Changed(a), await Changed(b), await Changed(c), await Changed(d)));
        Assert.Equal(31, (await Read<List<TallyRowDto>>(await admin.GetAsync("/api/admin/tally"))).Sum(r => r.Total));

        // Replace: C takes A's date from the swap; A and C are told, B and D are not.
        int cBefore = await TotalOf(c), aBefore = await TotalOf(a);
        Assert.True((await Read<PublishedChangeResponse>(await admin.PostAsJsonAsync(url,
            new PublishedChangeRequest("replace", y, null, c, true), ApiFixture.Json))).Applied);
        Assert.Equal(c, (await Days()).Single(z => z.Date == y).PersonId);
        Assert.Equal((cBefore + 1, aBefore - 1), (await TotalOf(c), await TotalOf(a)));
        Assert.Equal((2, 1, 1, 0), (await Changed(a), await Changed(b), await Changed(c), await Changed(d)));

        // The change shows in the audit trail, and the rota is still published.
        Assert.True((await Read<RunDetailDto>(await admin.GetAsync($"/api/admin/runs/{run.Run.Id}"))).Run.IsPublished);
        var bad = await admin.PostAsJsonAsync(url, new PublishedChangeRequest("replace", y, null, c, true), ApiFixture.Json);
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
    }
}
