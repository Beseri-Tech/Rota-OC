using Rota.Api.Auth;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Rota.Api.Data;
using Rota.Api.Services;

namespace Rota.Api.Endpoints;

internal static class Mapping
{
    public static bool IsEditable(this RotaPeriod p, DateOnly today) =>
        p.Status == PeriodStatus.Open && p.HasOpened(DateTimeOffset.UtcNow) && (p.LeaveDeadline is null || today <= p.LeaveDeadline);

    /// <summary>False while the period is scheduled to open later (<see cref="RotaPeriod.OpensAt"/>).</summary>
    public static bool HasOpened(this RotaPeriod p, DateTimeOffset now) => p.OpensAt is null || p.OpensAt <= now;

    public static PeriodDto ToDto(this RotaPeriod p, DateOnly today) =>
        new(p.Id, p.Name, p.StartDate, p.EndDate, p.LeaveDeadline, p.Status, p.IsEditable(today), p.PointsBudget, p.SwapDeadline, OpensAt: p.OpensAt,
            Duty: p.Duty);

    public static TotalsDto ToDto(this PersonTotals t) => new(t.Total, t.Weekday, t.WeekendHoliday);

    /// <summary>Flags as a list for JSON (Primary, Second, ...); null stays null (= all).</summary>
    public static List<Duty>? DutyList(Duty? mask) => mask is { } m ? Enum.GetValues<Duty>().Where(d => m.HasFlag(d)).ToList() : null;

    public static Duty DutyMask(IEnumerable<Duty>? duties) => (duties ?? []).Aggregate((Duty)0, (a, d) => a | d);

    public static IEnumerable<DateOnly> Days(DateOnly start, DateOnly end)
    {
        for (var d = start; d <= end; d = d.AddDays(1)) yield return d;
    }

    /// <summary>The public holidays applied to one period (its own list, not the master list).</summary>
    /// <summary>The names of just these people (not the whole hospital's list).</summary>
    public static async Task<Dictionary<Guid, string>> NamesAsync(RotaDbContext db, IEnumerable<Guid?> ids, CancellationToken ct)
    {
        var wanted = ids.OfType<Guid>().Distinct().ToList();
        return await db.People.Where(p => wanted.Contains(p.Id)).ToDictionaryAsync(p => p.Id, p => p.Name, ct);
    }

    public static async Task<Dictionary<DateOnly, string>> HolidaysAsync(RotaDbContext db, Guid periodId, CancellationToken ct) =>
        await db.PeriodDays.Where(d => d.PeriodId == periodId && d.Kind == PeriodDayKind.Holiday)
            .ToDictionaryAsync(d => d.Date, d => d.Name, ct);

    /// <summary>A run's slots as columns (in slot order), one row per date of the run; a day with no shift in a slot is blank.</summary>
    public static (List<string> Columns, List<Rota.Core.Excel.GridDay> Days) SlotGrid(IEnumerable<ShiftAssignment> assignments,
        IReadOnlyDictionary<Guid, string> names, IReadOnlyDictionary<DateOnly, string> holidays)
    {
        var all = assignments.ToList();
        var slots = all.Select(a => a.Slot).Distinct().Order().ToList();
        var days = all.GroupBy(a => a.Date).OrderBy(g => g.Key).Select(g => new Rota.Core.Excel.GridDay(g.Key,
                g.Any(a => a.IsWeekendHoliday) || holidays.ContainsKey(g.Key), holidays.GetValueOrDefault(g.Key),
                slots.Select(s => g.FirstOrDefault(a => a.Slot == s)?.PersonId is { } p ? names.GetValueOrDefault(p) : null).ToList()))
            .ToList();
        return (slots.Select(s => s.Label()).ToList(), days);
    }

    private static readonly JsonSerializerOptions LogJson = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    /// <summary>
    /// Adds an audit entry; the caller saves. <paramref name="before"/> and <paramref name="after"/> are the changed thing's
    /// values (null when it didn't exist before or doesn't after); <paramref name="entityId"/> says which one changed.
    /// </summary>
    public static void Log(RotaDbContext db, HttpContext http, string action, Guid? personId, object? detail,
        object? entityId = null, object? before = null, object? after = null)
    {
        db.ChangeLog.Add(new ChangeLog
        {
            Action = action,
            Entity = action.Split('.')[0],
            EntityId = entityId?.ToString() is { } id ? id[..Math.Min(id.Length, 64)] : null,
            AccountId = http.User.AccountId(),
            PersonId = personId,
            Detail = Json(detail),
            Before = Json(before),
            After = Json(after),
            Ip = http.Connection.RemoteIpAddress?.ToString(),
            UserAgent = http.Request.Headers.UserAgent.ToString() is { Length: > 0 } ua ? ua[..Math.Min(ua.Length, 300)] : null,
        });
    }

    private static string? Json(object? value) => value is null ? null : JsonSerializer.Serialize(value, LogJson);

    public static List<RotaDayDto> ToDays(IEnumerable<ShiftAssignment> assignments, IReadOnlyDictionary<Guid, string> names,
        IReadOnlyDictionary<DateOnly, string> holidays) =>
        assignments.OrderBy(a => a.Date).ThenBy(a => a.Slot)
            .Select(a => new RotaDayDto(
                a.Date, a.IsWeekendHoliday, holidays.GetValueOrDefault(a.Date),
                a.PersonId, a.PersonId is { } id ? names.GetValueOrDefault(id) : null, a.IsManual, Slot: a.Slot))
            .ToList();
}
