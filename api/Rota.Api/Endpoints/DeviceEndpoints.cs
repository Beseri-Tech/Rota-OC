using Microsoft.EntityFrameworkCore;
using Rota.Api.Auth;
using Rota.Api.Data;

namespace Rota.Api.Endpoints;

/// <summary>The signed-in phone's own settings (bearer sign-in only).</summary>
public static class DeviceEndpoints
{
    public const int MaxTokenLength = 4096;

    public static void MapDeviceEndpoints(this IEndpointRouteBuilder app)
    {
        // Body { "token": "..." } sets the phone's own push token (FCM on Android, APNs on iPhone), { "token": null } clears it.
        // A cookie session has no device: 404.
        app.MapPut("/api/devices/me/push-token", async (PushTokenRequest body, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            if (http.User.DeviceId() is not { } did) return Results.NotFound();
            string? token = body.Token?.Trim();
            if (token is not null)
            {
                string? platform = await db.Devices.Where(d => d.Id == did).Select(d => d.Platform).SingleOrDefaultAsync(ct);
                if (platform is null) return Results.NotFound();
                if (!IsValidToken(platform, token))
                    return Results.ValidationProblem(new Dictionary<string, string[]> { ["token"] = ["Not a push token for this phone."] });
                // a token belongs to one phone
                await db.Devices.Where(d => d.PushToken == token && d.Id != did).ExecuteUpdateAsync(s => s.SetProperty(d => d.PushToken, (string?)null), ct);
            }
            int n = await db.Devices.Where(d => d.Id == did).ExecuteUpdateAsync(s => s.SetProperty(d => d.PushToken, token), ct);
            return n == 0 ? Results.NotFound() : Results.NoContent();
        });
    }

    private static readonly System.Text.RegularExpressions.Regex Fcm = new(@"^[A-Za-z0-9_:\-]{1,4096}$");
    private static readonly System.Text.RegularExpressions.Regex Apns = new("^[0-9A-Fa-f]{64,200}$");

    /// <summary>android: an FCM registration token; ios: an APNs device token (hex).</summary>
    public static bool IsValidToken(string platform, string t) => platform switch
    {
        "android" => Fcm.IsMatch(t),
        "ios" => Apns.IsMatch(t),
        _ => false,
    };
}

public sealed record PushTokenRequest(string? Token);
