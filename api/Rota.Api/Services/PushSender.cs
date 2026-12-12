using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Rota.Api.Data;

namespace Rota.Api.Services;

/// <summary>
/// Announces new notifications on the phones through the Expo Push API. The text is generic per kind, never the
/// notification's own title/body, so nothing sensitive reaches a lock screen. A failed request leaves the rows for the next run.
/// </summary>
public sealed class PushSender(IServiceScopeFactory scopes, IHttpClientFactory http, IConfiguration config, ILogger<PushSender> log) : BackgroundService
{
    public const string ClientName = "expo-push";
    private const string Url = "https://exp.host/--/api/v2/push/send";

    private static readonly Dictionary<string, (string Title, string Body)> Texts = new()
    {
        [Notifier.SwapRequest] = ("New swap request", "Open Rota-OC to respond."),
        [Notifier.SwapAccepted] = ("Swap update", "A swap you asked for has an answer."),
        [Notifier.SwapDeclined] = ("Swap update", "A swap you asked for has an answer."),
        [Notifier.SwapCancelled] = ("Swap update", "A swap request was withdrawn."),
        [Notifier.Review] = ("Rota in review", "A rota is ready for you to check."),
        [Notifier.Locked] = ("Leave entry closed", "Leave entry has closed for a period."),
        [Notifier.Points] = ("Leave points", "Your leave points have changed."),
        [Notifier.Published] = ("Rota published", "The new rota is out."),
        [Notifier.ShiftChanged] = ("On-call change", "Your on-call dates have changed."),
        [Notifier.PeriodOpen] = ("Leave entry", "Leave entry has an update."),
        [Notifier.ConfirmedLeave] = ("Leave update", "Your leave request has an update."),
    };

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!config.GetValue("Push:Enabled", true)) return;
        var every = TimeSpan.FromSeconds(Math.Max(1, config.GetValue("Push:IntervalSeconds", 5)));
        while (!stoppingToken.IsCancellationRequested)
        {
            try { await RunOnceAsync(stoppingToken); }
            catch (Exception e) when (e is not OperationCanceledException) { log.LogError(e, "Push run failed; trying again."); }
            try { await Task.Delay(every, stoppingToken); }
            catch (OperationCanceledException) { return; }
        }
    }

    private const int MaxPerRequest = 100;   // Expo push API limit per request

    /// <summary>One pass over the unpushed notifications (public so tests can drive it).</summary>
    public async Task RunOnceAsync(CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<RotaDbContext>();
        var rows = await db.Notifications.Where(n => n.PushedAt == null).OrderBy(n => n.Id).Take(500).ToListAsync(ct);
        if (rows.Count == 0) return;

        var now = DateTimeOffset.UtcNow;
        foreach (var n in rows.Where(n => !Texts.ContainsKey(n.Kind))) n.PushedAt = now;

        foreach (var byAccount in rows.Where(n => Texts.ContainsKey(n.Kind)).GroupBy(n => n.AccountId))
        {
            var devices = await db.Devices.Where(d => d.AccountId == byAccount.Key && d.PushToken != null).ToListAsync(ct);
            if (devices.Count == 0) { foreach (var n in byAccount) n.PushedAt = now; continue; }

            int unread = await db.Notifications.CountAsync(n => n.AccountId == byAccount.Key && n.ReadAt == null, ct);
            // Expo takes at most 100 messages per request. A backlog bigger than that is a flood nobody wants on a lock screen:
            // push only the newest that fit and mark the rest pushed below (they are still in the Inbox).
            var sendable = byAccount.OrderByDescending(n => n.Id).Take(Math.Max(1, MaxPerRequest / devices.Count)).ToList();
            var messages = (from n in sendable
                            from d in devices
                            select (Device: d, Message: new
                            {
                                to = d.PushToken,
                                title = Texts[n.Kind].Title,
                                body = Texts[n.Kind].Body,
                                sound = "default",
                                badge = unread,
                                data = new { notificationId = n.Id, kind = n.Kind, link = n.Link },
                            })).ToList();

            try
            {
                using var req = new HttpRequestMessage(HttpMethod.Post, Url) { Content = JsonContent.Create(messages.Select(m => m.Message)) };
                if (config["Push:ExpoAccessToken"] is { Length: > 0 } token) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                using var res = await http.CreateClient(ClientName).SendAsync(req, ct);
                res.EnsureSuccessStatusCode();
                var tickets = (await res.Content.ReadFromJsonAsync<JsonElement>(ct)).TryGetProperty("data", out var d0) ? d0 : default;
                for (int i = 0; tickets.ValueKind == JsonValueKind.Array && i < messages.Count && i < tickets.GetArrayLength(); i++)
                {
                    var t = tickets[i];
                    if (t.TryGetProperty("status", out var st) && st.GetString() == "ok") continue;
                    string? error = t.TryGetProperty("details", out var det) && det.TryGetProperty("error", out var er) ? er.GetString() : null;
                    if (error == "DeviceNotRegistered") messages[i].Device.PushToken = null;
                    else log.LogWarning("Expo push ticket error: {Error}", error ?? t.ToString());
                }
                foreach (var n in byAccount) n.PushedAt = now;
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                log.LogWarning(e, "Expo push request failed; will retry.");
            }
        }
        await db.SaveChangesAsync(ct);
    }
}
