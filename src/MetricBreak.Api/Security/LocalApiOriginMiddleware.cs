using Microsoft.Extensions.Primitives;

namespace MetricBreak.Api.Security;

internal sealed class LocalApiOriginMiddleware(
    RequestDelegate next,
    ILogger<LocalApiOriginMiddleware> logger)
{
    public async Task InvokeAsync(HttpContext context)
    {
        var origins = context.Request.Headers["Origin"];
        if (context.Request.Path.StartsWithSegments("/api")
            && origins.Count != 0
            && !IsAllowedOrigin(origins, context.Request.Host))
        {
            logger.LogWarning("Rejected cross-host API request from origin {Origin}.", origins.ToString());
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(new
            {
                ErrorCode = "CrossOriginRequestRejected",
                Error = "Cross-host API requests are not allowed.",
            });
            return;
        }

        await next(context);
    }

    private static bool IsAllowedOrigin(StringValues origins, HostString requestHost)
    {
        if (origins.Count != 1
            || !Uri.TryCreate(origins[0], UriKind.Absolute, out var origin))
        {
            return false;
        }

        return origin.Scheme is "http" or "https"
            && string.IsNullOrEmpty(origin.UserInfo)
            && origin.AbsolutePath == "/"
            && string.IsNullOrEmpty(origin.Query)
            && string.IsNullOrEmpty(origin.Fragment)
            && string.Equals(origin.Host, requestHost.Host, StringComparison.OrdinalIgnoreCase);
    }
}
