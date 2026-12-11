using MetricBreak.Domain.Analysis;
using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Anomalies;

/// <summary>Evidence for a contiguous run of invalid values in one numeric channel.</summary>
public sealed record ChannelDropoutEvidence(
    Guid ChannelId,
    long StartSequence,
    long EndSequence,
    TelemetryTimestamp StartTimestamp,
    TelemetryTimestamp EndTimestamp,
    long InvalidSampleCount,
    decimal? ObservedDurationNanoseconds,
    long? RecoverySequence,
    TelemetryTimestamp? RecoveryTimestamp) : IAnomalyEvidence;

/// <summary>A gap between two observed samples, not a range of invented samples.</summary>
public sealed record RecordingGapEvidence(
    long PreviousSequence,
    long NextSequence,
    TelemetryTimestamp PreviousTimestamp,
    TelemetryTimestamp NextTimestamp,
    decimal ExpectedIntervalNanoseconds,
    decimal ObservedIntervalNanoseconds,
    long? EstimatedMissingSampleCount,
    double CadenceRegularity) : IAnomalyEvidence;

/// <summary>
/// Detects missing numeric values and unexpectedly long intervals. Findings are delivered
/// as they are found so callers can bound retained memory.
/// </summary>
public static class DropoutDetector
{
    // A small number of observations is not enough to establish a representative cadence.
    private const long MinimumPositiveIntervals = 8;
    private const decimal RegularIntervalLowerFactor = 0.8m;
    private const decimal RegularIntervalUpperFactor = 1.2m;

    public static void DetectChannel(
        ITelemetryReader reader,
        ChannelDefinition channel,
        Action<ChannelDropoutEvidence> report,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(reader);
        ArgumentNullException.ThrowIfNull(channel);
        ArgumentNullException.ThrowIfNull(report);
        if (channel.ValueType != ChannelValueType.Numeric)
            throw new ArgumentException("A numeric channel is required.", nameof(channel));
        cancellationToken.ThrowIfCancellationRequested();

        var count = reader.SampleCount;
        long start = -1;
        long invalidCount = 0;
        TelemetryTimestamp startTime = default, lastTime = default;
        bool monotonic = true;
        for (long sequence = 0; sequence < count; sequence++)
        {
            if ((sequence & 1023) == 0)
                cancellationToken.ThrowIfCancellationRequested();
            var sample = reader.Read(sequence);
            var value = sample.GetValue(channel.Id);
            if (value is not double number || !double.IsFinite(number))
            {
                if (start < 0)
                {
                    start = sequence;
                    startTime = sample.Timestamp;
                    monotonic = true;
                }
                else if (sample.Timestamp.CompareTo(lastTime) < 0)
                {
                    monotonic = false;
                }
                lastTime = sample.Timestamp;
                invalidCount++;
            }
            else if (start >= 0)
            {
                cancellationToken.ThrowIfCancellationRequested();
                report(CreateChannelEvidence(channel.Id, start, sequence - 1, startTime, lastTime,
                    invalidCount, monotonic, sequence, sample.Timestamp));
                start = -1;
                invalidCount = 0;
            }
        }

        cancellationToken.ThrowIfCancellationRequested();
        if (start >= 0)
            report(CreateChannelEvidence(channel.Id, start, count - 1, startTime, lastTime,
                invalidCount, monotonic, null, null));
        cancellationToken.ThrowIfCancellationRequested();
    }

    public static void DetectRecordingGaps(
        ITelemetryReader reader,
        RecordingCadenceStatistics cadence,
        AnomalyScanOptions options,
        Action<RecordingGapEvidence> report,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(reader);
        ArgumentNullException.ThrowIfNull(cadence);
        ArgumentNullException.ThrowIfNull(options);
        ArgumentNullException.ThrowIfNull(report);
        cancellationToken.ThrowIfCancellationRequested();
        if (cadence.MedianPositiveIntervalNanoseconds is not decimal median)
            return;
        if (median <= 0 || median > ulong.MaxValue)
            throw new ArgumentOutOfRangeException(nameof(cadence), "The median interval must be a possible positive timestamp difference.");

        var count = reader.SampleCount;
        long positiveCount = 0, regularCount = 0;
        long? previous = null;
        for (long sequence = 0; sequence < count; sequence++)
        {
            if ((sequence & 1023) == 0)
                cancellationToken.ThrowIfCancellationRequested();
            var current = reader.Read(sequence).Timestamp.UnixNanoseconds;
            if (previous is long prior)
            {
                var interval = (decimal)current - prior;
                if (interval > 0)
                {
                    positiveCount++;
                    if (interval >= median * RegularIntervalLowerFactor && interval <= median * RegularIntervalUpperFactor)
                        regularCount++;
                }
            }
            previous = current;
        }

        cancellationToken.ThrowIfCancellationRequested();
        if (positiveCount < MinimumPositiveIntervals ||
            regularCount / (double)positiveCount < SamplingHealthAnalyzer.ConfirmedCadenceShare)
            return;

        var regularity = regularCount / (double)positiveCount;
        previous = null;
        var previousWasBackward = false;
        var threshold = median * (decimal)options.SamplingGapMultiplier;
        for (long sequence = 0; sequence < count; sequence++)
        {
            if ((sequence & 1023) == 0)
                cancellationToken.ThrowIfCancellationRequested();
            var current = reader.Read(sequence).Timestamp.UnixNanoseconds;
            if (previous is long prior)
            {
                var interval = (decimal)current - prior;
                var nextIsBackward = interval > threshold && sequence + 1 < count &&
                    reader.Read(sequence + 1).Timestamp.UnixNanoseconds < current;
                if (interval > threshold && !previousWasBackward && !nextIsBackward)
                {
                    var estimated = decimal.Round(interval / median, 0, MidpointRounding.AwayFromZero) - 1;
                    long? missing = estimated <= long.MaxValue ? (long)estimated : null;
                    cancellationToken.ThrowIfCancellationRequested();
                    report(new RecordingGapEvidence(sequence - 1, sequence, new TelemetryTimestamp(prior),
                        new TelemetryTimestamp(current), median, interval, missing, regularity));
                }
                previousWasBackward = interval < 0;
            }
            previous = current;
        }
        cancellationToken.ThrowIfCancellationRequested();
    }

    private static ChannelDropoutEvidence CreateChannelEvidence(
        Guid channelId, long start, long end, TelemetryTimestamp startTime, TelemetryTimestamp endTime,
        long count, bool monotonic, long? recovery, TelemetryTimestamp? recoveryTime) =>
        new(channelId, start, end, startTime, endTime, count,
            monotonic ? (decimal)endTime.UnixNanoseconds - startTime.UnixNanoseconds : null,
            recovery, recoveryTime);
}
