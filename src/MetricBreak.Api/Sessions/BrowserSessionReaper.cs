namespace MetricBreak.Api.Sessions;

internal sealed class BrowserSessionReaper(
    ReplaySessionManager sessions, IConfiguration configuration,
    ILogger<BrowserSessionReaper> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // A live browser renews its lease independently of activity in the
        // debugger. A long grace period protects sleeping/backgrounded tabs.
        // Zero disables this safeguard; explicit cleanup still operates.
        var hours = configuration.GetValue("SessionLifecycle:AbandonmentHours", 168d);
        if (!double.IsFinite(hours) || hours < 0 || hours > 8760)
            throw new InvalidOperationException("SessionLifecycle:AbandonmentHours must be between 0 and 8760.");
        if (hours == 0) return;
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(5));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            var removed = sessions.ReapAbandonedBrowserSessions(TimeSpan.FromHours(hours));
            if (removed != 0)
                logger.LogInformation("Released {Count} abandoned browser sessions; {Active} replay sessions remain.",
                    removed, sessions.ActiveSessionCount);
        }
    }
}
