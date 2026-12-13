using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Rota.Api.Data;

namespace Rota.Api.Services;

/// <summary>
/// Announces new notifications on the phones, straight to Google (FCM, Android) and Apple (APNs, iPhone) with no relay in
/// between, using the notice's own title and body. A PostgreSQL trigger NOTIFYs on every insert, so the worker wakes at once;
/// the fallback timer only catches a missed wake-up. A run takes a batch, reads devices and unread counts in one query each,
/// sends in parallel, and saves once. A notice whose every send failed transiently stays unpushed and is retried.
/// </summary>
public sealed class PushSender(IServiceScopeFactory scopes, IHttpClientFactory http, IConfiguration config, ILogger<PushSender> log) : BackgroundService
{
    public const string FcmClientName = "fcm";
    public const string OAuthClientName = "fcm-oauth";
    public const string ApnsClientName = "apns";

    private const int BatchSize = 500;
    /// <summary>Flood cap: more than this many notices at once for one person is a flood on a lock screen; the rest stay in the Inbox only.</summary>
    private const int MaxPerPerson = 5;

    /// <summary>The kinds pushed to phones, with the notice's own title and body (who, which dates, any note or reason).</summary>
    private static readonly HashSet<string> Pushed =
    [
        Notifier.SwapRequest, Notifier.SwapAccepted, Notifier.SwapDeclined, Notifier.SwapCancelled, Notifier.Review,
        Notifier.Published, Notifier.Locked, Notifier.ShiftChanged, Notifier.PeriodOpen, Notifier.ConfirmedLeave, Notifier.Points,
    ];

    private enum Outcome { Ok, Gone, Transient, Failed, Skipped }

    private readonly Lazy<FcmAuth?> fcm = new(() => FcmAuth.TryCreate(config["Push:Fcm:ServiceAccountJson"], log));
    private readonly Lazy<ApnsAuth?> apns = new(() => ApnsAuth.TryCreate(config, log));
    private readonly HashSet<string> warned = [];
    /// <summary>Sends in flight at once (Push:MaxConcurrent): about 5 x this many pushes a second.</summary>
    private readonly int maxConcurrent = Math.Clamp(config.GetValue("Push:MaxConcurrent", 100), 1, 1000);

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        if (!config.GetValue("Push:Enabled", true)) return;
        var fallback = TimeSpan.FromSeconds(Math.Max(1, config.GetValue("Push:FallbackSeconds", 30)));
        string cs = config.GetConnectionString("Rota") ?? throw new InvalidOperationException("ConnectionStrings:Rota is not configured.");
        while (!ct.IsCancellationRequested)
        {
            try
            {
                await using var conn = new NpgsqlConnection(cs);   // one connection that only LISTENs
                await conn.OpenAsync(ct);
                await using (var cmd = new NpgsqlCommand("LISTEN push", conn)) await cmd.ExecuteNonQueryAsync(ct);
                while (true)
                {
                    bool more;
                    do
                    {
                        more = false;
                        try { more = await RunOnceAsync(ct); }
                        catch (Exception e) when (e is not OperationCanceledException) { log.LogError(e, "Push run failed; trying again."); }
                    } while (more);
                    await conn.WaitAsync(fallback, ct);   // returns on a NOTIFY or when the fallback time is up
                }
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { return; }
            catch (Exception e)
            {
                log.LogWarning(e, "Push listener connection lost; reconnecting.");
                try { await Task.Delay(TimeSpan.FromSeconds(3), ct); } catch (OperationCanceledException) { return; }
            }
        }
    }

    /// <summary>
    /// One pass over the unpushed notifications (public so tests can drive it). Returns true when the batch was full and
    /// moved on, so the caller runs again at once.
    /// </summary>
    public async Task<bool> RunOnceAsync(CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<RotaDbContext>();
        var rows = await db.Notifications.Where(n => n.PushedAt == null).OrderBy(n => n.Id).Take(BatchSize).ToListAsync(ct);
        if (rows.Count == 0) return false;

        var now = DateTimeOffset.UtcNow;
        var pending = new List<Notification>();   // rows still to decide below
        foreach (var n in rows) { if (Pushed.Contains(n.Kind)) pending.Add(n); else n.PushedAt = now; }

        var accounts = pending.Select(n => n.AccountId).Distinct().ToList();
        var devices = (await db.Devices.Where(d => accounts.Contains(d.AccountId) && d.PushToken != null).ToListAsync(ct))
            .ToLookup(d => d.AccountId);
        var unread = await db.Notifications.Where(n => accounts.Contains(n.AccountId) && n.ReadAt == null)
            .GroupBy(n => n.AccountId).Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(g => g.Key, g => g.Count, ct);

        var sends = new List<(Device Device, Notification Notice, int Unread)>();
        foreach (var byAccount in pending.GroupBy(n => n.AccountId))
        {
            foreach (var n in byAccount) n.PushedAt = now;   // decided; a transient failure below undoes it
            int count = unread.GetValueOrDefault(byAccount.Key);
            foreach (var n in byAccount.OrderByDescending(n => n.Id).Take(MaxPerPerson))
                foreach (var d in devices[byAccount.Key]) sends.Add((d, n, count));
        }

        using var gate = new SemaphoreSlim(maxConcurrent);
        var outcomes = await Task.WhenAll(sends.Select(async s =>
        {
            await gate.WaitAsync(ct);
            try { return await SendAsync(s.Device, s.Notice, s.Unread, ct); }
            finally { gate.Release(); }
        }));

        for (int i = 0; i < sends.Count; i++)
            if (outcomes[i] == Outcome.Gone) sends[i].Device.PushToken = null;
        foreach (var byNotice in sends.Select((s, i) => (s.Notice, Outcome: outcomes[i])).Where(x => x.Outcome != Outcome.Skipped).GroupBy(x => x.Notice))
            if (byNotice.All(x => x.Outcome == Outcome.Transient)) byNotice.Key.PushedAt = null;

        await db.SaveChangesAsync(ct);
        // ponytail: a full batch stuck on transient failures sits at the head of the queue until the fallback timer; no per-row back-off.
        return rows.Count == BatchSize && rows.Any(n => n.PushedAt != null);
    }

    private async Task<Outcome> SendAsync(Device d, Notification n, int unread, CancellationToken ct)
    {
        try
        {
            switch (d.Platform)
            {
                case "android":
                    if (fcm.Value is { } f) return await SendFcmAsync(f, d.PushToken!, n, ct);
                    WarnOnce("fcm", "Push:Fcm:ServiceAccountJson is not set (or invalid); Android phones get no push.");
                    return Outcome.Skipped;
                case "ios":
                    if (apns.Value is { } a) return await SendApnsAsync(a, d.PushToken!, n, unread, ct);
                    WarnOnce("apns", "Push:Apns:* is not set (or invalid); iPhones get no push.");
                    return Outcome.Skipped;
                default: return Outcome.Skipped;
            }
        }
        catch (Exception e) when (e is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            log.LogWarning(e, "Push to a {Platform} phone failed; will retry.", d.Platform);
            return Outcome.Transient;
        }
    }

    private void WarnOnce(string key, string message)
    {
        lock (warned) { if (!warned.Add(key)) return; }
        log.LogWarning("{Message}", message);
    }

    private static string DataJson(Notification n) => JsonSerializer.Serialize(new { notificationId = n.Id, kind = n.Kind, link = n.Link });

    // ---- FCM (Android) ----

    /// <summary>
    /// The format Expo's own push service sends, which expo-notifications reads (matched to
    /// expo-notifications/android/.../notifications/NotificationSerializer.java, model/NotificationData.kt and
    /// model/triggers/FirebaseNotificationTrigger.kt): a "notification" block (shown by the system when the app is closed,
    /// high priority, channel "default") plus data.body = the JSON string that becomes content.data on a tap, data.message
    /// and data.title as the same text, data.channelId for the channel.
    /// </summary>
    private async Task<Outcome> SendFcmAsync(FcmAuth f, string token, Notification n, CancellationToken ct)
    {
        string access = await f.AccessTokenAsync(http, ct);
        string body = n.Body ?? "";
        var message = new
        {
            message = new
            {
                token,
                notification = new { title = n.Title, body },
                data = new Dictionary<string, string> { ["title"] = n.Title, ["message"] = body, ["body"] = DataJson(n), ["channelId"] = "default" },
                android = new { priority = "HIGH", notification = new { channel_id = "default", sound = "default" } },
            },
        };
        using var req = new HttpRequestMessage(HttpMethod.Post, $"https://fcm.googleapis.com/v1/projects/{f.ProjectId}/messages:send")
        {
            Content = new StringContent(JsonSerializer.Serialize(message), Encoding.UTF8, "application/json"),
            Version = HttpVersion.Version20, VersionPolicy = HttpVersionPolicy.RequestVersionOrLower,
        };
        req.Headers.Authorization = new("Bearer", access);
        using var res = await http.CreateClient(FcmClientName).SendAsync(req, ct);
        if (res.IsSuccessStatusCode) return Outcome.Ok;

        string text = await res.Content.ReadAsStringAsync(ct);
        string? status = null, msg = null;
        try
        {
            var err = JsonDocument.Parse(text).RootElement.GetProperty("error");
            status = err.TryGetProperty("status", out var s) ? s.GetString() : null;
            // Google's real answer for a dead token is 404 NOT_FOUND with details[].errorCode = UNREGISTERED.
            if (err.TryGetProperty("details", out var det) && det.ValueKind == JsonValueKind.Array)
                foreach (var x in det.EnumerateArray())
                    if (x.TryGetProperty("errorCode", out var ec) && ec.GetString() == "UNREGISTERED") status = "UNREGISTERED";
            msg = err.TryGetProperty("message", out var m) ? m.GetString() : null;
        }
        catch (Exception e) when (e is JsonException or KeyNotFoundException or InvalidOperationException) { }

        if (res.StatusCode == HttpStatusCode.NotFound || status == "UNREGISTERED") return Outcome.Gone;
        if (status == "INVALID_ARGUMENT" && msg?.Contains("token", StringComparison.OrdinalIgnoreCase) == true) return Outcome.Gone;
        if (res.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden) f.Forget();   // fetch a new access token next time
        if (res.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden or HttpStatusCode.TooManyRequests || (int)res.StatusCode >= 500)
        {
            log.LogWarning("FCM answered {Status} {Error}; will retry.", (int)res.StatusCode, status);
            return Outcome.Transient;
        }
        log.LogWarning("FCM refused a push: {Status} {Error} {Message}", (int)res.StatusCode, status, msg);
        return Outcome.Failed;
    }

    /// <summary>Gets and caches the Google OAuth access token for a service account (JWT bearer grant, signed with RS256 by hand).</summary>
    private sealed class FcmAuth(string projectId, string email, RSA key, string tokenUri)
    {
        public string ProjectId { get; } = projectId;
        private readonly SemaphoreSlim gate = new(1, 1);
        private string? access;
        private DateTimeOffset expires;

        public static FcmAuth? TryCreate(string? json, ILogger log)
        {
            if (string.IsNullOrWhiteSpace(json)) return null;
            try
            {
                var j = JsonDocument.Parse(json).RootElement;
                var rsa = RSA.Create();
                rsa.ImportFromPem(j.GetProperty("private_key").GetString());
                return new(j.GetProperty("project_id").GetString()!, j.GetProperty("client_email").GetString()!, rsa,
                    j.TryGetProperty("token_uri", out var u) && u.GetString() is { Length: > 0 } tu ? tu : "https://oauth2.googleapis.com/token");
            }
            catch (Exception e) { log.LogError(e, "Push:Fcm:ServiceAccountJson could not be read."); return null; }
        }

        public void Forget() { lock (gate) expires = DateTimeOffset.MinValue; }

        public async Task<string> AccessTokenAsync(IHttpClientFactory http, CancellationToken ct)
        {
            await gate.WaitAsync(ct);
            try
            {
                if (access is not null && DateTimeOffset.UtcNow < expires - TimeSpan.FromMinutes(5)) return access;
                long iat = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
                string head = B64(Encoding.UTF8.GetBytes("""{"alg":"RS256","typ":"JWT"}"""));
                string claims = B64(JsonSerializer.SerializeToUtf8Bytes(new
                {
                    iss = email, scope = "https://www.googleapis.com/auth/firebase.messaging", aud = tokenUri, iat, exp = iat + 3600,
                }));
                string jwt = $"{head}.{claims}.{B64(key.SignData(Encoding.ASCII.GetBytes($"{head}.{claims}"), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1))}";
                using var req = new HttpRequestMessage(HttpMethod.Post, tokenUri)
                {
                    Content = new FormUrlEncodedContent(new Dictionary<string, string>
                    {
                        ["grant_type"] = "urn:ietf:params:oauth:grant-type:jwt-bearer", ["assertion"] = jwt,
                    }),
                };
                using var res = await http.CreateClient(OAuthClientName).SendAsync(req, ct);
                res.EnsureSuccessStatusCode();
                var j = JsonDocument.Parse(await res.Content.ReadAsStringAsync(ct)).RootElement;
                access = j.GetProperty("access_token").GetString()!;
                expires = DateTimeOffset.UtcNow.AddSeconds(j.TryGetProperty("expires_in", out var e) ? e.GetInt32() : 3600);
                return access;
            }
            finally { gate.Release(); }
        }
    }

    // ---- APNs (iPhone) ----

    /// <summary>
    /// The format Expo's own push service sends, matched to expo-notifications/ios/ExpoNotifications/Notifications/
    /// NotificationRecords.swift (serializedNotificationData: for a remote notice content.data = userInfo["body"]): a normal
    /// aps alert with sound and badge, and a custom top-level "body" object that becomes content.data on a tap.
    /// </summary>
    private async Task<Outcome> SendApnsAsync(ApnsAuth a, string token, Notification n, int unread, CancellationToken ct)
    {
        var payload = new
        {
            aps = new { alert = new { title = n.Title, body = n.Body ?? "" }, sound = "default", badge = unread },
            body = new { notificationId = n.Id, kind = n.Kind, link = n.Link },
        };
        using var req = new HttpRequestMessage(HttpMethod.Post, $"https://{a.Host}/3/device/{token}")
        {
            Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json"),
            Version = HttpVersion.Version20, VersionPolicy = HttpVersionPolicy.RequestVersionExact,
        };
        req.Headers.TryAddWithoutValidation("authorization", "bearer " + a.Jwt());
        req.Headers.TryAddWithoutValidation("apns-topic", a.BundleId);
        req.Headers.TryAddWithoutValidation("apns-push-type", "alert");
        req.Headers.TryAddWithoutValidation("apns-priority", "10");
        using var res = await http.CreateClient(ApnsClientName).SendAsync(req, ct);
        if (res.IsSuccessStatusCode) return Outcome.Ok;

        string? reason = null;
        try { reason = JsonDocument.Parse(await res.Content.ReadAsStringAsync(ct)).RootElement.GetProperty("reason").GetString(); }
        catch (Exception e) when (e is JsonException or KeyNotFoundException or InvalidOperationException) { }

        if (res.StatusCode == HttpStatusCode.Gone || (res.StatusCode == HttpStatusCode.BadRequest && reason is "BadDeviceToken" or "Unregistered" or "DeviceTokenNotForTopic"))
            return Outcome.Gone;
        if (res.StatusCode == HttpStatusCode.Forbidden) a.Forget();   // expired or bad provider token: sign a new one next time
        if (res.StatusCode is HttpStatusCode.Forbidden or HttpStatusCode.TooManyRequests || (int)res.StatusCode >= 500)
        {
            log.LogWarning("APNs answered {Status} {Reason}; will retry.", (int)res.StatusCode, reason);
            return Outcome.Transient;
        }
        log.LogWarning("APNs refused a push: {Status} {Reason}", (int)res.StatusCode, reason);
        return Outcome.Failed;
    }

    /// <summary>The APNs provider token (ES256 JWT), reused for about 50 minutes (Apple wants it refreshed within the hour).</summary>
    private sealed class ApnsAuth(string keyId, string teamId, string bundleId, ECDsa key, string host)
    {
        public string BundleId { get; } = bundleId;
        public string Host { get; } = host;
        private string? jwt;
        private DateTimeOffset made;

        public static ApnsAuth? TryCreate(IConfiguration c, ILogger log)
        {
            string? keyId = c["Push:Apns:KeyId"], team = c["Push:Apns:TeamId"], bundle = c["Push:Apns:BundleId"], pem = c["Push:Apns:Key"];
            if (string.IsNullOrWhiteSpace(keyId) || string.IsNullOrWhiteSpace(team) || string.IsNullOrWhiteSpace(bundle) || string.IsNullOrWhiteSpace(pem)) return null;
            try
            {
                var ec = ECDsa.Create();
                ec.ImportFromPem(pem.Replace("\\n", "\n"));   // an env var often carries the newlines as \n
                // ponytail: dev builds have sandbox tokens, preview/production builds have production tokens; one API serving both needs a per-device environment later.
                return new(keyId, team, bundle, ec, c.GetValue("Push:Apns:Sandbox", false) ? "api.sandbox.push.apple.com" : "api.push.apple.com");
            }
            catch (Exception e) { log.LogError(e, "Push:Apns:Key could not be read."); return null; }
        }

        public void Forget() { lock (this) jwt = null; }

        public string Jwt()
        {
            lock (this)
            {
                if (jwt is not null && DateTimeOffset.UtcNow - made < TimeSpan.FromMinutes(50)) return jwt;
                made = DateTimeOffset.UtcNow;
                string head = B64(JsonSerializer.SerializeToUtf8Bytes(new { alg = "ES256", kid = keyId }));
                string claims = B64(JsonSerializer.SerializeToUtf8Bytes(new { iss = teamId, iat = made.ToUnixTimeSeconds() }));
                // ECDsa signs as r||s, the form a JWT wants.
                return jwt = $"{head}.{claims}.{B64(key.SignData(Encoding.ASCII.GetBytes($"{head}.{claims}"), HashAlgorithmName.SHA256))}";
            }
        }
    }

    private static string B64(byte[] b) => Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
