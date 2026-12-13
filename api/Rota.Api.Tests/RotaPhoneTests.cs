using System.Net.Http.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Rota.Api.Data;
using Rota.Api.Services;
using Xunit;

namespace Rota.Api.Tests;

public class RotaPhoneTests(ApiFixture fixture) : IClassFixture<ApiFixture>
{
    [Fact]
    public async Task The_rota_carries_phones_only_for_yesterday_today_and_tomorrow()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        await ApiFixture.AddPeopleAsync(admin, "Dr A\nDr B\nDr C");
        var people = (await admin.GetFromJsonAsync<List<AdminPersonDto>>("/api/admin/people", ApiFixture.Json))!;
        var today = app.Services.GetRequiredService<LocalClock>().Today;
        using (var scope = app.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<RotaDbContext>();
            await db.People.Where(p => people.Select(x => x.Id).Contains(p.Id)).ExecuteUpdateAsync(s => s.SetProperty(p => p.Phone, "012-3456789"));
        }

        var period = (await (await admin.PostAsJsonAsync("/api/admin/periods",
            new UpsertPeriodRequest("Now", today.AddDays(-5), today.AddDays(10), null), ApiFixture.Json)).Content
            .ReadFromJsonAsync<PeriodDto>(ApiFixture.Json))!;
        (await admin.PostAsync($"/api/admin/periods/{period.Id}/lock", null)).EnsureSuccessStatusCode();
        var run = (await (await admin.PostAsJsonAsync($"/api/admin/periods/{period.Id}/generate", new GenerateRequest(1))).Content
            .ReadFromJsonAsync<RunDetailDto>(ApiFixture.Json))!;
        (await admin.PostAsJsonAsync($"/api/admin/runs/{run.Run.Id}/review", new ReviewRequest(null))).EnsureSuccessStatusCode();

        var officer = await ApiFixture.OfficerClientAsync(app, admin, people[0].Id);
        var rota = (await officer.GetFromJsonAsync<PublishedRotaDto>($"/api/periods/{period.Id}/rota", ApiFixture.Json))!;
        foreach (var d in rota.Days.Where(d => d.PersonId is not null))
        {
            bool near = Math.Abs(d.Date.DayNumber - today.DayNumber) <= 1;
            Assert.Equal(near ? "012-3456789" : null, d.PersonPhone);
        }
        Assert.Contains(rota.Days, d => d.PersonPhone is not null);
    }
}
