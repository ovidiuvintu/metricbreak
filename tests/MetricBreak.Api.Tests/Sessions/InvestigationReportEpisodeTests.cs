using System.Globalization;
using MetricBreak.Api.Investigations;
using MetricBreak.Api.Recordings;
using MetricBreak.Api.Sessions;
using MetricBreak.Domain.Breakpoints;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class InvestigationReportEpisodeTests
{
    private static readonly Guid _channelId = Guid.NewGuid();
    private static readonly BreakpointExportSnapshot _rule =
        new(Guid.NewGuid(), "Slurry rate", "LessThan", 50, true);

    [Fact]
    public void Measure_ReportsMatchingRunWithFirstNonMatchingSample()
    {
        var readings = Enumerable.Range(0, 181)
            .Select(i => (double?)(i is >= 92 and < 134 ? i == 111 ? 43.4 : 48.4 : 72))
            .ToArray();
        var result = InvestigationReportEpisode.Measure(_rule, Window(readings), 92);

        Assert.NotNull(result);
        Assert.True(result.Complete);
        Assert.Equal(92, result.FirstIndex);
        Assert.Equal(133, result.LastIndex);
        Assert.Equal(134, result.ClearIndex);
        Assert.Equal(42m, result.DurationSeconds);
        Assert.Equal(111, result.ExtremeIndex);
        Assert.Equal(43.4, result.ExtremeValue);
    }

    [Fact]
    public void Measure_DoesNotCountTimeAcrossARecordingGap()
    {
        var window = Window([72, 45, 43, 72], seconds: [0, 1, 20, 21]) with
        {
            Discontinuities = [new("RecordingGap", 1, 2, "1000000000", "20000000000",
                "19000000000", "1000000000", "18000000000")],
        };

        var before = InvestigationReportEpisode.Measure(_rule, window, 1);
        Assert.NotNull(before);
        Assert.Equal(1, before.LastIndex);
        Assert.Null(before.ClearIndex);
        Assert.Null(before.DurationSeconds);

        var after = InvestigationReportEpisode.Measure(_rule, window, 2);
        Assert.NotNull(after);
        Assert.False(after.StartKnown);
        Assert.Null(after.DurationSeconds);
    }

    [Fact]
    public void Measure_MissingValueIsNotRecovery()
    {
        var result = InvestigationReportEpisode.Measure(_rule, Window([72, 45, null, 72]), 1);
        Assert.NotNull(result);
        Assert.Null(result.ClearIndex);
        Assert.Null(result.DurationSeconds);
    }

    [Fact]
    public void Measure_ClippedStartOrEndDoesNotImplyCompleteInterval()
    {
        var clippedStart = InvestigationReportEpisode.Measure(_rule, Window([42, 45, 72], start: 10), 10);
        Assert.NotNull(clippedStart);
        Assert.False(clippedStart.StartKnown);
        Assert.Null(clippedStart.DurationSeconds);

        var clippedEnd = InvestigationReportEpisode.Measure(_rule, Window([72, 42, 45], start: 10), 11);
        Assert.NotNull(clippedEnd);
        Assert.Null(clippedEnd.ClearIndex);
        Assert.Null(clippedEnd.DurationSeconds);
    }

    [Fact]
    public void Measure_DuplicateTimestampsKeepDistinctSamplesWithoutInventingTime()
    {
        var result = InvestigationReportEpisode.Measure(_rule, Window([72, 45, 42, 72], seconds: [0, 1, 1, 2]), 1);
        Assert.NotNull(result);
        Assert.Equal(2, result.LastIndex - result.FirstIndex + 1);
        Assert.Equal(1m, result.DurationSeconds);
    }

    [Fact]
    public void Measure_RespectsInclusiveInequality()
    {
        var result = InvestigationReportEpisode.Measure(_rule with { Operator = "LessThanOrEqual" },
            Window([72, 50, 49, 51]), 1);
        Assert.NotNull(result);
        Assert.Equal(2m, result.DurationSeconds);
    }

    [Fact]
    public void Measure_UnsupportedOrInconsistentRulesDoNotClaimAnInterval()
    {
        var window = Window([72, 45, 72]);
        Assert.Null(InvestigationReportEpisode.Measure(_rule, window, 0));
        Assert.Null(InvestigationReportEpisode.Measure(_rule with { Operator = "FallingEdge" }, window, 1));
        Assert.Null(InvestigationReportEpisode.Measure(_rule with
        {
            Stateful = new StatefulBreakpointOptions(MinHoldSeconds: 1),
        }, window, 1));
        Assert.Null(InvestigationReportEpisode.Measure(_rule with
        {
            Conditions = [new("Slurry rate", "LessThan", 50)],
        }, window, 1));
    }

    private static RecordingSampleWindowResponse Window(double?[] values, long start = 0, int[]? seconds = null)
    {
        var samples = values.Select((value, index) => new SampleRangeItemResponse(start + index,
            ((seconds?[index] ?? index) * 1_000_000_000L).ToString(CultureInfo.InvariantCulture),
            new Dictionary<Guid, double?> { [_channelId] = value })).ToArray();
        return new(Guid.NewGuid(), start, samples.Length, start + samples.Length,
            [new(_channelId, "Slurry rate", "bbl/min")], samples);
    }
}
