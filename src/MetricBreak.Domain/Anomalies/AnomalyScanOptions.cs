namespace MetricBreak.Domain.Anomalies;

public enum AnomalySensitivity
{
    Conservative = 0,
    Balanced = 1,
    Sensitive = 2,
}

/// <summary>Initial, centrally defined defaults; these require calibration against real recordings.</summary>
public sealed class AnomalyScanOptions
{
    public AnomalyScanOptions(AnomalySensitivity sensitivity = AnomalySensitivity.Balanced,
        int spikeBaselineWindowSize = 16, int spikeMinimumBaselineSamplesPerSide = 6,
        int stepChangeWindowSize = 12, int stepChangePersistenceSamples = 8,
        int maximumSuggestions = 1000, AnomalyType? anomalyType = null, Guid? channelId = null, bool includeEpisodes = false)
    {
        if (anomalyType is AnomalyType type && !Enum.IsDefined(type))
            throw new ArgumentOutOfRangeException(nameof(anomalyType));
        if (channelId == Guid.Empty)
            throw new ArgumentOutOfRangeException(nameof(channelId));
        if (spikeBaselineWindowSize is < 2 or > 256)
            throw new ArgumentOutOfRangeException(nameof(spikeBaselineWindowSize));
        if (spikeMinimumBaselineSamplesPerSide < 2 || spikeMinimumBaselineSamplesPerSide > spikeBaselineWindowSize)
            throw new ArgumentOutOfRangeException(nameof(spikeMinimumBaselineSamplesPerSide));
        if (stepChangeWindowSize is < 4 or > 256)
            throw new ArgumentOutOfRangeException(nameof(stepChangeWindowSize));
        if (stepChangePersistenceSamples < 2 || stepChangePersistenceSamples > stepChangeWindowSize)
            throw new ArgumentOutOfRangeException(nameof(stepChangePersistenceSamples));
        if (maximumSuggestions is < 1 or > 10_000)
            throw new ArgumentOutOfRangeException(nameof(maximumSuggestions));
        MaximumSuggestions = maximumSuggestions;
        IncludeEpisodes = includeEpisodes;
        AnomalyType = anomalyType;
        ChannelId = channelId;
        StepChangeWindowSize = stepChangeWindowSize;
        StepChangePersistenceSamples = stepChangePersistenceSamples;
        SpikeBaselineWindowSize = spikeBaselineWindowSize;
        SpikeMinimumBaselineSamplesPerSide = spikeMinimumBaselineSamplesPerSide;
        Sensitivity = sensitivity;
        (RobustZScoreThreshold, MinimumFlatlineSamples, StepChangeDeviationThreshold, SamplingGapMultiplier) = sensitivity switch
        {
            AnomalySensitivity.Conservative => (5.0, 30, 6.0, 5.0),
            AnomalySensitivity.Balanced => (3.5, 10, 4.0, 3.0),
            AnomalySensitivity.Sensitive => (2.8, 5, 3.0, 2.0),
            _ => throw new ArgumentOutOfRangeException(nameof(sensitivity)),
        };
    }

    public AnomalySensitivity Sensitivity { get; }
    public double RobustZScoreThreshold { get; }
    public int MinimumFlatlineSamples { get; }
    public double StepChangeDeviationThreshold { get; }
    public double SamplingGapMultiplier { get; }
    public int SpikeBaselineWindowSize { get; }
    public int SpikeMinimumBaselineSamplesPerSide { get; }

    public int FlatlineVariabilityWindowSize => 32;
    public int FlatlineMinimumChangedSamples => 6;
    public double FlatlineToleranceFraction => 0.02;
    public int StepChangeWindowSize { get; }
    public int StepChangePersistenceSamples { get; }
    public int MaximumSuggestions { get; }
    public bool IncludeEpisodes { get; }
    public AnomalyType? AnomalyType { get; }
    public Guid? ChannelId { get; }
}
