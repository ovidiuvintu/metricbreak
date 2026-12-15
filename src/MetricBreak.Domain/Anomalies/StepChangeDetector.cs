using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Anomalies;

public enum StepChangeDirection
{
    Upward,
    Downward,
}

/// <summary>Robust evidence for an abrupt, persistent change in operating level.</summary>
public sealed record StepChangeEvidence(
    Guid ChannelId,
    long TransitionSequence,
    TelemetryTimestamp TransitionTimestamp,
    long ConfirmationSequence,
    TelemetryTimestamp ConfirmationTimestamp,
    double PreviousBaseline,
    double NewBaseline,
    double PreviousMedianAbsoluteDeviation,
    double NewMedianAbsoluteDeviation,
    double? AbsoluteBaselineDifference,
    double? PercentageDifference,
    double? NormalizedDeviation,
    StepChangeDirection Direction,
    int SamplesPerBaseline,
    int PersistenceSampleCount,
    decimal PersistenceNanoseconds,
    double DetectionThreshold,
    double? StatisticalScale = null,
    StatisticalScaleMethod ScaleMethod = StatisticalScaleMethod.Unavailable,
    int ScaleSupportCount = 0) : IAnomalyEvidence;

/// <summary>Detects abrupt changes sustained through a bounded confirmation window.</summary>
public static class StepChangeDetector
{
    private const double _madToSigma = 1.4826;

    public static void DetectChannel(
        ITelemetryReader reader,
        ChannelDefinition channel,
        AnomalyScanOptions options,
        Action<StepChangeEvidence> report,
        RecordingCadenceStatistics? cadence = null,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(reader);
        ArgumentNullException.ThrowIfNull(channel);
        ArgumentNullException.ThrowIfNull(options);
        ArgumentNullException.ThrowIfNull(report);
        if (channel.ValueType != ChannelValueType.Numeric)
            throw new ArgumentException("A numeric channel is required.", nameof(channel));
        cancellationToken.ThrowIfCancellationRequested();
        cadence ??= RecordingCadenceProfiler.Profile(reader, cancellationToken);
        var interval = cadence.MedianPositiveIntervalNanoseconds;
        if (interval is <= 0 or > ulong.MaxValue)
            throw new ArgumentOutOfRangeException(nameof(cadence), "Median cadence must be a possible positive timestamp interval.");
        var gapLimit = interval * (decimal)options.SamplingGapMultiplier;
        var window = options.StepChangeWindowSize;
        var persistence = options.StepChangePersistenceSamples;
        var before = new double[window];
        var after = new double[window];
        var work = new double[window];
        var verify = new double[persistence];
        var count = reader.SampleCount;
        var values = new double?[count];
        var timestamps = new long[count];
        for (long sampleIndex = 0; sampleIndex < count; sampleIndex++)
        {
            if ((sampleIndex & 255) == 0)
                cancellationToken.ThrowIfCancellationRequested();
            var sample = reader.Read(sampleIndex);
            values[sampleIndex] = sample.GetValue(channel.Id);
            timestamps[sampleIndex] = sample.Timestamp.UnixNanoseconds;
        }
        var sequence = (long)window;
        while (sequence + window + persistence <= reader.SampleCount)
        {
            if ((sequence & 255) == 0)
                cancellationToken.ThrowIfCancellationRequested();
            var boundaryInterval = (decimal)timestamps[sequence] - timestamps[sequence - 1];
            if (boundaryInterval < 0 || (gapLimit.HasValue && boundaryInterval > gapLimit.Value) ||
                !ReadWindow(values, timestamps, sequence - window, window, before, gapLimit, cancellationToken) ||
                !ReadWindow(values, timestamps, sequence, window, after, gapLimit, cancellationToken))
            {
                sequence++;
                continue;
            }

            var oldStats = Summarize(before, window, work);
            var newStats = Summarize(after, window, work);
            var baselineDifference = SafeDifference(newStats.Median, oldStats.Median);
            var absoluteDifference = Math.Abs(baselineDifference);
            if (!(absoluteDifference > 0))
            {
                sequence++;
                continue;
            }

            var oldScale = StatisticalScaleResolver.Resolve(oldStats.Median, oldStats.Mad, oldStats.Iqr,
                window, null);
            var newScale = StatisticalScaleResolver.Resolve(newStats.Median, newStats.Mad, newStats.Iqr,
                window, null);
            var resolvedScale = SelectScale(oldScale, newScale);
            double? normalized = resolvedScale.Scale is double scale
                ? double.IsFinite(absoluteDifference)
                    ? Normalize(absoluteDifference, scale)
                    : Normalize(Math.Abs(newStats.Median / 2 - oldStats.Median / 2), scale / 2)
                : null;
            var shiftAllowance = double.IsFinite(absoluteDifference)
                ? absoluteDifference * 0.25
                : Math.Abs(newStats.Median / 4 - oldStats.Median / 4);
            if ((resolvedScale.Method is StatisticalScaleMethod.MedianAbsoluteDeviation or StatisticalScaleMethod.InterquartileRange) &&
                    normalized is double strength && strength <= options.StepChangeDeviationThreshold ||
                !IsCompact(before, oldStats.Median, oldStats.Mad, shiftAllowance) ||
                !IsCompact(after, newStats.Median, newStats.Mad, shiftAllowance) ||
                !ReadWindow(values, timestamps, sequence + window, persistence, verify, gapLimit, cancellationToken,
                    timestamps[sequence + window - 1]) ||
                !Persists(verify, persistence, newStats.Median, newStats.Mad, shiftAllowance))
            {
                sequence++;
                continue;
            }

            var transitionTimestamp = new TelemetryTimestamp(timestamps[sequence]);
            var confirmationIndex = sequence + window + persistence - 1;
            var elapsed = (decimal)timestamps[confirmationIndex] - timestamps[sequence];
            var percentage = oldStats.Median == 0 || !double.IsFinite(baselineDifference)
                ? null
                : SafePercentage(baselineDifference, oldStats.Median);
            cancellationToken.ThrowIfCancellationRequested();
            report(new StepChangeEvidence(channel.Id, sequence, transitionTimestamp,
                confirmationIndex, new TelemetryTimestamp(timestamps[confirmationIndex]), oldStats.Median, newStats.Median,
                oldStats.Mad, newStats.Mad, double.IsFinite(absoluteDifference) ? absoluteDifference : null, percentage, normalized,
                baselineDifference > 0 ? StepChangeDirection.Upward : StepChangeDirection.Downward,
                window, persistence, Math.Max(0, elapsed), options.StepChangeDeviationThreshold,
                resolvedScale.Scale, resolvedScale.Method, resolvedScale.SupportCount));

            // Move beyond the confirmed new regime so it cannot produce duplicate reports.
            sequence = confirmationIndex + 1;
        }
        cancellationToken.ThrowIfCancellationRequested();
    }

    private static bool ReadWindow(double?[] sourceValues, long[] timestamps, long start, int count,
        double[] values, decimal? gapLimit, CancellationToken cancellationToken, long? previousTimestamp = null)
    {
        for (var offset = 0; offset < count; offset++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var sourceIndex = start + offset;
            if (sourceValues[sourceIndex] is not double value || !double.IsFinite(value))
                return false;
            if (previousTimestamp is long prior)
            {
                var delta = (decimal)timestamps[sourceIndex] - prior;
                if (delta < 0 || (gapLimit.HasValue && delta > gapLimit.Value))
                    return false;
            }
            values[offset] = value;
            previousTimestamp = timestamps[sourceIndex];
        }
        return true;
    }

    private static (double Median, double Mad, double Iqr) Summarize(double[] values, int count, double[] work)
    {
        Array.Copy(values, work, count);
        Array.Sort(work, 0, count);
        var median = RobustStatistics.MedianSorted(work, count);
        var iqr = StatisticalScaleResolver.QuantileSorted(work, count, 0.75) -
            StatisticalScaleResolver.QuantileSorted(work, count, 0.25);
        if (!double.IsFinite(iqr))
            iqr = double.MaxValue;
        for (var index = 0; index < count; index++)
            work[index] = Math.Abs(work[index] - median);
        Array.Sort(work, 0, count);
        return (median, RobustStatistics.MedianSorted(work, count), iqr);
    }

    private static bool IsCompact(double[] values, double median, double mad, double shiftAllowance)
    {
        var allowance = Math.Max(mad * 3, shiftAllowance);
        for (var index = 0; index < values.Length; index++)
        {
            if (Math.Abs(values[index] - median) > allowance)
                return false;
        }
        return true;
    }

    private static bool Persists(double[] values, int count, double median, double mad, double shiftAllowance)
    {
        var allowance = Math.Max(mad * 3, shiftAllowance);
        for (var index = 0; index < count; index++)
        {
            if (!double.IsFinite(values[index]) || Math.Abs(values[index] - median) > allowance)
                return false;
        }
        return true;
    }

    private static double SafeDifference(double left, double right) => left - right;

    private static double Normalize(double difference, double scale)
    {
        var normalized = difference / scale;
        return double.IsFinite(normalized) ? normalized : double.MaxValue;
    }

    private static StatisticalScaleResolution SelectScale(
        StatisticalScaleResolution first,
        StatisticalScaleResolution second)
    {
        var firstIsLocal = first.Method is StatisticalScaleMethod.MedianAbsoluteDeviation or
            StatisticalScaleMethod.InterquartileRange;
        var secondIsLocal = second.Method is StatisticalScaleMethod.MedianAbsoluteDeviation or
            StatisticalScaleMethod.InterquartileRange;
        if (firstIsLocal && secondIsLocal)
            return first.Scale >= second.Scale ? first : second;
        if (firstIsLocal)
            return first;
        if (secondIsLocal)
            return second;
        return first.Scale is not null ? first : second;
    }

    private static double? SafePercentage(double difference, double baseline)
    {
        var ratio = difference / baseline * 100;
        if (double.IsFinite(ratio))
            return ratio;
        ratio = (difference / 2) / (baseline / 2) * 100;
        return double.IsFinite(ratio) ? ratio : null;
    }

}
