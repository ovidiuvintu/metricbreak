using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Anomalies;

/// <summary>Durations and intervals are expressed in nanoseconds.</summary>
public sealed record RecordingCadenceStatistics(
    decimal? DurationNanoseconds,
    decimal? MedianPositiveIntervalNanoseconds,
    decimal? MinimumPositiveIntervalNanoseconds,
    decimal? MaximumPositiveIntervalNanoseconds,
    long DuplicateTimestampCount,
    long OutOfOrderTimestampCount,
    bool MedianIsApproximate);

public static class RecordingCadenceProfiler
{
    public static RecordingCadenceStatistics Profile(ITelemetryReader reader,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(reader);
        cancellationToken.ThrowIfCancellationRequested();
        var reservoir = new DeterministicSample<decimal>();
        var seen = new HashSet<long>();
        long? previous = null, earliest = null, latest = null;
        long duplicates = 0, outOfOrder = 0, positive = 0;
        decimal minimum = 0, maximum = 0;
        for (long sequence = 0; sequence < reader.SampleCount; sequence++)
        {
            if ((sequence & 1023) == 0)
                cancellationToken.ThrowIfCancellationRequested();
            var timestamp = reader.Read(sequence).Timestamp.UnixNanoseconds;
            if (!seen.Add(timestamp))
                duplicates++;
            earliest = earliest is null ? timestamp : Math.Min(earliest.Value, timestamp);
            latest = latest is null ? timestamp : Math.Max(latest.Value, timestamp);
            if (previous is long prior)
            {
                var interval = (decimal)timestamp - prior;
                if (interval < 0)
                    outOfOrder++;
                else if (interval > 0)
                {
                    positive++;
                    if (positive == 1)
                        minimum = maximum = interval;
                    else
                    {
                        minimum = Math.Min(minimum, interval);
                        maximum = Math.Max(maximum, interval);
                    }
                    reservoir.Add(interval);
                }
            }
            previous = timestamp;
        }
        cancellationToken.ThrowIfCancellationRequested();
        decimal? duration = earliest is long first ? (decimal)latest!.Value - first : null;
        if (positive == 0)
            return new RecordingCadenceStatistics(duration, null, null, null, duplicates, outOfOrder, false);
        reservoir.Sort();
        var middle = reservoir.Length / 2;
        var median = (reservoir.Length & 1) != 0
            ? reservoir.Values[middle]
            : (reservoir.Values[middle - 1] + reservoir.Values[middle]) / 2;
        return new RecordingCadenceStatistics(duration, median, minimum, maximum, duplicates, outOfOrder,
            positive > DeterministicSample<decimal>.Capacity);
    }
}
