namespace MetricBreak.Domain.Anomalies;

public enum AnomalyScanStage
{
    ProfilingCadence,
    ProfilingChannels,
    Detecting,
    Completed,
}

public sealed record AnomalyScanProgress(AnomalyScanStage Stage, int CompletedChannels, int TotalChannels);
