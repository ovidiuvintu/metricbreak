namespace MetricBreak.Api.Workspaces;

// Requests normally run concurrently. Destructive workspace operations require exclusive access.
internal sealed class WorkspaceResetMiddleware(RequestDelegate next)
{
    private readonly object _gate = new();
    private int _activeRequests;
    private bool _resetting;

    public async Task InvokeAsync(HttpContext context)
    {
        if (!context.Request.Path.StartsWithSegments("/api"))
        {
            await next(context);
            return;
        }

        var path = context.Request.Path.Value?.TrimEnd('/');
        var reset = HttpMethods.IsPost(context.Request.Method) &&
            (string.Equals(path, WorkspaceReset.Route, StringComparison.OrdinalIgnoreCase) ||
             IsProjectDeletion(path));
        if (!TryEnter(reset))
        {
            context.Response.StatusCode = StatusCodes.Status409Conflict;
            await context.Response.WriteAsJsonAsync(new
            {
                ErrorCode = "WorkspaceBusy",
                Error = "The workspace is busy. Wait for the current operation to finish, then retry.",
            });
            return;
        }

        try
        {
            await next(context);
        }
        finally
        {
            lock (_gate)
            {
                if (reset)
                    _resetting = false;
                else
                    _activeRequests--;
            }
        }
    }

    private static bool IsProjectDeletion(string? path)
    {
        var segments = path?.Split('/');
        return segments is { Length: 5 } &&
            string.Equals(segments[1], "api", StringComparison.OrdinalIgnoreCase) &&
            string.Equals(segments[2], "projects", StringComparison.OrdinalIgnoreCase) &&
            Guid.TryParse(segments[3], out _) &&
            string.Equals(segments[4], "delete", StringComparison.OrdinalIgnoreCase);
    }

    private bool TryEnter(bool reset)
    {
        lock (_gate)
        {
            if (_resetting || (reset && _activeRequests != 0))
                return false;

            if (reset)
                _resetting = true;
            else
                _activeRequests++;
            return true;
        }
    }
}
