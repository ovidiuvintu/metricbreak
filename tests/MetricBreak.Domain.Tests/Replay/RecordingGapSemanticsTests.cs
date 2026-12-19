using MetricBreak.Domain.Breakpoints;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Replay;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Domain.Tests.Replay;

public sealed class RecordingGapSemanticsTests
{
    private static readonly Guid _channel = Guid.NewGuid();

    [Theory]
    [InlineData(ComparisonOperator.GreaterThan)]
    [InlineData(ComparisonOperator.RisingEdge)]
    [InlineData(ComparisonOperator.Changed)]
    public void ActualPostGapObservationsRetainPointwiseAndAdjacentObservationSemantics(ComparisonOperator op)
    {
        var session = Session(i => i == 15 ? 10 : 0);
        var rule = new ConditionalBreakpoint(Guid.NewGuid(), _channel, op, 5);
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
    public void StatefulHoldDoesNotQualifyAcrossRecordingGap(StatefulConditionKind kind)
    {
        var session = Session(i => i is 14 or 15 or 16 ? 10 : 0);
        var options = new StatefulBreakpointOptions(kind, MinHoldSamples: 2, MinHoldSeconds: 5,
            MinWindowSamples: 2, IgnoreZeroValues: true);
        var rule = new ConditionalBreakpoint(Guid.NewGuid(), _channel, ComparisonOperator.GreaterThan, 5, stateful: options);
        var breakpoints = new BreakpointCollection();
        breakpoints.Add(rule);
        Assert.Null(session.RunToBreakpoints(breakpoints));
        session.Seek(17);
        Assert.Null(session.RunBackwardToBreakpoints(breakpoints));
    }

    [Fact]
    public void ThresholdHoldResetsAtGapAndHitsAfterFiveContinuousSeconds()
    {
        var session = Session(
            [7_500, 8_500, 8_600, 8_700, 8_800, 8_900, 9_000, 9_100, 9_200],
            [0, 1, 2, 300, 301, 302, 303, 304, 305]);
        var options = new StatefulBreakpointOptions(MinHoldSeconds: 5);
        var rule = new ConditionalBreakpoint(Guid.NewGuid(), _channel, ComparisonOperator.GreaterThan, 8_000,
            stateful: options);
        var breakpoints = new BreakpointCollection();
        breakpoints.Add(rule);

        var hit = session.RunToBreakpoints(breakpoints);

        Assert.NotNull(hit);
        Assert.Equal(8, hit.Position.SequenceNumber);
    }

    private static ReplaySession Session(Func<int, double> value)
        => Session(Enumerable.Range(0, 30).Select(i => value(i)).ToArray(),
            Enumerable.Range(0, 30).Select(i => i + (i >= 15 ? 300L : 0)).ToArray());

    private static ReplaySession Session(IReadOnlyList<double> values, IReadOnlyList<long> seconds)
    {
        var id = Guid.NewGuid();
        var samples = values.Select((value, i) => new TelemetrySample(i,
            new TelemetryTimestamp(seconds[i] * 1_000_000_000L),
            new Dictionary<Guid, double?> { [_channel] = value }));
        return new ReplaySession(new Recording(id, "Gap semantics", new RecordingSource("test.csv", "hash", 0),
            DateTimeOffset.UtcNow), new InMemoryTelemetryReader(id, samples));
    }
}
