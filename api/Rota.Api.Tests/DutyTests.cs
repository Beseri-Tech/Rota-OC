using System.Net;
using System.Net.Http.Json;
using ClosedXML.Excel;
using Rota.Api.Data;

namespace Rota.Api.Tests;

/// <summary>First callers, second callers and DSAs each have their own periods; the month timetable shows them together.</summary>
public class DutyTests(ApiFixture fixture) : IClassFixture<ApiFixture>
{
    private static readonly DateOnly Dec1 = new(2026, 12, 1), Dec31 = new(2026, 12, 31), Christmas = new(2026, 12, 25);

    private static async Task<T> Read<T>(HttpResponseMessage res)
    {
        if (!res.IsSuccessStatusCode)
            Assert.Fail($"{(int)res.StatusCode} {res.ReasonPhrase}: {await res.Content.ReadAsStringAsync()}");
        return (await res.Content.ReadFromJsonAsync<T>(ApiFixture.Json))!;
    }

    private static Task<HttpResponseMessage> Add(HttpClient admin, string name, Duty duty, Department? dept = null, bool email = true,
        AccountRole role = AccountRole.Officer) =>
        admin.PostAsJsonAsync("/api/admin/people", new UpsertPersonRequest(name, null, Email: email ? ApiFixture.EmailFor(name) : null,
            Role: role, Duty: duty, Department: dept), ApiFixture.Json);

    /// <summary>The first sheet of a downloaded workbook.</summary>
    private static async Task<IXLWorksheet> SheetAsync(HttpClient client, string url)
    {
        var res = await client.GetAsync(url);
        if (!res.IsSuccessStatusCode) Assert.Fail($"{(int)res.StatusCode}: {await res.Content.ReadAsStringAsync()}");
        return new XLWorkbook(new MemoryStream(await res.Content.ReadAsByteArrayAsync())).Worksheets.First();
    }

    private static string[] HeaderRow(IXLWorksheet ws) => ws.Row(1).CellsUsed().Select(c => c.GetString()).ToArray();

    private static async Task<RunDetailDto> PublishAsync(HttpClient admin, Duty duty, DateOnly? start = null, DateOnly? end = null)
    {
        var period = await Read<PeriodDto>(await admin.PostAsJsonAsync("/api/admin/periods",
            new UpsertPeriodRequest($"{start ?? Dec1:d MMM} {duty}", start ?? Dec1, end ?? Dec31, null, Duty: duty), ApiFixture.Json));
        if (period.StartDate <= Christmas && Christmas <= period.EndDate)
            (await admin.PutAsJsonAsync($"/api/admin/periods/{period.Id}/days", new PeriodDayDto(Christmas, PeriodDayKind.Holiday, "Christmas"),
                ApiFixture.Json)).EnsureSuccessStatusCode();
        (await admin.PostAsync($"/api/admin/periods/{period.Id}/lock", null)).EnsureSuccessStatusCode();
        var run = await Read<RunDetailDto>(await admin.PostAsJsonAsync($"/api/admin/periods/{period.Id}/generate", new GenerateRequest(3)));
        (await admin.PostAsync($"/api/admin/runs/{run.Run.Id}/publish", null)).EnsureSuccessStatusCode();
        return run;
    }

    [Fact]
    public async Task Specialists_are_entered_by_hand_in_blocks()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        var omfs = await Read<AdminPersonDto>(await Add(admin, "Dr Rahim", Duty.Specialist, Department.Omfs, email: false));
        var paeds = await Read<AdminPersonDto>(await Add(admin, "Dr Liyana", Duty.Specialist, Department.Paeds, email: false));

        var period = await Read<PeriodDto>(await admin.PostAsJsonAsync("/api/admin/periods",
            new UpsertPeriodRequest("Dec specialists", Dec1, Dec31, null, Duty: Duty.Specialist), ApiFixture.Json));
        // No leave and no generator: the period starts closed to leave, with a blank draft (an OMFS and a PAEDS slot every day).
        Assert.Equal(PeriodStatus.Locked, period.Status);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsync($"/api/admin/periods/{period.Id}/unlock", null)).StatusCode);
        var draft = Assert.Single(await Read<List<RunDto>>(await admin.GetAsync($"/api/admin/periods/{period.Id}/runs")));
        var run = await Read<RunDetailDto>(await admin.GetAsync($"/api/admin/runs/{draft.Id}"));
        Assert.Equal(62, run.Days.Count);
        Assert.All(run.Days, d => Assert.Null(d.PersonId));
        Assert.Equal(2, run.Days.Select(d => d.Slot).Distinct().Count());

        // A block in one go: OMFS 1-7 Dec.
        var block = await Read<OverrideResponse>(await admin.PutAsJsonAsync(
            $"/api/admin/runs/{run.Run.Id}/assignments/2026-12-01?kind=SpecialistOmfs", new OverrideRequest(omfs.Id, new DateOnly(2026, 12, 7)), ApiFixture.Json));
        Assert.Empty(block.Warnings);
        // The Paeds specialist in the OMFS slot is flagged.
        var wrong = await Read<OverrideResponse>(await admin.PutAsJsonAsync(
            $"/api/admin/runs/{run.Run.Id}/assignments/2026-12-08?kind=SpecialistOmfs", new OverrideRequest(paeds.Id), ApiFixture.Json));
        Assert.Contains(wrong.Warnings, w => w.Contains("not in OMFS"));
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync($"/api/admin/runs/{run.Run.Id}/assignments/2026-12-08?kind=SpecialistPaeds",
            new OverrideRequest(paeds.Id, new DateOnly(2026, 12, 1)), ApiFixture.Json)).StatusCode);

        var detail = await Read<RunDetailDto>(await admin.GetAsync($"/api/admin/runs/{run.Run.Id}"));
        Assert.Equal(7, detail.Days.Count(d => d.PersonId == omfs.Id && d.Slot == ShiftSlot.SpecialistOmfs));
        Assert.Equal(7, detail.Stats.Single(x => x.PersonId == omfs.Id).Total);

        // A rota in review is on the timetable already, flagged (the review step is hidden for specialists on the web, but works).
        (await admin.PostAsJsonAsync($"/api/admin/runs/{run.Run.Id}/review", new ReviewRequest(null))).EnsureSuccessStatusCode();
        TimetableCellDto Dec3(TimetableMonthDto m) => m.Days.Single(d => d.Date == new DateOnly(2026, 12, 3)).Cells
            .Single(c => c.Duty == Duty.Specialist && c.Slot == ShiftSlot.SpecialistOmfs);
        var reviewed = Dec3(await Read<TimetableMonthDto>(await admin.GetAsync("/api/timetable?month=2026-12")));
        Assert.True(reviewed.InReview);
        Assert.Equal("Dr Rahim", reviewed.Name);

        (await admin.PostAsync($"/api/admin/runs/{run.Run.Id}/publish", null)).EnsureSuccessStatusCode();
        var month = await Read<TimetableMonthDto>(await admin.GetAsync("/api/timetable?month=2026-12"));
        Assert.Equal("Dr Rahim", Dec3(month).Name);
        Assert.False(Dec3(month).InReview);

        // Its exports: a column per department, and a report with no generator reasons to give.
        var sheet = await SheetAsync(admin, $"/api/admin/runs/{run.Run.Id}/timetable.xlsx");
        Assert.Equal(["Date", "Day", "Specialist OMFS", "Specialist PAEDS"], HeaderRow(sheet));
        Assert.Equal("Dr Rahim", sheet.Cell(4, 3).GetString());   // 3 Dec
        var report = await admin.GetAsync($"/api/admin/runs/{run.Run.Id}/report.pdf");
        Assert.Equal("application/pdf", report.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task Second_caller_and_DSA_rotas_can_be_switched_to_assigning_by_hand()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        var omfs = await Read<AdminPersonDto>(await Add(admin, "Dr Hafiz", Duty.Second, Department.Omfs, email: false));
        await Add(admin, "Rosnah", Duty.Dsa, email: false);
        Task<HttpResponseMessage> Switch(Duty d, bool manual) =>
            admin.PutAsJsonAsync("/api/admin/periods/manual", new ManualDutyRequest(d, manual), ApiFixture.Json);
        async Task<PeriodDto> NewPeriod(Duty d, string name, DateOnly start, DateOnly end) => await Read<PeriodDto>(
            await admin.PostAsJsonAsync("/api/admin/periods", new UpsertPeriodRequest(name, start, end, null, Duty: d), ApiFixture.Json));
        async Task<RunDetailDto> OnlyDraft(PeriodDto p) => await Read<RunDetailDto>(await admin.GetAsync(
            $"/api/admin/runs/{Assert.Single(await Read<List<RunDto>>(await admin.GetAsync($"/api/admin/periods/{p.Id}/runs"))).Id}"));

        // The first caller's rota can't be switched, and an open period must be locked first.
        Assert.Equal(HttpStatusCode.BadRequest, (await Switch(Duty.Primary, true)).StatusCode);
        var open = await NewPeriod(Duty.Dsa, "Nov DSA", new DateOnly(2026, 11, 1), new DateOnly(2026, 11, 30));
        Assert.Equal(PeriodStatus.Open, open.Status);
        Assert.Equal(HttpStatusCode.Conflict, (await Switch(Duty.Dsa, true)).StatusCode);
        (await admin.PostAsync($"/api/admin/periods/{open.Id}/lock", null)).EnsureSuccessStatusCode();
        (await Switch(Duty.Dsa, true)).EnsureSuccessStatusCode();
        (await Switch(Duty.Second, true)).EnsureSuccessStatusCode();
        Assert.Equal([Duty.Second, Duty.Specialist, Duty.Dsa], (await Read<MeDto>(await admin.GetAsync("/api/auth/me"))).ManualDuties);

        // DSA: one blank on-call a day, closed to leave.
        var dsa = await NewPeriod(Duty.Dsa, "Dec DSA", Dec1, Dec31);
        Assert.Equal(PeriodStatus.Locked, dsa.Status);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsync($"/api/admin/periods/{dsa.Id}/unlock", null)).StatusCode);
        Assert.Equal(31, (await OnlyDraft(dsa)).Days.Count(d => d.Slot == ShiftSlot.OnCall && d.PersonId is null));

        // Second callers: on call every day, day call on the 23 weekdays. A holiday added later takes its day call away.
        var second = await NewPeriod(Duty.Second, "Dec second", Dec1, Dec31);
        var days = (await OnlyDraft(second)).Days;
        Assert.Equal((31, 23, 23), (days.Count(d => d.Slot == ShiftSlot.OnCall), days.Count(d => d.Slot == ShiftSlot.DayCallOmfs), days.Count(d => d.Slot == ShiftSlot.DayCallPaeds)));
        (await admin.PutAsJsonAsync($"/api/admin/periods/{second.Id}/days", new PeriodDayDto(Christmas, PeriodDayKind.Holiday, "Christmas"), ApiFixture.Json)).EnsureSuccessStatusCode();
        var run = await OnlyDraft(second);
        Assert.Equal(ShiftSlot.OnCall, Assert.Single(run.Days, d => d.Date == Christmas).Slot);

        // A day-call week in one go (Mon 7 to Fri 11 Dec).
        await Read<OverrideResponse>(await admin.PutAsJsonAsync($"/api/admin/runs/{run.Run.Id}/assignments/2026-12-07?kind=DayCallOmfs",
            new OverrideRequest(omfs.Id, new DateOnly(2026, 12, 13)), ApiFixture.Json));
        Assert.Equal(5, (await OnlyDraft(second)).Days.Count(d => d.PersonId == omfs.Id));

        // Switched back: the generator and leave entry work again, on the same period too.
        (await Switch(Duty.Dsa, false)).EnsureSuccessStatusCode();
        var generated = await Read<RunDetailDto>(await admin.PostAsJsonAsync($"/api/admin/periods/{dsa.Id}/generate", new GenerateRequest(3)));
        Assert.Contains(generated.Days, d => d.PersonId is not null);
        (await admin.PostAsync($"/api/admin/periods/{dsa.Id}/unlock", null)).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task The_name_card_shows_the_rota_and_DSAs_do_not_claim_ETAP()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        var dsa = await Read<AdminPersonDto>(await Add(admin, "Rosnah", Duty.Dsa));
        var second = await Read<AdminPersonDto>(await Add(admin, "Dr Hafiz", Duty.Second, Department.Paeds));

        var dsaClient = await ApiFixture.OfficerClientAsync(app, admin, dsa.Id);
        var me = await Read<MeDto>(await dsaClient.GetAsync("/api/auth/me"));
        Assert.Equal(Duty.Dsa, me.Duty);
        Assert.NotNull(me.Card);
        Assert.Equal(HttpStatusCode.Forbidden, (await dsaClient.GetAsync("/api/etap?month=2026-12")).StatusCode);
        // Anyone can pick a second caller or specialist for a case's Spoken to / Seen by, whatever their own rota.
        var seniors = await Read<List<PersonSummaryDto>>(await dsaClient.GetAsync("/api/people/seniors"));
        Assert.Contains(seniors, p => p.Name == "Dr Hafiz" && p.Duty == Duty.Second);
        Assert.DoesNotContain(seniors, p => p.Name == "Rosnah");
        // The name popup's place line: a second caller's department, readable by anyone at the hospital.
        var hafiz = seniors.Single(p => p.Name == "Dr Hafiz");
        var place = await Read<PersonPlaceDto>(await dsaClient.GetAsync($"/api/people/{hafiz.Id}/place"));
        Assert.NotNull(place.Department);
        Assert.Equal(HttpStatusCode.NotFound, (await dsaClient.GetAsync($"/api/people/{Guid.NewGuid()}/place")).StatusCode);

        var secondClient = await ApiFixture.OfficerClientAsync(app, admin, second.Id);
        Assert.Equal(Department.Paeds, (await Read<MeDto>(await secondClient.GetAsync("/api/auth/me"))).Card!.Department);
        Assert.Equal(HttpStatusCode.OK, (await secondClient.GetAsync("/api/etap?month=2026-12")).StatusCode);
    }

    [Fact]
    public async Task Each_duty_has_its_own_rota_and_the_month_timetable_puts_them_together()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        await ApiFixture.AddPeopleAsync(admin, "Dr Soo\nDr Muizz\nDr Anis");
        foreach (var (name, dept) in new[] { ("Dr Nadiah", Department.Omfs), ("Dr Khong", Department.Omfs), ("Dr Tania", Department.Omfs),
                     ("Dr Fumin", Department.Paeds), ("Dr Joseph", Department.Paeds), ("Dr Ghaziyah", Department.Paeds) })
            (await Add(admin, name, Duty.Second, dept)).EnsureSuccessStatusCode();
        // DSAs can be on the rota without a sign-in during the trial; first callers can't.
        foreach (var name in new[] { "Azli", "Husdi", "Adnan" })
            (await Add(admin, name, Duty.Dsa, email: false)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.BadRequest, (await Add(admin, "Dr Nomail", Duty.Primary, email: false)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Add(admin, "Dr Nodept", Duty.Second)).StatusCode);

        var people = await Read<List<AdminPersonDto>>(await admin.GetAsync("/api/admin/people"));
        var second = people.Where(p => p.Duty == Duty.Second).ToDictionary(p => p.Id);

        // The same dates can have a period for every duty.
        var primary = await PublishAsync(admin, Duty.Primary);
        var secondRun = await PublishAsync(admin, Duty.Second);
        var dsa = await PublishAsync(admin, Duty.Dsa);

        Assert.All(primary.Days, d => Assert.Equal(ShiftSlot.OnCall, d.Slot));
        Assert.All(primary.Stats, s => Assert.Equal(Duty.Primary, people.Single(p => p.Id == s.PersonId).Duty));
        Assert.All(dsa.Days, d => Assert.Equal(Duty.Dsa, people.Single(p => p.Id == d.PersonId).Duty));

        // Second callers: an on-call every day, day call OMFS + Paeds on working days, never both on one date.
        var onCall = secondRun.Days.Where(d => d.Slot == ShiftSlot.OnCall).ToList();
        Assert.Equal(31, onCall.Count);
        Assert.All(onCall, d => Assert.True(second.ContainsKey(d.PersonId!.Value)));
        var dayCalls = secondRun.Days.Where(d => d.Slot != ShiftSlot.OnCall).ToList();
        Assert.NotEmpty(dayCalls);
        Assert.All(dayCalls, d =>
        {
            Assert.False(d.IsWeekendHoliday);
            Assert.Equal(d.Slot == ShiftSlot.DayCallOmfs ? Department.Omfs : Department.Paeds, second[d.PersonId!.Value].Department);
            Assert.NotEqual(d.PersonId, onCall.Single(o => o.Date == d.Date).PersonId);
        });
        // Day call counts in week blocks: December has 5 weeks with working days, one block a week per department.
        Assert.Equal(10, secondRun.Stats.Sum(s => s.DayCallWeeks));
        // 25 Dec is a public holiday, so a Friday with no day call: 22 working days, two day-call officers each.
        Assert.DoesNotContain(dayCalls, d => d.Date == Christmas);
        Assert.Equal(44, dayCalls.Count);

        // The month: every duty, from its own published period.
        var month = await Read<TimetableMonthDto>(await admin.GetAsync("/api/timetable?month=2026-12"));
        Assert.Equal(31, month.Days.Count);
        var dec7 = month.Days.Single(d => d.Date == new DateOnly(2026, 12, 7)).Cells;   // a Monday
        Assert.Equal([Duty.Primary, Duty.Second, Duty.Second, Duty.Second, Duty.Dsa], dec7.Select(c => c.Duty));
        var christmas = month.Days.Single(d => d.Date == Christmas);
        Assert.Equal(("Christmas", true), (christmas.HolidayName, christmas.IsWeekendHoliday));
        Assert.Equal([ShiftSlot.OnCall, ShiftSlot.OnCall, ShiftSlot.OnCall], christmas.Cells.Select(c => c.Slot));
        Assert.Empty(month.Duties.Single(d => d.Duty == Duty.Specialist).Periods);

        // The month to print: every rota's columns, for anyone signed in; the second caller rota's own export has its day call.
        var nadiahId = second.Values.First().Id;
        var reader = await ApiFixture.OfficerClientAsync(app, admin, nadiahId);
        var printed = await SheetAsync(reader, "/api/timetable.xlsx?month=2026-12");
        Assert.Equal(["Date", "Day", "First caller", "Day call OMFS", "Day call PAEDS", "Second caller", "DSA"], HeaderRow(printed));
        Assert.Equal(dec7.Single(c => c.Slot == ShiftSlot.DayCallPaeds).Name, printed.Cell(8, 5).GetString());
        Assert.Equal("Friday (Christmas)", printed.Cell(26, 2).GetString());
        var pdf = await reader.GetAsync("/api/timetable.pdf?month=2026-12");
        Assert.Equal("application/pdf", pdf.Content.Headers.ContentType?.MediaType);
        Assert.Equal(["Date", "Day", "On call", "Day call OMFS", "Day call PAEDS"],
            HeaderRow(await SheetAsync(admin, $"/api/admin/runs/{secondRun.Run.Id}/timetable.xlsx")));
        Assert.Equal("application/pdf", (await admin.GetAsync($"/api/admin/runs/{secondRun.Run.Id}/report.pdf")).Content.Headers.ContentType?.MediaType);

        // The DSA on a case comes from the DSA rota (the form fills it in); a DSA is never the officer in charge.
        var dsaDec7 = dec7.Single(c => c.Duty == Duty.Dsa);
        Assert.Equal(Duty.Dsa, people.Single(p => p.Id == dsaDec7.PersonId).Duty);
        CaseInput Case(Guid officer) => new(new DateOnly(2026, 12, 7), new TimeOnly(18, 0), new TimeOnly(19, 0), null, "ALI BIN ABU", "900101-09-1234",
            "male", "34", "MALAY", "ED", "OMFS", "Fractured mandible", "IMF", "Review", officer, null, dsaDec7.Name, "called and attended", false,
            CaseType: "trauma", EdZone: "green");
        var refused = await admin.PostAsJsonAsync("/api/cases", Case(dsaDec7.PersonId!.Value), ApiFixture.Json);
        Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        Assert.Contains("Only officers on the rota", await refused.Content.ReadAsStringAsync());
        (await admin.PostAsJsonAsync("/api/cases", Case(dec7.Single(c => c.Duty == Duty.Primary).PersonId!.Value), ApiFixture.Json))
            .EnsureSuccessStatusCode();

        // A second caller sees their own rota's periods, and the whole month.
        var nadiah = await ApiFixture.OfficerClientAsync(app, admin, second.Values.First().Id);
        var visible = await Read<List<PeriodDto>>(await nadiah.GetAsync("/api/periods"));
        Assert.Equal([Duty.Second], visible.Select(p => p.Duty).Distinct());
        Assert.Equal(5, (await Read<TimetableMonthDto>(await nadiah.GetAsync("/api/timetable?month=2026-12")))
            .Days.Single(d => d.Date == new DateOnly(2026, 12, 7)).Cells.Count);

        // A DSA admin runs only the DSA rota: its periods and people, and can't add anyone else.
        var marinaId = (await Read<SavePersonResult>(await Add(admin, "Marina", Duty.Dsa, role: AccountRole.Admin))).Id;
        var marina = await ApiFixture.OfficerClientAsync(app, admin, marinaId);
        Assert.Equal([Duty.Dsa], (await Read<List<PeriodDto>>(await marina.GetAsync("/api/admin/periods"))).Select(p => p.Duty).Distinct());
        Assert.All(await Read<List<AdminPersonDto>>(await marina.GetAsync("/api/admin/people")),
            p => Assert.True(p.Duty == Duty.Dsa || p.Role is AccountRole.Supervisor or AccountRole.Master));
        Assert.Equal(HttpStatusCode.BadRequest, (await Add(marina, "Dr Sneaky", Duty.Primary)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await marina.GetAsync($"/api/admin/runs/{primary.Run.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,
            (await marina.PostAsync($"/api/admin/people/{second.Values.First().Id}/resend", null)).StatusCode);
    }

    /// <summary>Position (on call, which rota) and access (staff, admin, supervisor) are separate: a second caller can run the hospital.</summary>
    [Fact]
    public async Task An_on_call_supervisor_runs_every_rota_and_keeps_their_own()
    {
        await using var app = fixture.CreateApp();
        var master = await ApiFixture.AdminClientAsync(app);
        Task<HttpResponseMessage> Save(HttpClient by, UpsertPersonRequest req, Guid? id = null) => id is { } i
            ? by.PutAsJsonAsync($"/api/admin/people/{i}", req, ApiFixture.Json) : by.PostAsJsonAsync("/api/admin/people", req, ApiFixture.Json);
        UpsertPersonRequest Req(string name, Duty duty, AccountRole role = AccountRole.Officer, bool? onRota = null, Duty[]? runs = null) =>
            new(name, null, Email: ApiFixture.EmailFor(name), Role: role, Duty: duty, ManagesDuties: runs, OnRota: onRota,
                Department: duty == Duty.Second ? Department.Omfs : null);

        var bossReq = Req("Dr Boss", Duty.Second, AccountRole.Supervisor, onRota: true);
        var bossId = (await Read<SavePersonResult>(await Save(master, bossReq))).Id;
        var dsaReq = Req("Azli", Duty.Dsa);
        var dsaId = (await Read<SavePersonResult>(await Save(master, dsaReq))).Id;
        var marinaId = (await Read<SavePersonResult>(await Save(master, Req("Marina", Duty.Dsa, AccountRole.Admin)))).Id;
        var clerkReq = Req("Clerk", Duty.Primary, AccountRole.Admin, onRota: false, runs: [Duty.Primary, Duty.Dsa]);
        var clerkId = (await Read<SavePersonResult>(await Save(master, clerkReq))).Id;
        foreach (var duty in new[] { Duty.Second, Duty.Dsa })
            await Read<PeriodDto>(await master.PostAsJsonAsync("/api/admin/periods",
                new UpsertPeriodRequest($"Dec {duty}", Dec1, Dec31, null, Duty: duty), ApiFixture.Json));

        var boss = await ApiFixture.OfficerClientAsync(app, master, bossId);
        var me = await Read<MeDto>(await boss.GetAsync("/api/auth/me"));
        Assert.Equal((bossId, Duty.Second, AccountRole.Supervisor), (me.PersonId, me.Duty, me.Role));
        Assert.Null(me.Duties);   // every rota
        Assert.Equal(2, (await Read<List<PeriodDto>>(await boss.GetAsync("/api/admin/periods"))).Count);
        var onCall = (await Read<List<PersonSummaryDto>>(await boss.GetAsync("/api/people"))).Select(p => p.Id).ToList();
        Assert.Contains(bossId, onCall);
        Assert.DoesNotContain(clerkId, onCall);

        // Not on call: an admin of the ticked rotas, with no shifts or leave of their own.
        var clerk = await ApiFixture.OfficerClientAsync(app, master, clerkId);
        me = await Read<MeDto>(await clerk.GetAsync("/api/auth/me"));
        Assert.Equal((null, null), (me.PersonId, me.Duty));
        Assert.Equal([Duty.Primary, Duty.Dsa], me.Duties!);
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(master, clerkReq with { ManagesDuties = null }, clerkId)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(master, Req("Nobody", Duty.Dsa, onRota: false))).StatusCode);   // staff need a position

        // An admin edits their rota's people but can't give access, take anyone off call, or touch someone with more access.
        var marina = await ApiFixture.OfficerClientAsync(app, master, marinaId);
        (await Save(marina, dsaReq with { Phone = "012" }, dsaId)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(marina, dsaReq with { Role = AccountRole.Admin }, dsaId)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(marina, Req("New Admin", Duty.Dsa, AccountRole.Admin))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await marina.PostAsync($"/api/admin/people/{clerkId}/resend", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await marina.DeleteAsync($"/api/admin/people/{clerkId}")).StatusCode);

        // A supervisor gives access, and changes their own position but not their own access.
        (await Save(boss, dsaReq with { Role = AccountRole.Admin }, dsaId)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Conflict, (await Save(boss, bossReq with { Role = AccountRole.Admin }, bossId)).StatusCode);
        (await Save(boss, bossReq with { Duty = Duty.Primary }, bossId)).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task A_second_caller_rota_starting_mid_week_carries_the_week_on_and_the_tally_takes_day_call_weeks()
    {
        await using var app = fixture.CreateApp();
        var admin = await ApiFixture.AdminClientAsync(app);
        foreach (var (name, dept) in new[] { ("Dr Ain", Department.Omfs), ("Dr Bob", Department.Omfs), ("Dr Cat", Department.Omfs),
                     ("Dr Dev", Department.Paeds), ("Dr Eli", Department.Paeds), ("Dr Fay", Department.Paeds) })
            (await Add(admin, name, Duty.Second, dept)).EnsureSuccessStatusCode();

        // November ends on Tuesday 1 Dec; December's rota starts on Wednesday and keeps that week's officers.
        var nov = await PublishAsync(admin, Duty.Second, new DateOnly(2026, 11, 2), Dec1);
        var dec = await PublishAsync(admin, Duty.Second, new DateOnly(2026, 12, 2), Dec31);
        foreach (var slot in new[] { ShiftSlot.DayCallOmfs, ShiftSlot.DayCallPaeds })
        {
            var tuesday = nov.Days.Single(d => d.Slot == slot && d.Date == Dec1).PersonId;
            Assert.All(dec.Days.Where(d => d.Slot == slot && d.Date <= new DateOnly(2026, 12, 4)), d => Assert.Equal(tuesday, d.PersonId));
        }
        Assert.DoesNotContain(dec.Run.Warnings, w => w.Contains("starts mid-week"));

        // Both rotas: 9 calendar weeks with working days per department, the split week counted once.
        var tally = await Read<List<TallyRowDto>>(await admin.GetAsync("/api/admin/tally"));
        Assert.Equal(18, tally.Where(r => r.Duty == Duty.Second).Sum(r => r.DayCallWeeks));

        // Day-call weeks from before the app are entered in the tally, on top of the published ones.
        var ain = tally.Single(r => r.Name == "Dr Ain");
        var saved = await Read<List<TallyRowDto>>(await admin.PutAsJsonAsync("/api/admin/tally",
            new[] { new TallyUpdate(ain.PersonId, ain.Weekday, ain.WeekendHoliday, ain.PublishedDayCallWeeks + 4) }, ApiFixture.Json));
        Assert.Equal((ain.PublishedDayCallWeeks + 4, ain.PublishedDayCallWeeks), saved.Where(r => r.PersonId == ain.PersonId)
            .Select(r => (r.DayCallWeeks, r.PublishedDayCallWeeks)).Single());
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync("/api/admin/tally",
            new[] { new TallyUpdate(ain.PersonId, 0, 0, -1) }, ApiFixture.Json)).StatusCode);

        // A rota starting mid-week with nothing published before it says so.
        var jan = await Read<PeriodDto>(await admin.PostAsJsonAsync("/api/admin/periods",
            new UpsertPeriodRequest("Jan Second", new DateOnly(2027, 1, 6), new DateOnly(2027, 1, 31), null, Duty: Duty.Second), ApiFixture.Json));
        (await admin.PostAsync($"/api/admin/periods/{jan.Id}/lock", null)).EnsureSuccessStatusCode();
        var janRun = await Read<RunDetailDto>(await admin.PostAsJsonAsync($"/api/admin/periods/{jan.Id}/generate", new GenerateRequest(3)));
        Assert.Contains(janRun.Run.Warnings, w => w.Contains("starts mid-week"));
    }
}
