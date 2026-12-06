namespace MetricBreak.Api.Workspaces;

// Requests normally run concurrently. A reset requires exclusive access to the workspace.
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

        var reset = HttpMethods.IsPost(context.Request.Method) &&
            string.Equals(context.Request.Path.Value?.TrimEnd('/'), WorkspaceReset.Route, StringComparison.OrdinalIgnoreCase);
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
