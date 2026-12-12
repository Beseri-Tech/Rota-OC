using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.EntityFrameworkCore;
using Rota.Api.Data;

namespace Rota.Api.Auth;

/// <summary>The login cookie: who is signed in, and a per-request check that the account is still allowed in.</summary>
public static class Session
{
    public const string AdminPolicy = "Admin";
    public const string MasterPolicy = "Master";

    /// <summary>Signed in, even with a temporary password (for /me, change-password and logout).</summary>
    public const string SignedInPolicy = "SignedIn";

    private const string AccountIdClaim = "aid";
    private const string PersonIdClaim = "pid";
    private const string StampClaim = "stamp";
    private const string MustChangeClaim = "must_change";
    private const string FacilityIdClaim = "fid";
    private const string RememberClaim = "rm";      // "1" = "Stay signed in on this device" was ticked
    private const string SignedInAtClaim = "since"; // unix seconds of the password sign-in (re-sign-ins keep it)

    /// <summary>Idle time before a session ends. Each request pushes it forward (sliding).</summary>
    public static readonly TimeSpan ShortLifetime = TimeSpan.FromHours(12);
    public static readonly TimeSpan OfficerRememberLifetime = TimeSpan.FromDays(30);
    public static readonly TimeSpan AdminRememberLifetime = TimeSpan.FromDays(7);
    /// <summary>A remembered device must be signed in with the password again after this long, however often it is used.</summary>
    public static readonly TimeSpan RememberHardCap = TimeSpan.FromDays(90);
    private static readonly TimeSpan RenewAfter = TimeSpan.FromMinutes(30);

    private static bool IsRemembered(ClaimsPrincipal? user) => user?.HasClaim(RememberClaim, "1") == true;

    private static TimeSpan Lifetime(ClaimsPrincipal user) =>
        !IsRemembered(user) ? ShortLifetime : user.IsAdmin() ? AdminRememberLifetime : OfficerRememberLifetime;

    public static Guid? AccountId(this ClaimsPrincipal user) => GuidClaim(user, AccountIdClaim);
    public static Guid? PersonId(this ClaimsPrincipal user) => GuidClaim(user, PersonIdClaim);

    /// <summary>The hospital the user works in: their own, or the one a master picked (null = none picked).</summary>
    public static Guid? FacilityId(this ClaimsPrincipal user) => GuidClaim(user, FacilityIdClaim);
    public static bool IsMaster(this ClaimsPrincipal user) => user.IsInRole(nameof(AccountRole.Master));
    public static bool IsAdmin(this ClaimsPrincipal user) =>
        user.IsInRole(nameof(AccountRole.Admin)) || user.IsInRole(nameof(AccountRole.Supervisor)) || user.IsMaster();
    public static bool MustChangePassword(this ClaimsPrincipal user) => user.HasClaim(MustChangeClaim, "1");

    private static Guid? GuidClaim(ClaimsPrincipal user, string type) =>
        Guid.TryParse(user.FindFirstValue(type), out var id) ? id : null;

    /// <summary>
    /// Signs in; <paramref name="facilityId"/> is the hospital a master works in (ignored for everyone else).
    /// <paramref name="remember"/> keeps the login on this device (persistent cookie); null = keep what the current session has.
    /// </summary>
    public static Task SignInAsync(HttpContext http, Person a, Guid? facilityId = null, bool? remember = null)
    {
        bool fresh = remember is not null;   // a real password sign-in, not a re-issue of the current session
        bool keep = remember ?? IsRemembered(http.User);
        long since = fresh || !long.TryParse(http.User.FindFirstValue(SignedInAtClaim), out var prev)
            ? DateTimeOffset.UtcNow.ToUnixTimeSeconds() : prev;
        var claims = new List<Claim>
        {
            new(AccountIdClaim, a.Id.ToString()),
            new(ClaimTypes.Name, a.Email ?? ""),
            new(ClaimTypes.Role, a.Role.ToString()),
            new(StampClaim, a.SecurityStamp),
        };
        // pid: the officer whose leave, shifts and swaps are "mine". Same id as the account; only for people on the rota.
        if (a.OnRota) claims.Add(new(PersonIdClaim, a.Id.ToString()));
        if (a.MustChangePassword) claims.Add(new(MustChangeClaim, "1"));
        if ((a.Role == AccountRole.Master ? facilityId : a.FacilityId) is { } fid) claims.Add(new(FacilityIdClaim, fid.ToString()));

        claims.Add(new(SignedInAtClaim, since.ToString()));
        if (keep) claims.Add(new(RememberClaim, "1"));

        var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);
        var principal = new ClaimsPrincipal(identity);
        var now = DateTimeOffset.UtcNow;
        var props = new AuthenticationProperties { IsPersistent = keep, IssuedUtc = now, ExpiresUtc = ExpiryFor(principal, now) };
        return http.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, principal, props);
    }

    private static DateTimeOffset ExpiryFor(ClaimsPrincipal user, DateTimeOffset now)
    {
        var expires = now + Lifetime(user);
        if (IsRemembered(user) && long.TryParse(user.FindFirstValue(SignedInAtClaim), out var since))
        {
            var cap = DateTimeOffset.FromUnixTimeSeconds(since) + RememberHardCap;
            if (cap < expires) expires = cap;
        }
        return expires;
    }

    /// <summary>
    /// Runs on every request with a cookie: a disabled account, a changed password/role (new stamp) or an officer
    /// marked as Left ends the session straight away.
    /// </summary>
    public static async Task ValidateAsync(CookieValidatePrincipalContext ctx)
    {
        var user = ctx.Principal;
        var id = user?.AccountId();
        string? stamp = user?.FindFirstValue(StampClaim);
        var db = ctx.HttpContext.RequestServices.GetRequiredService<RotaDbContext>();

        bool ok = id is not null && await db.People.IgnoreQueryFilters().AnyAsync(a =>
            a.Id == id && a.Enabled && a.SecurityStamp == stamp && a.Status != OfficerStatus.Left);
        if (!ok)
        {
            ctx.RejectPrincipal();
            await ctx.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return;
        }

        // Sliding expiry per kind of session (12h, or 30/7 days when remembered), capped at 90 days since the password sign-in.
        var now = DateTimeOffset.UtcNow;
        if (IsRemembered(user) && (!long.TryParse(user!.FindFirstValue(SignedInAtClaim), out var since)
            || DateTimeOffset.FromUnixTimeSeconds(since) + RememberHardCap <= now))
        {
            ctx.RejectPrincipal();
            await ctx.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return;
        }
        var props = ctx.Properties;
        if (props.IssuedUtc is { } issued && now - issued > RenewAfter)
        {
            props.IssuedUtc = now;
            props.ExpiresUtc = ExpiryFor(user!, now);
            ctx.ShouldRenew = true;
        }
    }
}
