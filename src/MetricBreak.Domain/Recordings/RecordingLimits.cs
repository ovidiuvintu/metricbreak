namespace MetricBreak.Domain.Recordings;

public static class RecordingLimits
{
    public const int MaximumSamples = 32_400;
    public const int MaximumChannels = 100;
    public const int MaximumAnomalyScanSamples = 100_000;

    public static string Description =>
        $"Recordings are limited to {MaximumSamples:N0} samples and {MaximumChannels} channels.";

    public static string AnomalyScanDescription =>
        $"Anomaly scans are limited to {MaximumAnomalyScanSamples:N0} samples and {MaximumChannels} channels.";
}
