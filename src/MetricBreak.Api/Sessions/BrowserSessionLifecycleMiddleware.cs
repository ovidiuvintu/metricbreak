using MetricBreak.Api.Investigations;

namespace MetricBreak.Api.Sessions;

/// <summary>
/// Session requests pin the entry until response completion, including scans
/// which deliberately read immutable telemetry outside the session lock.
/// </summary>
internal sealed class BrowserSessionLifecycleMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext context, ReplaySessionManager sessions)
    {
        using var request = context.Request.Path.StartsWithSegments("/api/sessions", out var suffix)
            && TryReadId(suffix.Value, out var sessionId)
            ? sessions.BeginSessionRequest(sessionId) : null;
        await next(context);
    }

    private static bool TryReadId(string? suffix, out Guid id)
    {
        var segment = suffix?.Split('/', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault();
        return Guid.TryParse(segment, out id);
    }
}

/// <summary>
/// Opt in before the response is sent, even if the browser disconnects before
/// it receives the new ID. Existing API clients remain explicit-close clients.
/// </summary>
internal static class BrowserSessionCreation
{
    internal const string HeaderName = "X-MetricBreak-Browser-Session";

    internal static RouteHandlerBuilder TrackBrowserSessionCreation(this RouteHandlerBuilder builder) =>
        builder.AddEndpointFilter(async (context, next) =>
        {
            var result = await next(context);
            if (context.HttpContext.Request.Headers[HeaderName] == "1"
                && result is IStatusCodeHttpResult { StatusCode: StatusCodes.Status201Created }
                && result is IValueHttpResult value)
            {
                var id = value.Value switch
                {
                    CreateSessionResponse created => created.SessionId,
                    OpenInvestigationResponse opened => opened.SessionId,
                    _ => Guid.Empty
                };
                if (id != Guid.Empty)
                    context.HttpContext.RequestServices.GetRequiredService<ReplaySessionManager>().RenewBrowserLease(id);
            }
            return result;
        });
}
