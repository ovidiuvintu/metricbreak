using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Breakpoints;

public static class StatefulBreakpointEvaluator
{
    public static bool IsStateful(IBreakpoint breakpoint) => breakpoint switch
    {
        FrozenRowBreakpoint => true,
        ConditionalBreakpoint condition => condition.Stateful?.RequiresHistory == true,
        CompositeBreakpoint composite => composite.Conditions.Any(condition => condition.Stateful?.RequiresHistory == true),
        _ => false
    };

    public static int[] Evaluate(IBreakpoint breakpoint, IReadOnlyList<TelemetrySample> samples) =>
        Compile(breakpoint, samples.Count, index => samples[(int)index]).HitSampleIndices;

    public static CompiledHits Compile(
        IBreakpoint breakpoint, long count, Func<long, TelemetrySample> read,
        RecordingContinuity? continuity = null,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(read);
        if (count < 0)
            throw new ArgumentOutOfRangeException(nameof(count));
        continuity ??= RecordingContinuity.Analyze(new DelegateTelemetryReader(count, read));
        if (breakpoint is FrozenRowBreakpoint frozen)
            return CompileFrozenRow(frozen, checked((int)count), read, continuity, cancellationToken);

        var clauses = breakpoint switch
        {
            ConditionalBreakpoint condition => [new BreakpointCondition(
                condition.ChannelId, condition.Operator, condition.Threshold, condition.ExpectedValue, condition.Stateful)],
            CompositeBreakpoint composite => composite.Conditions.ToArray(),
            _ => throw new ArgumentException("Expected a conditional or composite breakpoint.", nameof(breakpoint))
        };

        var trackers = clauses.Select(clause => new ClauseTracker(clause)).ToArray();
        var matches = new bool[clauses.Length];
        var indices = new List<int>();
        var details = new Dictionary<int, HitDetails>();
        var discontinuityStarts = continuity?.Discontinuities.Select(item => item.NextSequence).ToHashSet() ?? [];
        var oneShot = IsStateful(breakpoint);
        var previouslyMatched = false;
        TelemetrySample? previous = null;
        for (var index = 0; index < checked((int)count); index++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var sample = read(index);
            var discontinuity = discontinuityStarts.Contains(index);
            if (discontinuity)
                previouslyMatched = false;
            if (previous is not null && sample.Timestamp.UnixNanoseconds < previous.Timestamp.UnixNanoseconds)
                previouslyMatched = false;

            int? windowStart = null;
            var edgeMatched = false;
            for (var clause = 0; clause < trackers.Length; clause++)
            {
                matches[clause] = trackers[clause].Advance(index, sample, previous, discontinuity);
                if (matches[clause] && trackers[clause].WindowStart is int start)
                    windowStart = Math.Min(windowStart ?? start, start);
                if (matches[clause] && clauses[clause].Operator is
                    (ComparisonOperator.Changed or ComparisonOperator.RisingEdge or ComparisonOperator.FallingEdge))
                    edgeMatched = true;
            }

            var matched = breakpoint is CompositeBreakpoint { LogicalOperator: LogicalOperator.Or }
                ? Array.Exists(matches, value => value)
                : Array.TrueForAll(matches, value => value);
            // Stateful clauses stay satisfied throughout their qualifying streak.
            // Emit on entry to the combined condition, but keep explicit edges as events.
            var enteringCondition = breakpoint is ConditionalBreakpoint
                ? trackers[0].JustQualified
                : !previouslyMatched;
            if (matched && (!oneShot || enteringCondition || edgeMatched))
            {
                indices.Add(index);
                details.Add(index, new HitDetails((bool[])matches.Clone(), windowStart,
                    trackers.Select(tracker => tracker.ObservedRate).ToArray()));
            }
            previouslyMatched = matched;
            previous = sample;
        }
        return new CompiledHits(indices.ToArray(), details);
    }

    private static CompiledHits CompileFrozenRow(
        FrozenRowBreakpoint breakpoint, int count, Func<long, TelemetrySample> read,
        RecordingContinuity? continuity,
        CancellationToken cancellationToken)
    {
        var detector = new FrozenRowDetector(breakpoint.Channels, breakpoint.MinimumSeconds);
        var indices = new List<int>();
        var details = new Dictionary<int, HitDetails>();
        var discontinuityStarts = continuity?.Discontinuities.Select(item => item.NextSequence).ToHashSet() ?? [];
        for (var index = 0; index < count; index++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var discontinuity = discontinuityStarts.Contains(index);
            if (detector.Observe(read(index), discontinuity) is not { } hit)
                continue;

            indices.Add(index);
            details.Add(index, new HitDetails([], checked((int)hit.StartSequence), [],
                hit.ElapsedNanoseconds / 1_000_000_000d));
        }

        return new CompiledHits(indices.ToArray(), details);
    }

    public sealed record CompiledHits(int[] HitSampleIndices, IReadOnlyDictionary<int, HitDetails> Details);

    public sealed record HitDetails(bool[] ClauseMatches, int? WindowStartSampleIndex, double?[] ObservedRates, double? ElapsedSeconds = null);

    private sealed class ClauseTracker(BreakpointCondition clause)
    {
        private readonly Queue<(int Index, TelemetryTimestamp Time, double Value)> _lookback = new();
        private int _streakStart;
        private int _windowStart;
        private int _count;
        private TelemetryTimestamp _startedAt;
        private bool _qualified;
        private double _anchor;

        public int? WindowStart { get; private set; }
        public double? ObservedRate { get; private set; }
        public bool JustQualified { get; private set; }

        public bool Advance(int index, TelemetrySample sample, TelemetrySample? previous, bool discontinuity)
        {
            WindowStart = null;
            ObservedRate = null;
            JustQualified = false;
            if (clause.Stateful is not { RequiresHistory: true } options)
                return Matches(sample, previous);
            if (discontinuity)
            {
                _lookback.Clear();
                Reset();
            }
            if (previous is not null && sample.Timestamp.UnixNanoseconds < previous.Timestamp.UnixNanoseconds)
            {
                _lookback.Clear();
                Reset();
            }

            var start = index;
            bool matched;
            switch (options.Kind)
            {
                case StatefulConditionKind.RateOfChange:
                    matched = EvaluateRateOfChange(index, sample, options, out start);
                    break;
                case StatefulConditionKind.Flatline:
                    matched = EvaluateFlatline(sample, options);
                    break;
                default:
                    matched = Matches(sample, previous);
                    break;
            }

            if (!matched)
            {
                Reset();
                return false;
            }

            if (_count++ == 0)
            {
                _streakStart = index;
                _windowStart = start;
                _startedAt = sample.Timestamp;
            }

            var minimum = Math.Max(options.MinHoldSamples ?? 1,
                options.Kind == StatefulConditionKind.Flatline ? options.MinWindowSamples : 1);
            if (_count < minimum ||
                Seconds(sample.Timestamp, _startedAt) < (options.MinHoldSeconds ?? 0))
                return false;

            JustQualified = !_qualified;
            _qualified = true;
            WindowStart = options.Kind == StatefulConditionKind.RateOfChange ? _windowStart : _streakStart;
            return true;
        }

        private bool Matches(TelemetrySample sample, TelemetrySample? previous) =>
            TypedConditionEvaluator.Evaluate(clause.ChannelId, clause.Operator, clause.Threshold,
                clause.ExpectedValue, sample, previous);

        private bool EvaluateRateOfChange(int index, TelemetrySample sample, StatefulBreakpointOptions options, out int start)
        {
            start = index;
            if (sample.GetValue(clause.ChannelId) is not double value || !double.IsFinite(value))
            {
                _lookback.Clear();
                return false;
            }

            _lookback.Enqueue((index, sample.Timestamp, value));
            if (_lookback.Count <= options.LookbackSamples)
                return false;

            var earlier = _lookback.Dequeue();
            var seconds = Seconds(sample.Timestamp, earlier.Time);
            if (seconds <= 0)
                return false;

            var rate = (value - earlier.Value) / seconds;
            rate = options.UseAbsoluteRate ? Math.Abs(rate) : rate;
            if (!double.IsFinite(rate))
                return false;

            start = earlier.Index;
            ObservedRate = rate;
            return TypedConditionEvaluator.CompareNumeric(clause.Operator, rate, clause.Threshold);
        }

        private bool EvaluateFlatline(TelemetrySample sample, StatefulBreakpointOptions options)
        {
            if (sample.GetValue(clause.ChannelId) is not double value || !double.IsFinite(value) ||
                options.IgnoreZeroValues && value == 0)
                return false;

            if (_count == 0 || Math.Abs(value - _anchor) > options.FlatlineTolerance)
            {
                Reset();
                _anchor = value;
            }
            return true;
        }

        private void Reset()
        {
            _count = 0;
            _qualified = false;
        }

        private static double Seconds(TelemetryTimestamp later, TelemetryTimestamp earlier) =>
            TelemetryTimestamp.DifferenceInNanoseconds(later, earlier) / 1_000_000_000d;
    }

    private sealed class DelegateTelemetryReader(long count, Func<long, TelemetrySample> read) : IConcurrentTelemetryReader
    {
        public Guid RecordingId { get; } = Guid.NewGuid();
        public long SampleCount => count;
        public TelemetrySample Read(long sequenceNumber) => read(sequenceNumber);
    }
}
