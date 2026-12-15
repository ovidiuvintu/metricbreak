using MetricBreak.Domain.Breakpoints;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Replay;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Domain.Tests.Replay;

public sealed class RecordingGapSemanticsTests
{
    private static readonly Guid Channel = Guid.NewGuid();

    [Theory]
    [InlineData(ComparisonOperator.GreaterThan)]
    [InlineData(ComparisonOperator.RisingEdge)]
    [InlineData(ComparisonOperator.Changed)]
    public void ActualPostGapObservationsRetainPointwiseAndAdjacentObservationSemantics(ComparisonOperator op)
    {
        var session = Session(i => i == 15 ? 10 : 0);
        var rule = new ConditionalBreakpoint(Guid.NewGuid(), Channel, op, 5);
        var breakpoints = new BreakpointCollection();
        breakpoints.Add(rule);
        Assert.Equal(15, session.RunToBreakpoints(breakpoints)?.Position.SequenceNumber);
        session.Seek(16);
        Assert.Equal(15, session.RunBackwardToBreakpoints(breakpoints)?.Position.SequenceNumber);
        Assert.Equal(15, session.CurrentSample.SequenceNumber);
    }

    [Theory]
    [InlineData(StatefulConditionKind.None)]
    [InlineData(StatefulConditionKind.Flatline)]
    public void CharacterizesExistingElapsedWindowConcernInBothDirections(StatefulConditionKind kind)
    {
        var session = Session(i => i is 14 or 15 or 16 ? 10 : 0);
        var options = new StatefulBreakpointOptions(kind, MinHoldSamples: 2, MinHoldSeconds: 5,
            MinWindowSamples: 2, IgnoreZeroValues: true);
        var rule = new ConditionalBreakpoint(Guid.NewGuid(), Channel, ComparisonOperator.GreaterThan, 5, stateful: options);
        var breakpoints = new BreakpointCollection();
        breakpoints.Add(rule);
        // Characterization, not evidence that the condition held during the unobserved interval.
        Assert.Equal(15, session.RunToBreakpoints(breakpoints)?.Position.SequenceNumber);
        session.Seek(17);
        Assert.Equal(15, session.RunBackwardToBreakpoints(breakpoints)?.Position.SequenceNumber);
    }

    private static ReplaySession Session(Func<int, double> value)
    {
        var id = Guid.NewGuid();
        var samples = Enumerable.Range(0, 30).Select(i => new TelemetrySample(i,
            new TelemetryTimestamp((i + (i >= 15 ? 300L : 0)) * 1_000_000_000L),
            new Dictionary<Guid, double?> { [Channel] = value(i) }));
        return new ReplaySession(new Recording(id, "Gap semantics", new RecordingSource("test.csv", "hash", 0),
            DateTimeOffset.UtcNow), new InMemoryTelemetryReader(id, samples));
    }
}
