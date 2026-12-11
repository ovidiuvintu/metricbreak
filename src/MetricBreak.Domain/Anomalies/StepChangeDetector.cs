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
    double AbsoluteBaselineDifference,
    double? PercentageDifference,
    double NormalizedDeviation,
    StepChangeDirection Direction,
    int SamplesPerBaseline,
    int PersistenceSampleCount,
    decimal PersistenceNanoseconds,
    double DetectionThreshold) : IAnomalyEvidence;

/// <summary>Detects abrupt changes sustained through a bounded confirmation window.</summary>
public static class StepChangeDetector
{
    private const double MadToSigma = 1.4826;
    private const double BaselineScaleFloor = 1e-12;
    private const int MinimumIntervalsForCadence = 8;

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
        var sequence = (long)window;
        while (sequence + window + persistence <= reader.SampleCount)
        {
            if ((sequence & 255) == 0)
                cancellationToken.ThrowIfCancellationRequested();
            var boundaryPrevious = reader.Read(sequence - 1);
            var boundaryCurrent = reader.Read(sequence);
            var boundaryInterval = (decimal)boundaryCurrent.Timestamp.UnixNanoseconds - boundaryPrevious.Timestamp.UnixNanoseconds;
            if (boundaryInterval < 0 || (gapLimit.HasValue && boundaryInterval > gapLimit.Value) ||
                !ReadWindow(reader, channel.Id, sequence - window, window, before, gapLimit, cancellationToken) ||
                !ReadWindow(reader, channel.Id, sequence, window, after, gapLimit, cancellationToken))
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

            var noise = Math.Max(oldStats.Mad, newStats.Mad) * MadToSigma;
            var scaleFloor = Math.Max(Math.Max(Math.Abs(oldStats.Median), Math.Abs(newStats.Median)) * BaselineScaleFloor,
                Math.Max(Ulp(oldStats.Median), Ulp(newStats.Median)) * 2);
            var denominator = Math.Max(noise, scaleFloor);
            var normalized = Normalize(absoluteDifference, denominator);
            if (normalized <= options.StepChangeDeviationThreshold ||
                !IsCompact(before, oldStats.Median, oldStats.Mad, absoluteDifference) ||
                !IsCompact(after, newStats.Median, newStats.Mad, absoluteDifference) ||
                !ReadWindow(reader, channel.Id, sequence + window, persistence, verify, gapLimit, cancellationToken) ||
                !Persists(verify, persistence, newStats.Median, newStats.Mad, absoluteDifference))
            {
                sequence++;
                continue;
            }

            var transition = reader.Read(sequence);
            var confirmationIndex = sequence + window + persistence - 1;
            var confirmation = reader.Read(confirmationIndex);
            var elapsed = (decimal)confirmation.Timestamp.UnixNanoseconds - transition.Timestamp.UnixNanoseconds;
            var percentage = oldStats.Median == 0 || !double.IsFinite(baselineDifference)
                ? null
                : SafePercentage(baselineDifference, oldStats.Median);
            cancellationToken.ThrowIfCancellationRequested();
            report(new StepChangeEvidence(channel.Id, sequence, transition.Timestamp,
                confirmationIndex, confirmation.Timestamp, oldStats.Median, newStats.Median,
                oldStats.Mad, newStats.Mad, absoluteDifference, percentage, normalized,
                baselineDifference > 0 ? StepChangeDirection.Upward : StepChangeDirection.Downward,
                window, persistence, Math.Max(0, elapsed), options.StepChangeDeviationThreshold));

            // Move beyond the confirmed new regime so it cannot produce duplicate reports.
            sequence = confirmationIndex + 1;
        }
        cancellationToken.ThrowIfCancellationRequested();
    }

    private static bool ReadWindow(ITelemetryReader reader, Guid channelId, long start, int count,
        double[] values, decimal? gapLimit, CancellationToken cancellationToken)
    {
        TelemetrySample? previous = null;
        for (var offset = 0; offset < count; offset++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var sample = reader.Read(start + offset);
            if (sample.GetValue(channelId) is not double value || !double.IsFinite(value))
                return false;
            if (previous is not null)
            {
                var delta = (decimal)sample.Timestamp.UnixNanoseconds - previous.Timestamp.UnixNanoseconds;
                if (delta < 0 || (gapLimit.HasValue && delta > gapLimit.Value))
                    return false;
            }
            values[offset] = value;
            previous = sample;
        }
        return true;
    }

    private static (double Median, double Mad) Summarize(double[] values, int count, double[] work)
    {
        Array.Copy(values, work, count);
        Array.Sort(work, 0, count);
        var median = RobustStatistics.MedianSorted(work, count);
        for (var index = 0; index < count; index++)
            work[index] = Math.Abs(work[index] - median);
        Array.Sort(work, 0, count);
        return (median, RobustStatistics.MedianSorted(work, count));
    }

    private static bool IsCompact(double[] values, double median, double mad, double shift)
    {
        var allowance = Math.Max(mad * 3, shift * 0.25);
        for (var index = 0; index < values.Length; index++)
        {
            if (Math.Abs(values[index] - median) > allowance)
                return false;
        }
        return true;
    }

    private static bool Persists(double[] values, int count, double median, double mad, double shift)
    {
        var allowance = Math.Max(mad * 3, shift * 0.25);
        for (var index = 0; index < count; index++)
        {
            if (!double.IsFinite(values[index]) || Math.Abs(values[index] - median) > allowance)
                return false;
        }
        return true;
    }

    private static double SafeDifference(double left, double right) => left - right;

    private static double Normalize(double difference, double denominator)
    {
        var normalized = difference / denominator;
        return double.IsFinite(normalized) ? normalized : double.MaxValue;
    }

    private static double? SafePercentage(double difference, double baseline)
    {
        var ratio = difference / baseline * 100;
        if (double.IsFinite(ratio))
            return ratio;
        ratio = (difference / 2) / (baseline / 2) * 100;
        return double.IsFinite(ratio) ? ratio : null;
    }

    private static double Ulp(double value)
    {
        if (!double.IsFinite(value))
            return double.MaxValue;
        var next = value >= 0 ? Math.BitIncrement(value) : Math.BitDecrement(value);
        var difference = Math.Abs(next - value);
        return double.IsFinite(difference) ? difference : double.MaxValue;
    }
}
