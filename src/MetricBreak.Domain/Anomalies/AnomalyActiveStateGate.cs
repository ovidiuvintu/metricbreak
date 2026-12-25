using MetricBreak.Domain.Breakpoints;
using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Anomalies;

/// <summary>One numeric comparison that must hold for a scan sample to count as active.</summary>
public sealed record AnomalyGateClause(Guid ChannelId, ComparisonOperator Operator, double Threshold)
{
    public AnomalyGateClause Validate()
    {
        if (ChannelId == Guid.Empty)
            throw new ArgumentOutOfRangeException(nameof(ChannelId));
        if (Operator is not (ComparisonOperator.GreaterThan or ComparisonOperator.GreaterThanOrEqual
            or ComparisonOperator.LessThan or ComparisonOperator.LessThanOrEqual
            or ComparisonOperator.Equal or ComparisonOperator.NotEqual))
            throw new ArgumentOutOfRangeException(nameof(Operator));
        if (!double.IsFinite(Threshold))
            throw new ArgumentOutOfRangeException(nameof(Threshold));
        return this;
    }
}

/// <summary>
/// Optional AND gate: spikes, step changes, and flatlines are kept only while every clause is true.
/// Dropouts and recording gaps stay ungated as data-quality findings.
/// </summary>
public sealed class AnomalyActiveStateGate
{
    public const int MaximumClauses = 4;
    public const long MaximumTransitionGraceNanoseconds = 86_400_000_000_000L;

    public AnomalyActiveStateGate(IEnumerable<AnomalyGateClause> clauses, long transitionGraceNanoseconds = 0)
    {
        ArgumentNullException.ThrowIfNull(clauses);
        if (transitionGraceNanoseconds is < 0 or > MaximumTransitionGraceNanoseconds)
            throw new ArgumentOutOfRangeException(nameof(transitionGraceNanoseconds));
        var snapshot = clauses.Select(static clause => clause ?? throw new ArgumentException("Gate clauses cannot contain null entries.", nameof(clauses)))
            .Select(static clause => clause.Validate()).ToArray();
        if (snapshot.Length is 0 or > MaximumClauses)
            throw new ArgumentOutOfRangeException(nameof(clauses));
        Clauses = Array.AsReadOnly(snapshot);
        TransitionGraceNanoseconds = transitionGraceNanoseconds;
    }

    public IReadOnlyList<AnomalyGateClause> Clauses { get; }
    public long TransitionGraceNanoseconds { get; }
}

/// <summary>Per-sample activity and transition-grace mask for an optional scan gate.</summary>
public sealed class AnomalyActiveStateMask
{
    private readonly bool[] _active;
    private readonly bool[] _grace;

    private AnomalyActiveStateMask(bool[] active, bool[] grace)
    {
        _active = active;
        _grace = grace;
    }

    public bool IsEligible(long sequence)
    {
        if ((ulong)sequence >= (ulong)_active.Length)
            return false;
        return _active[sequence] && !_grace[sequence];
    }

    public static AnomalyActiveStateMask Build(
        ITelemetryReader reader,
        AnomalyActiveStateGate gate,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(reader);
        ArgumentNullException.ThrowIfNull(gate);
        var count = reader.SampleCount;
        if (count < 0)
            throw new ArgumentOutOfRangeException(nameof(reader), "Sample count cannot be negative.");
        if (count > RecordingLimits.MaximumAnomalyScanSamples)
            throw new ArgumentOutOfRangeException(nameof(reader), RecordingLimits.AnomalyScanDescription);

        var length = checked((int)count);
        var active = new bool[length];
        var timestamps = new long[length];
        for (var sequence = 0; sequence < length; sequence++)
        {
            if ((sequence & 1023) == 0)
                cancellationToken.ThrowIfCancellationRequested();
            var sample = reader.Read(sequence);
            timestamps[sequence] = sample.Timestamp.UnixNanoseconds;
            active[sequence] = Matches(sample, gate.Clauses);
        }

        var grace = new bool[length];
        if (gate.TransitionGraceNanoseconds > 0 && length > 1)
        {
            var windows = new List<(decimal Start, decimal End)>();
            for (var sequence = 1; sequence < length; sequence++)
            {
                if (active[sequence] == active[sequence - 1])
                    continue;
                var earlier = Math.Min(timestamps[sequence - 1], timestamps[sequence]);
                var later = Math.Max(timestamps[sequence - 1], timestamps[sequence]);
                windows.Add(((decimal)earlier - gate.TransitionGraceNanoseconds,
                    (decimal)later + gate.TransitionGraceNanoseconds));
            }

            if (windows.Count > 0)
            {
                windows.Sort(static (left, right) => left.Start.CompareTo(right.Start));
                var merged = new List<(decimal Start, decimal End)>(windows.Count) { windows[0] };
                for (var index = 1; index < windows.Count; index++)
                {
                    var current = windows[index];
                    var last = merged[^1];
                    if (current.Start <= last.End)
                        merged[^1] = (last.Start, current.End > last.End ? current.End : last.End);
                    else
                        merged.Add(current);
                }

                for (var sequence = 0; sequence < length; sequence++)
                {
                    if ((sequence & 1023) == 0)
                        cancellationToken.ThrowIfCancellationRequested();
                    grace[sequence] = Contains(merged, timestamps[sequence]);
                }
            }
        }

        return new AnomalyActiveStateMask(active, grace);
    }

    private static bool Matches(TelemetrySample sample, IReadOnlyList<AnomalyGateClause> clauses)
    {
        foreach (var clause in clauses)
        {
            var value = sample.GetValue(clause.ChannelId);
            if (value is not double number || !double.IsFinite(number) ||
                !TypedConditionEvaluator.CompareNumeric(clause.Operator, number, clause.Threshold))
                return false;
        }
        return true;
    }

    private static bool Contains(List<(decimal Start, decimal End)> windows, long timestamp)
    {
        var value = (decimal)timestamp;
        var low = 0;
        var high = windows.Count - 1;
        while (low <= high)
        {
            var mid = low + ((high - low) / 2);
            var window = windows[mid];
            if (value < window.Start)
                high = mid - 1;
            else if (value > window.End)
                low = mid + 1;
            else
                return true;
        }
        return false;
    }
}
