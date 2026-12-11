using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Anomalies;

/// <summary>Evidence of an unusually stable channel, not confirmation of a sensor fault.</summary>
public sealed record FlatlineEvidence(
    Guid ChannelId,
    long StartSequence,
    TelemetryTimestamp StartTimestamp,
    long EndSequence,
    TelemetryTimestamp EndTimestamp,
    long TriggerSequence,
    TelemetryTimestamp TriggerTimestamp,
    double RepresentativeValue,
    long SampleCount,
    decimal ElapsedNanoseconds,
    double Tolerance,
    int PriorChangeCount,
    int PriorIntervalCount,
    double MedianPriorChange) : IAnomalyEvidence;

/// <summary>Reports stable episodes only when recent channel history demonstrates variation.</summary>
public static class FlatlineDetector
{
    public static void DetectChannel(
        ITelemetryReader reader,
        ChannelDefinition channel,
        AnomalyScanOptions options,
        Action<FlatlineEvidence> report,
        RecordingCadenceStatistics? cadence = null,
        ChannelStatistics? statistics = null,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(reader);
        ArgumentNullException.ThrowIfNull(channel);
        ArgumentNullException.ThrowIfNull(options);
        ArgumentNullException.ThrowIfNull(report);
        if (channel.ValueType != ChannelValueType.Numeric)
            throw new ArgumentException("A numeric channel is required.", nameof(channel));
        cancellationToken.ThrowIfCancellationRequested();
        statistics ??= ChannelStatisticsProfiler.Profile(reader, channel, cancellationToken);
        if (statistics.ChannelId != channel.Id || statistics.TotalSampleCount != reader.SampleCount)
            throw new ArgumentException("Channel statistics must match the reader and channel.", nameof(statistics));
        if (statistics.ValidSampleCount == 0 || statistics.IsConstant)
            return;
        cadence ??= RecordingCadenceProfiler.Profile(reader, cancellationToken);
        var interval = cadence.MedianPositiveIntervalNanoseconds;
        if (interval is <= 0 or > ulong.MaxValue)
            throw new ArgumentOutOfRangeException(nameof(cadence), "Median cadence must be a possible positive timestamp interval.");
        var gapLimit = interval * (decimal)options.SamplingGapMultiplier;
        var changes = new double[options.FlatlineVariabilityWindowSize];
        var work = new double[changes.Length];
        var changeIndex = 0;
        var historyCount = 0;
        var hasPrevious = false;
        var active = false;
        double previousValue = 0, anchor = 0, tolerance = 0, medianChange = 0;
        int priorChangeCount = 0, priorIntervalCount = 0;
        TelemetryTimestamp previousTime = default, startTime = default, endTime = default, triggerTime = default;
        long start = 0, end = 0, trigger = 0, length = 0;

        for (long sequence = 0; sequence < reader.SampleCount; sequence++)
        {
            if ((sequence & 1023) == 0)
                cancellationToken.ThrowIfCancellationRequested();
            var sample = reader.Read(sequence);
            var value = sample.GetValue(channel.Id);
            if (value is not double number || !double.IsFinite(number))
            {
                Flush();
                ResetHistory();
                continue;
            }

            if (hasPrevious)
            {
                var elapsed = (decimal)sample.Timestamp.UnixNanoseconds - previousTime.UnixNanoseconds;
                if (elapsed < 0 || (gapLimit.HasValue && elapsed > gapLimit.Value))
                {
                    Flush();
                    ResetHistory();
                }
            }

            if (!active || Math.Abs(number - anchor) > tolerance)
            {
                Flush();
                priorIntervalCount = historyCount;
                priorChangeCount = 0;
                for (var index = 0; index < historyCount; index++)
                {
                    if (changes[index] > 0 && double.IsFinite(changes[index]))
                        work[priorChangeCount++] = changes[index];
                }
                Array.Sort(work, 0, priorChangeCount);
                medianChange = priorChangeCount == 0 ? 0 : RobustStatistics.MedianSorted(work, priorChangeCount);
                var ulp = number == double.MaxValue
                    ? number - Math.BitDecrement(number)
                    : Math.BitIncrement(number) - number;
                tolerance = Math.Max(medianChange * options.FlatlineToleranceFraction, ulp * 2);
                anchor = number;
                start = end = sequence;
                startTime = endTime = sample.Timestamp;
                length = 1;
                active = true;
            }
            else
            {
                end = sequence;
                endTime = sample.Timestamp;
                length++;
                if (length == options.MinimumFlatlineSamples)
                {
                    trigger = sequence;
                    triggerTime = sample.Timestamp;
                }
            }

            if (hasPrevious)
            {
                changes[changeIndex] = Math.Abs(number - previousValue);
                changeIndex = (changeIndex + 1) % changes.Length;
                historyCount = Math.Min(historyCount + 1, changes.Length);
            }
            previousValue = number;
            previousTime = sample.Timestamp;
            hasPrevious = true;
        }
        cancellationToken.ThrowIfCancellationRequested();
        Flush();
        cancellationToken.ThrowIfCancellationRequested();

        void Flush()
        {
            if (active && length >= options.MinimumFlatlineSamples &&
                priorChangeCount >= options.FlatlineMinimumChangedSamples)
            {
                cancellationToken.ThrowIfCancellationRequested();
                report(new FlatlineEvidence(channel.Id, start, startTime, end, endTime, trigger, triggerTime,
                    anchor, length, (decimal)endTime.UnixNanoseconds - startTime.UnixNanoseconds,
                    tolerance, priorChangeCount, priorIntervalCount, medianChange));
            }
            active = false;
        }

        void ResetHistory()
        {
            hasPrevious = false;
            historyCount = 0;
            changeIndex = 0;
        }
    }
}
