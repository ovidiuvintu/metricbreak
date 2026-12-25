namespace MetricBreak.Domain.Anomalies;

/// <summary>Optional post-detection filters. Defaults leave the existing detector path unchanged.</summary>
internal static class AnomalyNoiseFilter
{
    public static bool Suppresses(
        AnomalyScanOptions options,
        AnomalyType type,
        IAnomalyEvidence evidence,
        long triggerSequence,
        AnomalyActiveStateMask? activity)
    {
        if (type == AnomalyType.Dropout)
            return false;

        if (type == AnomalyType.Spike && options.MinimumSpikeDelta is double spikeDelta &&
            evidence is SpikeEvidence spike && spike.AbsoluteDeviation is double deviation && deviation < spikeDelta)
            return true;
        if (type == AnomalyType.StepChange && options.MinimumStepDelta is double stepDelta &&
            evidence is StepChangeEvidence step && step.AbsoluteBaselineDifference is double difference && difference < stepDelta)
            return true;
        if (type == AnomalyType.Flatline && evidence is FlatlineEvidence flatline)
        {
            if (options.SuppressIdleFlatlines && Math.Abs(flatline.RepresentativeValue) <= options.IdleFlatlineMagnitude)
                return true;
            if (options.MinimumFlatlineDurationNanoseconds is long duration && flatline.ElapsedNanoseconds < duration)
                return true;
        }

        return activity is not null && type is AnomalyType.Spike or AnomalyType.StepChange or AnomalyType.Flatline
            && !activity.IsEligible(triggerSequence);
    }
}
