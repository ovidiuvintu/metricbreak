using MetricBreak.Domain.Anomalies;

namespace MetricBreak.Domain.Recordings;

public sealed record RecordingDiscontinuity(
    string Classification,
    long PreviousSequence,
    long NextSequence,
    TelemetryTimestamp PreviousTimestamp,
    TelemetryTimestamp NextTimestamp,
    decimal ObservedIntervalNanoseconds,
    decimal? ExpectedIntervalNanoseconds,
    decimal? EstimatedExcessIntervalNanoseconds);

/// <summary>Stable chart policy, independent of anomaly scan filters and retained findings.</summary>
public sealed class RecordingContinuity
{
    public IReadOnlyList<RecordingDiscontinuity> Discontinuities { get; }
    public RecordingCadenceStatistics Cadence { get; }

    private RecordingContinuity(RecordingCadenceStatistics cadence, List<RecordingDiscontinuity> discontinuities)
    {
        Cadence = cadence;
        Discontinuities = discontinuities.AsReadOnly();
    }

    public static RecordingContinuity Analyze(ITelemetryReader reader, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(reader);
        var cadence = RecordingCadenceProfiler.Profile(reader, cancellationToken);
        var discontinuities = new List<RecordingDiscontinuity>();
        DropoutDetector.DetectRecordingGaps(reader, cadence, new AnomalyScanOptions(AnomalySensitivity.Balanced),
            gap => discontinuities.Add(new RecordingDiscontinuity("RecordingGap", gap.PreviousSequence, gap.NextSequence,
                gap.PreviousTimestamp, gap.NextTimestamp, gap.ObservedIntervalNanoseconds, gap.ExpectedIntervalNanoseconds,
                gap.ObservedIntervalNanoseconds - gap.ExpectedIntervalNanoseconds)), cancellationToken);
        if (cadence.OutOfOrderTimestampCount > 0)
        {
            for (long sequence = 1; sequence < reader.SampleCount; sequence++)
            {
                if ((sequence & 1023) == 0) cancellationToken.ThrowIfCancellationRequested();
                var previous = reader.Read(sequence - 1);
                var next = reader.Read(sequence);
                var interval = (decimal)next.Timestamp.UnixNanoseconds - previous.Timestamp.UnixNanoseconds;
                if (interval < 0)
                    discontinuities.Add(new RecordingDiscontinuity("BackwardTimestamp", sequence - 1, sequence,
                        previous.Timestamp, next.Timestamp, interval, null, null));
            }
        }
        cancellationToken.ThrowIfCancellationRequested();
        discontinuities.Sort((left, right) => left.NextSequence.CompareTo(right.NextSequence));
        return new RecordingContinuity(cadence, discontinuities);
    }

    /// <summary>Includes boundaries touching either edge; no full-recording rescan.</summary>
    public IReadOnlyList<RecordingDiscontinuity> InRange(long start, long endExclusive)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(start);
        ArgumentOutOfRangeException.ThrowIfLessThan(endExclusive, start);
        if (start == endExclusive) return [];
        var low = 0;
        var high = Discontinuities.Count;
        while (low < high)
        {
            var middle = low + (high - low) / 2;
            if (Discontinuities[middle].NextSequence < start) low = middle + 1;
            else high = middle;
        }
        var result = new List<RecordingDiscontinuity>();
        for (var index = low; index < Discontinuities.Count && Discontinuities[index].PreviousSequence < endExclusive; index++)
            result.Add(Discontinuities[index]);
        return result.AsReadOnly();
    }
}
