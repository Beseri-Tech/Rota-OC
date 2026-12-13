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
    public async Task The_rota_carries_each_assigned_officers_phone()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        await ApiFixture.AddPeopleAsync(admin, "Dr A\nDr B\nDr C");
        var people = (await admin.GetFromJsonAsync<List<AdminPersonDto>>("/api/admin/people", ApiFixture.Json))!;
        var today = app.Services.GetRequiredService<LocalClock>().Today;
        using (var scope = app.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<RotaDbContext>();
            // Dr C has no phone.
            var withPhone = people.Where(x => x.Name != "Dr C").Select(x => x.Id).ToList();
            await db.People.Where(p => withPhone.Contains(p.Id)).ExecuteUpdateAsync(s => s.SetProperty(p => p.Phone, "012-3456789"));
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
        var drC = people.Single(x => x.Name == "Dr C").Id;
        foreach (var d in rota.Days.Where(d => d.PersonId is not null))
            Assert.Equal(d.PersonId == drC ? null : "012-3456789", d.PersonPhone);
        Assert.Contains(rota.Days, d => d.PersonPhone is not null);
    }
}
