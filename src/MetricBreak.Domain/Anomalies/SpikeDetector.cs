using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Anomalies;

public enum SpikeDirection
{
    AboveBaseline,
    BelowBaseline,
}

public readonly record struct SpikeBaselineEvidence(double Median, double MedianAbsoluteDeviation, int SampleCount);

/// <summary>Local statistical evidence for a contiguous spike episode; no severity or confidence is assigned.</summary>
public sealed record SpikeEvidence(
    Guid ChannelId,
    long StartSequence,
    TelemetryTimestamp StartTimestamp,
    long EndSequence,
    TelemetryTimestamp EndTimestamp,
    long PeakSequence,
    TelemetryTimestamp PeakTimestamp,
    double PeakValue,
    double BaselineMedian,
    double MedianAbsoluteDeviation,
    double? AbsoluteDeviation,
    double? ModifiedZScore,
    SpikeDirection Direction,
    int BaselineSampleCount,
    double DetectionThreshold,
    SpikeBaselineEvidence BeforeBaseline,
    SpikeBaselineEvidence AfterBaseline,
    double? StatisticalScale = null,
    StatisticalScaleMethod ScaleMethod = StatisticalScaleMethod.Unavailable,
    int ScaleSupportCount = 0) : IAnomalyEvidence;

/// <summary>Reports bounded, local spike candidates without producing anomaly suggestions.</summary>
public static class SpikeDetector
{
    private const double _modifiedZFactor = 0.6745;

    public static void DetectChannel(
        ITelemetryReader reader,
        ChannelDefinition channel,
        AnomalyScanOptions options,
        Action<SpikeEvidence> report,
        RecordingCadenceStatistics? cadence = null,
        CancellationToken cancellationToken = default,
        ChannelStatistics? statistics = null)
    {
        ArgumentNullException.ThrowIfNull(reader);
        ArgumentNullException.ThrowIfNull(channel);
        ArgumentNullException.ThrowIfNull(options);
        ArgumentNullException.ThrowIfNull(report);
        if (channel.ValueType != ChannelValueType.Numeric)
            throw new ArgumentException("A numeric channel is required.", nameof(channel));
        cancellationToken.ThrowIfCancellationRequested();
        statistics ??= ChannelStatisticsProfiler.Profile(reader, channel, cancellationToken);
        cadence ??= RecordingCadenceProfiler.Profile(reader, cancellationToken);
        var interval = cadence.MedianPositiveIntervalNanoseconds;
        if (interval is <= 0 or > ulong.MaxValue)
            throw new ArgumentOutOfRangeException(nameof(cadence), "Median cadence must be a possible positive timestamp interval.");
        var gapLimit = interval * (decimal)options.SamplingGapMultiplier;
        var window = options.SpikeBaselineWindowSize;
        var minimum = options.SpikeMinimumBaselineSamplesPerSide;
        var left = new double[window];
        var right = new double[window];
        var combined = new double[window * 2];
        var count = reader.SampleCount;
        var work = new double[window * 2];
        var values = new double?[count];
        var timestamps = new long[count];
        for (long sequence = 0; sequence < count; sequence++)
        {
            if ((sequence & 255) == 0)
                cancellationToken.ThrowIfCancellationRequested();
            var sample = reader.Read(sequence);
            values[sequence] = sample.GetValue(channel.Id);
            timestamps[sequence] = sample.Timestamp.UnixNanoseconds;
        }
        Episode episode = default;
        var active = false;

        for (long sequence = 0; sequence < count; sequence++)
        {
            if ((sequence & 255) == 0)
                cancellationToken.ThrowIfCancellationRequested();
            var value = values[sequence];
            if (value is not double observed || !double.IsFinite(observed))
            {
                Flush();
                continue;
            }

            var leftCount = ReadSide(values, timestamps, sequence, -1, left, gapLimit, cancellationToken);
            var rightCount = ReadSide(values, timestamps, sequence, 1, right, gapLimit, cancellationToken);
            if (leftCount < minimum || rightCount < minimum)
            {
                Flush();
                continue;
            }

            var leftStats = Summarize(left, leftCount, work);
            var rightStats = Summarize(right, rightCount, work);
            var leftDirection = observed.CompareTo(leftStats.Median);
            var rightDirection = observed.CompareTo(rightStats.Median);
            if (leftDirection == 0 || leftDirection != rightDirection ||
                !ExceedsThreshold(observed, leftStats, options.RobustZScoreThreshold) ||
                !ExceedsThreshold(observed, rightStats, options.RobustZScoreThreshold))
            {
                Flush();
                continue;
            }

            Array.Copy(left, 0, combined, 0, leftCount);
            Array.Copy(right, 0, combined, leftCount, rightCount);
            var total = leftCount + rightCount;
            var baseline = Summarize(combined, total, work);
            var direction = leftDirection > 0 ? SpikeDirection.AboveBaseline : SpikeDirection.BelowBaseline;
            var difference = Math.Abs(observed - baseline.Median);
            double? deviation = double.IsFinite(difference) ? difference : null;
            var resolvedScale = StatisticalScaleResolver.Resolve(baseline.Median, baseline.Mad, baseline.Iqr,
                total, statistics);
            var score = StatisticalScaleResolver.IsMeaningfulMad(baseline.Median, baseline.Mad)
                ? Strength(observed, baseline)
                : double.NaN;
            double? modifiedZ = double.IsFinite(score) ? Math.CopySign(score, leftDirection) : null;
            var before = new SpikeBaselineEvidence(leftStats.Median, leftStats.Mad, leftCount);
            var after = new SpikeBaselineEvidence(rightStats.Median, rightStats.Mad, rightCount);
            if (active &&
                (episode.EndSequence != sequence - 1 || episode.Direction != direction ||
                 CrossesBoundaryRaw(episode.EndTimestamp.UnixNanoseconds, timestamps[sequence], gapLimit)))
                Flush();
            if (!active)
            {
                var sampleTimestamp = new TelemetryTimestamp(timestamps[sequence]);
                episode = new Episode { StartSequence = sequence, StartTimestamp = sampleTimestamp,
                    Direction = direction,                    PeakSequence = sequence, PeakTimestamp = sampleTimestamp,

                    PeakValue = observed, BaselineMedian = baseline.Median, Mad = baseline.Mad,
                    Deviation = deviation, Score = modifiedZ, BaselineCount = total, Before = before, After = after,
                    StatisticalScale = resolvedScale.Scale, ScaleMethod = resolvedScale.Method,
                    ScaleSupportCount = resolvedScale.SupportCount };
                active = true;
            }
            else if (direction == SpikeDirection.AboveBaseline ? observed > episode.PeakValue : observed < episode.PeakValue)
            {
                episode.PeakSequence = sequence;
                episode.PeakTimestamp = new TelemetryTimestamp(timestamps[sequence]);
                episode.PeakValue = observed;
                episode.BaselineMedian = baseline.Median;
                episode.Mad = baseline.Mad;
                episode.Deviation = deviation;
                episode.Score = modifiedZ;
                episode.BaselineCount = total;
                episode.StatisticalScale = resolvedScale.Scale;
                episode.ScaleMethod = resolvedScale.Method;
                episode.ScaleSupportCount = resolvedScale.SupportCount;
                episode.Before = before;
                episode.After = after;
            }
            episode.EndSequence = sequence;
            episode.EndTimestamp = new TelemetryTimestamp(timestamps[sequence]);
        }
        cancellationToken.ThrowIfCancellationRequested();
        Flush();
        cancellationToken.ThrowIfCancellationRequested();

        void Flush()
        {
            if (!active)
                return;
            cancellationToken.ThrowIfCancellationRequested();
            report(new SpikeEvidence(channel.Id, episode.StartSequence, episode.StartTimestamp,
                episode.EndSequence, episode.EndTimestamp, episode.PeakSequence, episode.PeakTimestamp,
                episode.PeakValue, episode.BaselineMedian, episode.Mad, episode.Deviation,
                episode.Score, episode.Direction, episode.BaselineCount, options.RobustZScoreThreshold,
                episode.Before, episode.After, episode.StatisticalScale, episode.ScaleMethod,
                episode.ScaleSupportCount));
            active = false;
        }
    }

    private struct Episode
    {
        public long StartSequence, EndSequence, PeakSequence;
        public TelemetryTimestamp StartTimestamp, EndTimestamp, PeakTimestamp;
        public double PeakValue, BaselineMedian, Mad;
        public double? Deviation, Score, StatisticalScale;
        public StatisticalScaleMethod ScaleMethod;
        public SpikeDirection Direction;
        public int BaselineCount, ScaleSupportCount;
        public SpikeBaselineEvidence Before, After;
    }

    private static int ReadSide(double?[] values, long[] timestamps, long sequence,
        int direction, double[] destination, decimal? gapLimit,
        CancellationToken cancellationToken)
    {
        var count = 0;
        var previous = timestamps[sequence];
        while (count < destination.Length)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (direction < 0 && sequence == 0 || direction > 0 && sequence >= values.Length - 1)
                break;
            sequence += direction;
            var sampleTimestamp = timestamps[sequence];
            var crosses = direction < 0
                ? CrossesBoundaryRaw(sampleTimestamp, previous, gapLimit)
                : CrossesBoundaryRaw(previous, sampleTimestamp, gapLimit);
            var value = values[sequence];
            if (crosses || value is not double number || !double.IsFinite(number))
                break;
            destination[count++] = number;
            previous = sampleTimestamp;
        }
        return count;
    }

    private static bool CrossesBoundaryRaw(long earlier, long later, decimal? gapLimit)
    {
        var difference = (decimal)later - earlier;
        return difference < 0 || gapLimit.HasValue && difference > gapLimit.Value;
    }

    private static bool CrossesBoundary(TelemetryTimestamp earlier, TelemetryTimestamp later, decimal? gapLimit)
    {
        var difference = (decimal)later.UnixNanoseconds - earlier.UnixNanoseconds;
        return difference < 0 || (gapLimit.HasValue && difference > gapLimit.Value);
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

    private static bool ExceedsThreshold(double value, (double Median, double Mad, double Iqr) stats, double threshold) =>
        StatisticalScaleResolver.IsMeaningfulMad(stats.Median, stats.Mad)
            ? Strength(value, stats) > threshold
            : value != stats.Median;

    private static double Strength(double value, (double Median, double Mad, double Iqr) stats)
    {
        var difference = Math.Abs(value - stats.Median);
        if (double.IsInfinity(difference))
            difference = Math.Abs(value / 2 - stats.Median / 2) * 2;
        return _modifiedZFactor * (difference / stats.Mad);
    }
}
