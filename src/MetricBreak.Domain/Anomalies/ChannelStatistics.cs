namespace MetricBreak.Domain.Anomalies;

/// <summary>Statistics for a numeric channel. Nullable statistics are unavailable without valid samples.</summary>
public sealed record ChannelStatistics(
    Guid ChannelId,
    string ChannelName,
    long TotalSampleCount,
    long ValidSampleCount,
    long MissingSampleCount,
    double? Minimum,
    double? Maximum,
    double? Mean,
    double? PopulationStandardDeviation,
    double? Median,
    double? MedianAbsoluteDeviation,
    long ZeroValueCount,
    long ConsecutiveValueChangeCount,
    bool IsConstant,
    bool QuantilesAreApproximate,
    double? RecurringIncrementScale = null,
    int RecurringIncrementSupportCount = 0,
    int NonZeroIncrementSampleCount = 0);
