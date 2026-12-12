using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.Options;

namespace Rota.Api.Endpoints;

/// <summary>
/// For polled reads: a strong ETag from the serialized 200 body, <c>304</c> when the client's If-None-Match matches, and
/// <c>Cache-Control: private, no-cache</c> so shared caches (Cloudflare) never keep personal data. Other results pass through.
/// </summary>
public sealed class ETagFilter : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext ctx, EndpointFilterDelegate next)
    {
        var result = await next(ctx);
        object? value;
        switch (result)
        {
            case IStatusCodeHttpResult { StatusCode: not StatusCodes.Status200OK }: return result;
            case IValueHttpResult v: value = v.Value; break;
            case IResult: return result;
            default: value = result; break;
        }

        var http = ctx.HttpContext;
        var options = http.RequestServices.GetRequiredService<IOptions<JsonOptions>>().Value.SerializerOptions;
        string etag = "\"" + Convert.ToBase64String(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(value, options)))
            .TrimEnd('=').Replace('+', '-').Replace('/', '_') + "\"";

        http.Response.Headers.CacheControl = "private, no-cache";
        http.Response.Headers.ETag = etag;
        var sent = http.Request.Headers.IfNoneMatch.ToString();
        if (sent.Split(',', StringSplitOptions.TrimEntries).Any(t => t == "*" || (t.StartsWith("W/") ? t[2..] : t) == etag))
            return Results.StatusCode(StatusCodes.Status304NotModified);
        return result;
    }
}
