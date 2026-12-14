using System.Net;
using System.Net.Http.Json;
using Rota.Api.Data;

namespace Rota.Api.Tests;

/// <summary>An admin moves an officer to another hospital: the login and ETAP profile move, the old record stays as Left.</summary>
public class TransferTests(ApiFixture fixture) : IClassFixture<ApiFixture>
{
    private static async Task<T> Read<T>(HttpResponseMessage res)
    {
        if (!res.IsSuccessStatusCode)
            Assert.Fail($"{(int)res.StatusCode} {res.ReasonPhrase}: {await res.Content.ReadAsStringAsync()}");
        return (await res.Content.ReadFromJsonAsync<T>(ApiFixture.Json))!;
    }

    [Fact]
    public async Task Admin_transfers_an_officer_to_another_hospital()
    {
        await using var app = fixture.CreateApp();
        var master = await ApiFixture.AdminClientAsync(app);
        var state = await Read<Guid>(await master.PostAsJsonAsync("/api/admin/states", new UpsertStateRequest("Kedah"), ApiFixture.Json));
        var district = await Read<Guid>(await master.PostAsJsonAsync("/api/admin/districts", new UpsertDistrictRequest("Kota Setar", state), ApiFixture.Json));
        var hsb = await Read<Guid>(await master.PostAsJsonAsync("/api/admin/facilities",
            new UpsertFacilityRequest("Hospital Sultanah Bahiyah", "hsb", district), ApiFixture.Json));

        // An ordinary hospital admin (not a master) does the transfer.
        var bossId = (await Read<SavePersonResult>(await master.PostAsJsonAsync("/api/admin/people",
            new UpsertPersonRequest("Dr Boss", null, Email: "boss@test.local", Role: AccountRole.Admin), ApiFixture.Json))).Id;
        var mover = (await Read<SavePersonResult>(await master.PostAsJsonAsync("/api/admin/people",
            new UpsertPersonRequest("Dr Mover", null, Email: "mover@test.local", Phone: "012-3456789"), ApiFixture.Json))).Id;
        var admin = await ApiFixture.OfficerClientAsync(app, master, bossId);
        var officer = await ApiFixture.OfficerClientAsync(app, master, mover);
        (await officer.PutAsJsonAsync("/api/profile", new ProfileInput("MOVER BIN ALI", "900101-09-1234", null, null, null, null,
            null, null, null, null, "012-3456789", "1234567890", null), ApiFixture.Json)).EnsureSuccessStatusCode();

        var targets = await Read<List<TransferTargetDto>>(await admin.GetAsync("/api/admin/people/transfer-targets"));
        Assert.Contains(targets, t => t.Id == hsb);
        Assert.DoesNotContain(targets, t => t.Id == Facility.HtfId);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync($"/api/admin/people/{bossId}/transfer",
            new TransferPersonRequest(hsb), ApiFixture.Json)).StatusCode);   // not yourself

        var moved = await Read<TransferPersonResult>(await admin.PostAsJsonAsync($"/api/admin/people/{mover}/transfer",
            new TransferPersonRequest(hsb), ApiFixture.Json));
        Assert.Equal("Hospital Sultanah Bahiyah", moved.Hospital);

        // The old record stays here as left, without a sign-in.
        var here = (await Read<List<AdminPersonDto>>(await admin.GetAsync("/api/admin/people"))).Single(p => p.Id == mover);
        Assert.Equal(OfficerStatus.Left, here.Status);
        Assert.Equal("PINDAH: Hospital Sultanah Bahiyah", here.StatusReason);
        Assert.Null(here.Email);
        Assert.Equal(HttpStatusCode.Unauthorized, (await officer.GetAsync("/api/auth/me")).StatusCode);   // old session ended

        // At the new hospital: a fresh officer record with the same login, phone and ETAP profile.
        (await master.PostAsJsonAsync("/api/auth/facility", new SetFacilityRequest(hsb))).EnsureSuccessStatusCode();
        var there = (await Read<List<AdminPersonDto>>(await master.GetAsync("/api/admin/people"))).Single();
        Assert.Equal((moved.NewId, "Dr Mover", "mover@test.local", AccountRole.Officer, "012-3456789"),
            (there.Id, there.Name, there.Email, there.Role, there.Phone));
        var again = app.CreateClient(new() { HandleCookies = true });
        (await again.PostAsJsonAsync("/api/auth/login", new { email = "mover@test.local", password = ApiFixture.OfficerPasswordText }))
            .EnsureSuccessStatusCode();
        var me = await Read<MeDto>(await again.GetAsync("/api/auth/me"));
        Assert.Equal("HSB", me.Facility!.Code);
        Assert.Contains("MOVER BIN ALI", await (await again.GetAsync("/api/profile")).Content.ReadAsStringAsync());

        // Someone marked as left the old way can still be transferred, and adding their email at the new hospital meanwhile
        // says where it is instead of just "already used".
        var oldWay = (await Read<SavePersonResult>(await admin.PostAsJsonAsync("/api/admin/people",
            new UpsertPersonRequest("Dr Oldway", null, Email: "oldway@test.local"), ApiFixture.Json))).Id;
        (await admin.PutAsJsonAsync($"/api/admin/people/{oldWay}", new UpsertPersonRequest("Dr Oldway", null, OfficerStatus.Left,
            StatusReason: "PINDAH", Email: "oldway@test.local"), ApiFixture.Json)).EnsureSuccessStatusCode();
        var clash = await master.PostAsJsonAsync("/api/admin/people", new UpsertPersonRequest("Dr Oldway", null, Email: "oldway@test.local"), ApiFixture.Json);
        Assert.Equal(HttpStatusCode.BadRequest, clash.StatusCode);
        Assert.Contains("another hospital", await clash.Content.ReadAsStringAsync());
        await Read<TransferPersonResult>(await admin.PostAsJsonAsync($"/api/admin/people/{oldWay}/transfer",
            new TransferPersonRequest(hsb), ApiFixture.Json));
        Assert.Contains((await Read<List<AdminPersonDto>>(await master.GetAsync("/api/admin/people"))), p => p.Email == "oldway@test.local");

        // Can't be transferred twice from the old record.
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync($"/api/admin/people/{mover}/transfer",
            new TransferPersonRequest(hsb), ApiFixture.Json)).StatusCode);
    }
}
