using Microsoft.EntityFrameworkCore;
using Rota.Api.Auth;
using Rota.Api.Data;

namespace Rota.Api.Endpoints;

/// <summary>The signed-in phone's own settings (bearer sign-in only).</summary>
public static class DeviceEndpoints
{
    public const int MaxTokenLength = 200;

    public static void MapDeviceEndpoints(this IEndpointRouteBuilder app)
    {
        // Body { "token": "ExponentPushToken[...]" } sets it, { "token": null } clears it. A cookie session has no device: 404.
        app.MapPut("/api/devices/me/push-token", async (PushTokenRequest body, RotaDbContext db, HttpContext http, CancellationToken ct) =>
        {
            if (http.User.DeviceId() is not { } did) return Results.NotFound();
            string? token = body.Token?.Trim();
            if (token is not null && !IsExpoToken(token))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["token"] = ["Not an Expo push token."] });

            if (token is not null)   // a token belongs to one phone
                await db.Devices.Where(d => d.PushToken == token && d.Id != did).ExecuteUpdateAsync(s => s.SetProperty(d => d.PushToken, (string?)null), ct);
            int n = await db.Devices.Where(d => d.Id == did).ExecuteUpdateAsync(s => s.SetProperty(d => d.PushToken, token), ct);
            return n == 0 ? Results.NotFound() : Results.NoContent();
        });
    }

    private static bool IsExpoToken(string t) => t.Length <= MaxTokenLength && t.EndsWith(']') &&
        (t.StartsWith("ExponentPushToken[", StringComparison.Ordinal) || t.StartsWith("ExpoPushToken[", StringComparison.Ordinal)) &&
        t.IndexOf('[') < t.Length - 2;
}

public sealed record PushTokenRequest(string? Token);
