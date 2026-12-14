namespace MetricBreak.Domain.Anomalies;

/// <summary>Deterministic ranking heuristics; scores are not probabilities of equipment failure.</summary>
public static class AnomalyScorer
{
    public static (double Severity, double Confidence) Score(IAnomalyEvidence evidence, AnomalyScanOptions options)
    {
        ArgumentNullException.ThrowIfNull(evidence);
        ArgumentNullException.ThrowIfNull(options);

        return evidence switch
        {
            SpikeEvidence spike => ScoreSpike(spike, options),
            FlatlineEvidence flatline => ScoreFlatline(flatline, options),
            StepChangeEvidence step => ScoreStep(step, options),
            ChannelDropoutEvidence dropout => ScoreChannelDropout(dropout),
            RecordingGapEvidence gap => ScoreRecordingGap(gap, options),
            _ => throw new ArgumentException($"Unsupported anomaly evidence type {evidence.GetType().Name}.", nameof(evidence)),
        };
    }

    private static (double, double) ScoreSpike(SpikeEvidence evidence, AnomalyScanOptions options)
    {
        var degenerateBaseline = evidence.ModifiedZScore is null;
        var strength = degenerateBaseline
            ? options.RobustZScoreThreshold
            : Math.Abs(evidence.ModifiedZScore!.Value);
        var severity = SaturatingScore(strength, options.RobustZScoreThreshold);
        var confidence = evidence.BaselineSampleCount /
            (double)(evidence.BaselineSampleCount + options.SpikeMinimumBaselineSamplesPerSide * 2);
        return (severity, Clamp(confidence * (degenerateBaseline ? 0.5 : 0.9)));
    }

    private static (double, double) ScoreFlatline(FlatlineEvidence evidence, AnomalyScanOptions options)
    {
        var severity = SaturatingScore(evidence.SampleCount, options.MinimumFlatlineSamples);
        var variabilitySupport = evidence.PriorChangeCount /
            (double)Math.Max(options.FlatlineMinimumChangedSamples * 2, evidence.PriorIntervalCount);
        return (severity, Clamp(0.55 + 0.4 * variabilitySupport));
    }

    private static (double, double) ScoreStep(StepChangeEvidence evidence, AnomalyScanOptions options)
    {
        var degenerateBaseline = evidence.PreviousMedianAbsoluteDeviation == 0 &&
            evidence.NewMedianAbsoluteDeviation == 0;
        var strength = degenerateBaseline
            ? options.StepChangeDeviationThreshold
            : evidence.NormalizedDeviation;
        var persistence = evidence.PersistenceSampleCount /
            (double)(evidence.PersistenceSampleCount + options.StepChangePersistenceSamples);
        var severity = SaturatingScore(strength, options.StepChangeDeviationThreshold) * (0.75 + persistence * 0.25);
        var confidence = 0.5 + persistence * 0.5;
        if (degenerateBaseline)
            confidence *= 0.65;
        return (Clamp(severity), Clamp(confidence));
    }

    private static (double, double) ScoreChannelDropout(ChannelDropoutEvidence evidence)
    {
        var severity = SaturatingScore(evidence.InvalidSampleCount, 8);
        var confidence = evidence.RecoverySequence.HasValue ? 0.85 : 0.7;
        return (severity, confidence);
    }

    private static (double, double) ScoreRecordingGap(RecordingGapEvidence evidence, AnomalyScanOptions options)
    {
        var multiple = evidence.ExpectedIntervalNanoseconds > 0
            ? Ratio((double)evidence.ObservedIntervalNanoseconds, (double)evidence.ExpectedIntervalNanoseconds)
            : options.SamplingGapMultiplier;
        return (SaturatingScore(multiple, options.SamplingGapMultiplier), Clamp(0.6 + evidence.CadenceRegularity * 0.4));
    }

    private static double SaturatingScore(double strength, double threshold)
    {
        if (!double.IsFinite(strength) || strength <= 0)
            return strength > 0 ? 1 : 0;
        if (strength > double.MaxValue / 2)
            return 1;
        return Clamp(strength / (strength + Math.Max(threshold, double.Epsilon)));
    }

    private static double Ratio(double value, double scale)
    {
        if (value <= 0)
            return 0;
        if (scale <= 0 || !double.IsFinite(scale))
            return value > 0 ? double.MaxValue : 0;
        var ratio = value / scale;
        return double.IsFinite(ratio) ? ratio : double.MaxValue;
    }

    private static double Clamp(double value) => Math.Clamp(value, 0, 1);
}
