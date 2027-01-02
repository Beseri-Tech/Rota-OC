using Microsoft.EntityFrameworkCore;
using Rota.Api.Data;

namespace Rota.Api.Services;

/// <summary>
/// Adds in-app notifications (and, where marked, outbox emails) to the current DbContext, so they are saved
/// together with the change they describe: a failed request never notifies about something that didn't happen.
/// </summary>
public sealed class Notifier
{
    public const string Review = "review", SwapRequest = "swap-request", SwapAccepted = "swap-accepted",
        SwapDeclined = "swap-declined", SwapCancelled = "swap-cancelled", ShiftChanged = "shift-changed",
        Published = "published", PeriodOpen = "period-open", Points = "points",
        Feedback = "feedback", ConfirmedLeave = "confirmed-leave", Locked = "locked";

    private readonly RotaDbContext _db;
    private readonly Mailer _mailer;
    private readonly IHttpContextAccessor _http;

    public Notifier(RotaDbContext db, Mailer mailer, IHttpContextAccessor http) => (_db, _mailer, _http) = (db, mailer, http);

    /// <summary>People who can't sign in (no email, never invited, disabled) are skipped. emailBody, when given, replaces the
    /// short body (written for a push) in the email.</summary>
    public async Task ToPeopleAsync(IEnumerable<Guid> personIds, string kind, string title, string? body, string? link, bool email,
        CancellationToken ct, string? emailBody = null)
    {
        var ids = personIds.Distinct().ToList();
        if (ids.Count == 0) return;
        var accounts = await CanSignIn(_db.People).Where(a => ids.Contains(a.Id)).ToListAsync(ct);
        Add(accounts, kind, title, body, link, email, emailBody);
    }

    /// <summary>Everyone on call on one duty's rota (a period's people).</summary>
    public async Task ToOnCallOfficersAsync(Duty duty, string kind, string title, string? body, string? link, bool email, CancellationToken ct,
        IReadOnlyCollection<Guid>? except = null, Guid? facilityId = null, string? emailBody = null)
    {
        // facilityId is for background work, which has no signed-in hospital to scope the query by.
        var accounts = await CanSignIn(_db.Pool(duty)).Where(a => a.Status == OfficerStatus.OnCall && (facilityId == null || a.FacilityId == facilityId))
            .ToListAsync(ct);
        if (except is { Count: > 0 }) accounts = accounts.Where(a => !except.Contains(a.Id)).ToList();
        Add(accounts, kind, title, body, link, email, emailBody);
    }

    public async Task ToAdminsAsync(string kind, string title, string? body, string? link, CancellationToken ct)
    {
        // This hospital's supervisors and the admins who run the sender's rota, whatever rota they are on call for themselves
        // (so not the query filter, which hides people on other rotas). Masters belong to no hospital.
        var accounts = await CanSignIn(_db.People.IgnoreQueryFilters())
            .Where(a => (_db.FacilityId == null || a.FacilityId == _db.FacilityId) &&
                        (a.Role == AccountRole.Supervisor || a.Role == AccountRole.Master ||
                         (a.Role == AccountRole.Admin &&
                          (((int)a.ManagesDuties & _db.DutyBits) != 0 || (a.OnRota && ((int)a.Duty & _db.DutyBits) != 0)))))
            .ToListAsync(ct);
        Add(accounts, kind, title, body, link, email: false);
    }

    public async Task ToMastersAsync(string kind, string title, string? body, string? link, CancellationToken ct)
    {
        var accounts = await CanSignIn(_db.People.IgnoreQueryFilters()).Where(a => a.Role == AccountRole.Master).ToListAsync(ct);
        Add(accounts, kind, title, body, link, email: false);
    }

    /// <summary>Someone acted on what these notices asked (replied to the swap, entered their leave): mark them read,
    /// wherever the action was taken (Home card, website, Inbox). Matched by the link that names the item.</summary>
    public static Task MarkReadAsync(RotaDbContext db, Guid accountId, string link, string kind, CancellationToken ct) =>
        db.Notifications.Where(n => n.AccountId == accountId && n.Link == link && n.Kind == kind && n.ReadAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(n => n.ReadAt, DateTimeOffset.UtcNow), ct);

    /// <summary>The link of a swap request notice: the page plus the swap, so the notice can be found again.</summary>
    public static string SwapLink(Guid swapId) => $"/my-oncall?swap={swapId}";

    private static IQueryable<Person> CanSignIn(IQueryable<Person> q) =>
        q.Where(a => a.Enabled && a.Email != null && a.PasswordHash != null && a.Status != OfficerStatus.Left);

    private void Add(List<Person> accounts, string kind, string title, string? body, string? link, bool email, string? emailBody = null)
    {
        foreach (var a in accounts)
        {
            _db.Notifications.Add(new Notification { AccountId = a.Id, Kind = kind, Title = title, Body = body, Link = link });
            string baseUrl = _mailer.BaseUrl(_http.HttpContext);
            if (email && _mailer.CanSend(_db))
                _mailer.Enqueue(_db, a.Email!, new EmailContent(
                    Subject: title,
                    Heading: title,
                    Paragraphs: (emailBody ?? body ?? "").Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries),
                    ButtonText: baseUrl.Length > 0 ? "Open On-Call Rota" : null,
                    ButtonUrl: baseUrl.Length > 0 ? $"{baseUrl}{link ?? "/home"}" : null), _http.HttpContext);
        }
    }
}
