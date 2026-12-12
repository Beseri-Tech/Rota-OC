using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Rota.Api.Data;

namespace Rota.Api.Tests;

/// <summary>ETags on polled reads, X-Server-Time, and revision checks on saving leave from several devices.</summary>
public class SafeSaveTests(ApiFixture fixture) : IClassFixture<ApiFixture>
{
    private static readonly DateOnly Oct17 = new(2026, 10, 17);

    private static async Task<(List<AdminPersonDto> People, PeriodDto Period)> SeedAsync(HttpClient admin, int people)
    {
        await ApiFixture.AddPeopleAsync(admin, string.Join("\n", Enumerable.Range(1, people).Select(i => $"Dr Test {i}")));
        var res = await admin.PostAsJsonAsync("/api/admin/periods",
            new UpsertPeriodRequest("Oct 2026", new DateOnly(2026, 10, 1), new DateOnly(2026, 10, 31), null), ApiFixture.Json);
        res.EnsureSuccessStatusCode();
        var period = (await res.Content.ReadFromJsonAsync<PeriodDto>(ApiFixture.Json))!;
        return (await admin.GetFromJsonAsync<List<AdminPersonDto>>("/api/admin/people", ApiFixture.Json) ?? [], period);
    }

    private static EntriesDto Body(string? revision, params int[] days) =>
        new([.. days.Select(d => new LeaveEntryDto(new DateOnly(2026, 10, d), null))], [], Revision: revision);

    private static async Task<EntriesDto> GetAsync(HttpClient c, string url) =>
        (await c.GetFromJsonAsync<EntriesDto>(url, ApiFixture.Json))!;

    [Fact]
    public async Task Polled_reads_have_etags_and_every_response_has_the_server_time()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        var (people, period) = await SeedAsync(admin, 4);
        var user = await ApiFixture.OfficerClientAsync(app, admin, people[0].Id);
        var url = $"/api/people/{people[0].Id}/entries?periodId={period.Id}";

        var first = await user.GetAsync(url);
        var etag = first.Headers.ETag!.Tag;
        Assert.Contains("private", first.Headers.CacheControl!.ToString());
        Assert.True(first.Headers.Contains("X-Server-Time"));
        Assert.True((await user.GetAsync("/api/health")).Headers.Contains("X-Server-Time"));

        HttpRequestMessage Conditional() { var r = new HttpRequestMessage(HttpMethod.Get, url); r.Headers.TryAddWithoutValidation("If-None-Match", etag); return r; }
        var again = await user.SendAsync(Conditional());
        Assert.Equal(HttpStatusCode.NotModified, again.StatusCode);
        Assert.Empty(await again.Content.ReadAsStringAsync());

        (await user.PutAsJsonAsync(url, Body(null, 3), ApiFixture.Json)).EnsureSuccessStatusCode();
        var changed = await user.SendAsync(Conditional());
        Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
        Assert.NotEqual(etag, changed.Headers.ETag!.Tag);

        foreach (var path in new[] { "/api/periods", "/api/holidays", "/api/notifications", "/api/swaps", "/api/leave-requests/mine" })
            Assert.NotNull((await user.GetAsync(path)).Headers.ETag);
        Assert.NotNull((await user.GetAsync($"/api/periods/{period.Id}/leave-rules?personId={people[0].Id}")).Headers.ETag);
        Assert.Equal(HttpStatusCode.NotFound, (await user.GetAsync($"/api/periods/{Guid.NewGuid()}/rota")).StatusCode);
    }

    [Fact]
    public async Task A_stale_save_is_refused_with_the_latest_entries_and_a_retry_is_accepted()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        var (people, period) = await SeedAsync(admin, 6);
        var a = await ApiFixture.OfficerClientAsync(app, admin, people[0].Id);
        var b = a;   // one login stands in for the second device: the check is on the server
        var url = $"/api/people/{people[0].Id}/entries?periodId={period.Id}";

        var old = (await GetAsync(a, url)).Revision;
        Assert.NotNull(old);
        Assert.Equal(old, (await GetAsync(b, url)).Revision);

        var saved = await a.PutAsJsonAsync(url, Body(old, 5, 6), ApiFixture.Json);
        saved.EnsureSuccessStatusCode();
        var current = (await saved.Content.ReadFromJsonAsync<EntriesDto>(ApiFixture.Json))!;
        Assert.NotEqual(old, current.Revision);

        // B still holds the old revision and different days: refused, nothing changes.
        var stale = await b.PutAsJsonAsync(url, Body(old, 12), ApiFixture.Json);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        var problem = await stale.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("stale", problem.GetProperty("code").GetString());
        var returned = problem.GetProperty("entries").Deserialize<EntriesDto>(ApiFixture.Json)!;
        Assert.Equal([5, 6], returned.Leave.Select(l => l.Date.Day));
        Assert.Equal(current.Revision, returned.Revision);
        Assert.Equal([5, 6], (await GetAsync(a, url)).Leave.Select(l => l.Date.Day));

        // A retry whose response was lost: old revision, same days as stored.
        var retry = await b.PutAsJsonAsync(url, Body(old, 5, 6), ApiFixture.Json);
        Assert.Equal(HttpStatusCode.OK, retry.StatusCode);

        // With the new revision a save goes through; a null revision still works (older clients).
        (await b.PutAsJsonAsync(url, Body(current.Revision, 12), ApiFixture.Json)).EnsureSuccessStatusCode();
        (await b.PutAsJsonAsync(url, Body(null, 13), ApiFixture.Json)).EnsureSuccessStatusCode();
        Assert.Equal([13], (await GetAsync(a, url)).Leave.Select(l => l.Date.Day));
    }

    [Fact]
    public async Task A_day_filled_by_someone_else_is_refused_as_day_full_with_the_dates()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        var (people, period) = await SeedAsync(admin, 10);   // busy-day cap 3
        var officers = new List<HttpClient>();
        foreach (var p in people) officers.Add(await ApiFixture.OfficerClientAsync(app, admin, p.Id));
        string Url(int i) => $"/api/people/{people[i].Id}/entries?periodId={period.Id}";

        var rev = (await GetAsync(officers[4], Url(4))).Revision;   // opened before the day filled up
        foreach (var who in new[] { 1, 2, 3 }) (await officers[who].PutAsJsonAsync(Url(who), Body(null, 17), ApiFixture.Json)).EnsureSuccessStatusCode();

        var res = await officers[4].PutAsJsonAsync(Url(4), Body(rev, 17), ApiFixture.Json);
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        var problem = await res.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("day-full", problem.GetProperty("code").GetString());
        Assert.Equal([Oct17], problem.GetProperty("dates").Deserialize<List<DateOnly>>(ApiFixture.Json));
    }

    [Fact]
    public async Task An_admin_may_go_past_the_limits_with_a_warning_but_never_leave_nobody_available()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        var (people, period) = await SeedAsync(admin, 2);   // weekday cap 1 of 2
        var officer = await ApiFixture.OfficerClientAsync(app, admin, people[1].Id);
        string Url(int i) => $"/api/people/{people[i].Id}/entries?periodId={period.Id}";

        // Wed 14 Oct: officer 0 takes it, so it is full for officer 1.
        (await admin.PutAsJsonAsync(Url(0), Body(null, 14), ApiFixture.Json)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.BadRequest, (await officer.PutAsJsonAsync(Url(1), Body(null, 14), ApiFixture.Json)).StatusCode);

        // An admin within the limits gets no warnings.
        var plain = await admin.PutAsJsonAsync(Url(1), Body(null, 15), ApiFixture.Json);
        plain.EnsureSuccessStatusCode();
        Assert.Null((await plain.Content.ReadFromJsonAsync<EntriesDto>(ApiFixture.Json))!.Warnings);

        // Past the weekday allowance (16 weekdays at most here): saved, with the limit as a warning.
        int[] many = [.. Enumerable.Range(15, 17).Where(d => new DateOnly(2026, 10, d).DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday))];
        int[] lots = [1, 2, 5, 6, 7, 8, 9, 12, 13, .. many];
        var over = await admin.PutAsJsonAsync(Url(1), Body(null, lots), ApiFixture.Json);
        over.EnsureSuccessStatusCode();
        var warned = (await over.Content.ReadFromJsonAsync<EntriesDto>(ApiFixture.Json))!;
        Assert.Equal(lots.Length, warned.Leave.Count);
        Assert.Contains(warned.Warnings!, w => w.StartsWith("Too many weekdays"));

        // Taking the day officer 0 is off would leave nobody: refused even for an admin, as day-full with the date.
        var none = await admin.PutAsJsonAsync(Url(1), Body(null, [.. lots, 14]), ApiFixture.Json);
        Assert.Equal(HttpStatusCode.BadRequest, none.StatusCode);
        var problem = await none.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("day-full", problem.GetProperty("code").GetString());
        Assert.Equal([new DateOnly(2026, 10, 14)], problem.GetProperty("dates").Deserialize<List<DateOnly>>(ApiFixture.Json));
    }
}
