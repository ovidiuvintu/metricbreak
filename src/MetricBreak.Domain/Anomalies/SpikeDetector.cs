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
    double AbsoluteDeviation,
    double? ModifiedZScore,
    SpikeDirection Direction,
    int BaselineSampleCount,
    double DetectionThreshold,
    SpikeBaselineEvidence BeforeBaseline,
    SpikeBaselineEvidence AfterBaseline) : IAnomalyEvidence;

/// <summary>Reports bounded, local spike candidates without producing anomaly suggestions.</summary>
public static class SpikeDetector
{
    private const double ModifiedZFactor = 0.6745;
    private const double ZeroMadRelativeFloor = 1e-9;
    private const double ZeroMadAbsoluteScale = 1e-12;

    public static void DetectChannel(
        ITelemetryReader reader,
        ChannelDefinition channel,
        AnomalyScanOptions options,
        Action<SpikeEvidence> report,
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
        var window = options.SpikeBaselineWindowSize;
        var minimum = options.SpikeMinimumBaselineSamplesPerSide;
        var left = new double[window];
        var right = new double[window];
        var combined = new double[window * 2];
        var work = new double[window * 2];
        Episode episode = default;
        var active = false;
        var count = reader.SampleCount;

        for (long sequence = 0; sequence < count; sequence++)
        {
            if ((sequence & 255) == 0)
                cancellationToken.ThrowIfCancellationRequested();
            var sample = reader.Read(sequence);
            var value = sample.GetValue(channel.Id);
            if (value is not double observed || !double.IsFinite(observed))
            {
                Flush();
                continue;
            }

            var leftCount = ReadSide(reader, channel.Id, sequence, sample.Timestamp, -1, left, gapLimit, cancellationToken);
            var rightCount = ReadSide(reader, channel.Id, sequence, sample.Timestamp, 1, right, gapLimit, cancellationToken);
            if (leftCount < minimum || rightCount < minimum)
            {
                Flush();
                continue;
            }

            var leftStats = Summarize(left, leftCount, work);
            var rightStats = Summarize(right, rightCount, work);
            var leftDirection = observed.CompareTo(leftStats.Median);
            var rightDirection = observed.CompareTo(rightStats.Median);
            var leftStrength = Strength(observed, leftStats);
            var rightStrength = Strength(observed, rightStats);
            if (leftDirection == 0 || leftDirection != rightDirection ||
                leftStrength <= options.RobustZScoreThreshold || rightStrength <= options.RobustZScoreThreshold)
            {
                Flush();
                continue;
            }

            Array.Copy(left, 0, combined, 0, leftCount);
            Array.Copy(right, 0, combined, leftCount, rightCount);
            var total = leftCount + rightCount;
            var baseline = Summarize(combined, total, work);
            var direction = leftDirection > 0 ? SpikeDirection.AboveBaseline : SpikeDirection.BelowBaseline;
            var deviation = Math.Abs(observed - baseline.Median);
            var score = baseline.Mad > 0 && double.IsFinite(baseline.Mad) ? Strength(observed, baseline) : double.NaN;
            double? modifiedZ = double.IsFinite(score) ? Math.CopySign(score, leftDirection) : null;
            var before = new SpikeBaselineEvidence(leftStats.Median, leftStats.Mad, leftCount);
            var after = new SpikeBaselineEvidence(rightStats.Median, rightStats.Mad, rightCount);
            if (active &&
                (episode.EndSequence != sequence - 1 || episode.Direction != direction ||
                 CrossesBoundary(episode.EndTimestamp, sample.Timestamp, gapLimit)))
                Flush();
            if (!active)
            {
                episode = new Episode { StartSequence = sequence, StartTimestamp = sample.Timestamp,
                    Direction = direction, PeakSequence = sequence, PeakTimestamp = sample.Timestamp,
                    PeakValue = observed, BaselineMedian = baseline.Median, Mad = baseline.Mad,
                    Deviation = deviation, Score = modifiedZ, BaselineCount = total, Before = before, After = after };
                active = true;
            }
            else if (direction == SpikeDirection.AboveBaseline ? observed > episode.PeakValue : observed < episode.PeakValue)
            {
                episode.PeakSequence = sequence;
                episode.PeakTimestamp = sample.Timestamp;
                episode.PeakValue = observed;
                episode.BaselineMedian = baseline.Median;
                episode.Mad = baseline.Mad;
                episode.Deviation = deviation;
                episode.Score = modifiedZ;
                episode.BaselineCount = total;
                episode.Before = before;
                episode.After = after;
            }
            episode.EndSequence = sequence;
            episode.EndTimestamp = sample.Timestamp;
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
                episode.Before, episode.After));
            active = false;
        }
    }

    private struct Episode
    {
        public long StartSequence, EndSequence, PeakSequence;
        public TelemetryTimestamp StartTimestamp, EndTimestamp, PeakTimestamp;
        public double PeakValue, BaselineMedian, Mad, Deviation;
        public double? Score;
        public SpikeDirection Direction;
        public int BaselineCount;
        public SpikeBaselineEvidence Before, After;
    }

    private static int ReadSide(ITelemetryReader reader, Guid channelId, long sequence,
        TelemetryTimestamp timestamp, int direction, double[] destination, decimal? gapLimit,
        CancellationToken cancellationToken)
    {
        var count = 0;
        var previous = timestamp;
        while (count < destination.Length)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (direction < 0 && sequence == 0 || direction > 0 && sequence >= reader.SampleCount - 1)
                break;
            sequence += direction;
            var sample = reader.Read(sequence);
            var crosses = direction < 0
                ? CrossesBoundary(sample.Timestamp, previous, gapLimit)
                : CrossesBoundary(previous, sample.Timestamp, gapLimit);
            var value = sample.GetValue(channelId);
            if (crosses || value is not double number || !double.IsFinite(number))
                break;
            destination[count++] = number;
            previous = sample.Timestamp;
        }
        return count;
    }

    private static bool CrossesBoundary(TelemetryTimestamp earlier, TelemetryTimestamp later, decimal? gapLimit)
    {
        var difference = (decimal)later.UnixNanoseconds - earlier.UnixNanoseconds;
        return difference < 0 || (gapLimit.HasValue && difference > gapLimit.Value);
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

    private static double Strength(double value, (double Median, double Mad) stats)
    {
        var difference = Math.Abs(value - stats.Median);
        var scale = stats.Mad == 0
            ? Math.Max(Math.Abs(stats.Median), ZeroMadAbsoluteScale) * ZeroMadRelativeFloor
            : stats.Mad;
        if (double.IsInfinity(scale))
            return 0;
        if (double.IsInfinity(difference))
        {
            // Halving before subtraction avoids overflow for opposite extremes.
            return ModifiedZFactor * (Math.Abs(value / 2 - stats.Median / 2) / scale) * 2;
        }
        return ModifiedZFactor * (difference / scale);
    }
}
