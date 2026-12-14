using System.Net.Http.Json;
using Rota.Api.Data;

namespace Rota.Api.Tests;

/// <summary>A holiday added to or removed from a period after its rota is generated updates that day's weekend/holiday flag.</summary>
public class HolidayFlagTests(ApiFixture fixture) : IClassFixture<ApiFixture>
{
    private static async Task<T> Read<T>(HttpResponseMessage res)
    {
        if (!res.IsSuccessStatusCode)
            Assert.Fail($"{(int)res.StatusCode} {res.ReasonPhrase}: {await res.Content.ReadAsStringAsync()}");
        return (await res.Content.ReadFromJsonAsync<T>(ApiFixture.Json))!;
    }

    [Fact]
    public async Task Period_holiday_changes_update_the_published_rota_flag()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        await ApiFixture.AddPeopleAsync(admin, "Dr A\nDr B\nDr C");
        var period = await Read<PeriodDto>(await admin.PostAsJsonAsync("/api/admin/periods",
            new UpsertPeriodRequest("Jan 2027", new DateOnly(2027, 1, 4), new DateOnly(2027, 1, 10), null), ApiFixture.Json));
        (await admin.PostAsync($"/api/admin/periods/{period.Id}/lock", null)).EnsureSuccessStatusCode();
        var run = await Read<RunDetailDto>(await admin.PostAsJsonAsync($"/api/admin/periods/{period.Id}/generate", new GenerateRequest(3)));
        (await admin.PostAsync($"/api/admin/runs/{run.Run.Id}/publish", null)).EnsureSuccessStatusCode();

        var wed = new DateOnly(2027, 1, 6);
        var sat = new DateOnly(2027, 1, 9);
        async Task<RunDetailDto> Detail() => await Read<RunDetailDto>(await admin.GetAsync($"/api/admin/runs/{run.Run.Id}"));

        Assert.False((await Detail()).Days.Single(d => d.Date == wed).IsWeekendHoliday);

        (await admin.PutAsJsonAsync($"/api/admin/periods/{period.Id}/days",
            new PeriodDayDto(wed, PeriodDayKind.Holiday, "Special holiday"), ApiFixture.Json)).EnsureSuccessStatusCode();
        var after = await Detail();
        var day = after.Days.Single(d => d.Date == wed);
        Assert.True(day.IsWeekendHoliday);
        Assert.Equal("Special holiday", day.HolidayName);
        Assert.Equal(run.Days.Count(d => d.IsWeekendHoliday) + 1, after.Days.Count(d => d.IsWeekendHoliday));

        (await admin.DeleteAsync($"/api/admin/periods/{period.Id}/days/Holiday/2027-01-06")).EnsureSuccessStatusCode();
        var removed = await Detail();
        Assert.False(removed.Days.Single(d => d.Date == wed).IsWeekendHoliday);
        Assert.True(removed.Days.Single(d => d.Date == sat).IsWeekendHoliday);   // weekends stay weekends
    }
}
