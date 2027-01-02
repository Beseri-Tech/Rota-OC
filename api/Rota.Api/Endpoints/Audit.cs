using Microsoft.EntityFrameworkCore;
using Rota.Api.Data;

namespace Rota.Api.Endpoints;

/// <summary>
/// What the audit log records as a thing's values before and after a change. Names rather than ids where the admin
/// would otherwise see a GUID, so the log reads on its own.
/// </summary>
internal static class Audit
{
    public static async Task<object> PersonAsync(RotaDbContext db, Person p, CancellationToken ct) => new
    {
        p.Name, p.Code, Position = p.OnRota ? p.Duty.ToString() : "Not on call", p.Department,
        Access = p.Role == AccountRole.Officer ? "Staff" : p.Role.ToString(),
        Manages = p.Role == AccountRole.Admin && p.ManagesDuties != 0 ? p.ManagesDuties.ToString() : null, p.Status, p.StatusReason, p.ExcludedUntil,
        Clinic = await ClinicNameAsync(db, p.ClinicId, ct),
        p.Phone, p.ExtraShift, p.PreferWeekendHoliday, p.WeekendWeight,
        Blocked = p.BlockedWeekdays == 0 ? null : Rota.Core.Leave.BlockedDays.Describe(p.BlockedWeekdays), p.BlockedReason,
    };

    public static object Period(RotaPeriod p) => new
    {
        p.Name, p.StartDate, p.EndDate, p.LeaveDeadline, p.PointsBudget, p.Status, p.SwapDeadline, p.OpensAt,
    };

    public static async Task<object> AccountAsync(RotaDbContext db, Person a, CancellationToken ct) => new
    {
        a.Name, a.Email, a.Role, a.Enabled,
    };

    public static async Task<object> DistrictAsync(RotaDbContext db, District d, CancellationToken ct) => new
    {
        d.Name, State = await db.States.Where(s => s.Id == d.StateId).Select(s => s.Name).FirstOrDefaultAsync(ct),
    };

    public static async Task<object> ClinicAsync(RotaDbContext db, Clinic c, CancellationToken ct) => new
    {
        c.Name, District = await db.Districts.Where(d => d.Id == c.DistrictId).Select(d => d.Name).FirstOrDefaultAsync(ct),
    };

    /// <summary>
    /// Email and officer name of these accounts, in any hospital (a master who acted here belongs to none). A separate query:
    /// IgnoreQueryFilters inside a bigger query would switch the hospital filter off for all of it.
    /// </summary>
    public static async Task<Dictionary<Guid, (string Email, string? Name)>> AccountNamesAsync(RotaDbContext db,
        IEnumerable<Guid?> ids, CancellationToken ct)
    {
        var list = ids.OfType<Guid>().Distinct().ToList();
        return (await db.People.IgnoreQueryFilters().Where(a => list.Contains(a.Id))
                .Select(a => new { a.Id, a.Email, Name = a.Name }).ToListAsync(ct))
            .ToDictionary(a => a.Id, a => (a.Email ?? "", (string?)a.Name));
    }

    public static async Task<string?> PersonNameAsync(RotaDbContext db, Guid? id, CancellationToken ct) =>
        id is { } pid ? await db.People.Where(p => p.Id == pid).Select(p => p.Name).FirstOrDefaultAsync(ct) : null;

    private static async Task<string?> ClinicNameAsync(RotaDbContext db, Guid? id, CancellationToken ct) =>
        id is { } cid ? await db.Clinics.Where(c => c.Id == cid).Select(c => c.Name).FirstOrDefaultAsync(ct) : null;
}
