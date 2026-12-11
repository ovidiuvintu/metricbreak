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
    public AnomalyScanOptions(AnomalySensitivity sensitivity = AnomalySensitivity.Balanced)
    {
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
}
