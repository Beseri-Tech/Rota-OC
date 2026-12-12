using System.Net;
using System.Net.Http.Json;
using Rota.Api.Data;

namespace Rota.Api.Tests;

/// <summary>What an ordinary officer can read about other officers: names and codes, never contact details.</summary>
public class PrivacyTests(ApiFixture fixture) : IClassFixture<ApiFixture>
{
    [Fact]
    public async Task An_officer_reads_no_contact_details_of_others()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        await ApiFixture.AddPeopleAsync(admin, "Dr Privacy One\nDr Privacy Two");
        var period = await (await admin.PostAsJsonAsync("/api/admin/periods",
            new UpsertPeriodRequest("Oct 2026", new DateOnly(2026, 10, 1), new DateOnly(2026, 10, 31), null), ApiFixture.Json))
            .Content.ReadFromJsonAsync<PeriodDto>(ApiFixture.Json);
        var people = (await admin.GetFromJsonAsync<List<AdminPersonDto>>("/api/admin/people", ApiFixture.Json))!;
        var (me, other) = (people.Single(p => p.Name == "Dr Privacy One"), people.Single(p => p.Name == "Dr Privacy Two"));
        var officer = await ApiFixture.OfficerClientAsync(app, admin, me.Id);

        // Other officer's record: refused for an officer; the officer's own and the admin's are fine.
        Assert.Equal(HttpStatusCode.Forbidden, (await officer.GetAsync($"/api/people/{other.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await officer.GetAsync($"/api/people/{me.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync($"/api/people/{other.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await officer.GetAsync("/api/admin/people")).StatusCode);

        // The lists an officer can read carry the other officer's name but not their email.
        foreach (var url in new[] { "/api/people", $"/api/periods/{period!.Id}/overview", "/api/swaps", "/api/notifications" })
        {
            string body = await officer.GetStringAsync(url);
            Assert.DoesNotContain(other.Email!, body, StringComparison.OrdinalIgnoreCase);
        }
        Assert.Contains("Dr Privacy Two", await officer.GetStringAsync("/api/people"));
    }
}
