using MetricBreak.Domain.Breakpoints;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Replay;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Breakpoints;

public sealed class StatefulBreakpointEvaluatorTests
{
    private static readonly Guid Channel = Guid.NewGuid();

    [Fact]
    public void ThresholdHold_IgnoresTransientSpikesAndRestartsAfterInvalidValues()
    {
        var samples = Samples(0, 10, 10, 10, 0, 10, 10, double.NaN, 10, null, 10, 10, 10, 10, 10);
        var rule = Rule(ComparisonOperator.GreaterThan, 5, new(MinHoldSamples: 3, MinHoldSeconds: 3));

        Assert.Equal(new[] { 13 }, StatefulBreakpointEvaluator.Evaluate(rule, samples));
    }

    [Fact]
    public void RateOfChange_MatchesPositiveAndNegativeRatesIndependently()
    {
        var samples = Samples(0, 5, 10, 15, 0, 0);
        var rate = new StatefulBreakpointOptions(StatefulConditionKind.RateOfChange);
        var positive = Rule(ComparisonOperator.GreaterThan, 4, rate with { MinHoldSeconds = 1 });
        var negative = Rule(ComparisonOperator.LessThan, -10, rate);
        var absolute = Rule(ComparisonOperator.GreaterThan, 10, rate with { UseAbsoluteRate = true });

        Assert.Equal(new[] { 2 }, StatefulBreakpointEvaluator.Evaluate(positive, samples));
        Assert.Equal(new[] { 4 }, StatefulBreakpointEvaluator.Evaluate(negative, samples));
        Assert.Equal(new[] { 4 }, StatefulBreakpointEvaluator.Evaluate(absolute, samples));
    }

    [Fact]
    public void Flatline_IgnoresZeroAndRestartsTheAnchorOutsideTolerance()
    {
        var samples = Samples(0, 0, 0, 20, 20.1, 20, 20.6, 20.7, 20.6);
        var rule = Rule(ComparisonOperator.Equal, 0,
            new(StatefulConditionKind.Flatline, FlatlineTolerance: 0.2, MinWindowSamples: 3));

        Assert.Equal(new[] { 5, 8 }, StatefulBreakpointEvaluator.Evaluate(rule, samples));
    }

    [Theory]
    [InlineData(LogicalOperator.And, 2)]
    [InlineData(LogicalOperator.Or, 1, 2, 3)]
    public void Composite_MatchesStatefulHitsAtTheSameSample(LogicalOperator op, params int[] expected)
    {
        var rule = new CompositeBreakpoint(Guid.NewGuid(), op,
        [
            new(Channel, ComparisonOperator.GreaterThan, 5, stateful: new(MinHoldSamples: 2)),
            new(Channel, ComparisonOperator.GreaterThan, 8)
        ]);

        Assert.Equal(expected, StatefulBreakpointEvaluator.Evaluate(rule, Samples(0, 9, 10, 11)));
    }

    [Theory]
    [InlineData("Wellhead_Pressure_psi", ComparisonOperator.Equal, 0, 2529, 2669)]
    [InlineData("Active_Pump_Count", ComparisonOperator.LessThan, -2, 3906, 3906)]
    [InlineData("Treating_Pressure_psi", ComparisonOperator.GreaterThan, 10, 8520, 8940)]
    public void ThreeHourCsv_TriageAndReplayDetectAuditedAnomalies(
        string channelName, ComparisonOperator op, double threshold, int from, int through)
    {
        const string file = "synthetic_frac_job_log_3hr_anomalies.csv";
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "samples", file)))
            directory = directory.Parent;
        Assert.NotNull(directory);

        var path = Path.Combine(directory.FullName, "samples", file);
        var imported = new CsvRecordingImporter().Import(path);
        var options = op switch
        {
            ComparisonOperator.Equal => new StatefulBreakpointOptions(StatefulConditionKind.Flatline),
            ComparisonOperator.LessThan => new(StatefulConditionKind.RateOfChange),
            _ => new(StatefulConditionKind.RateOfChange, MinHoldSeconds: 5, LookbackSamples: 30)
        };

        var scan = new CsvCatalogScanner().ScanPaths([new CsvCatalogSource(path, file, ReadLastWriteTime: false)],
            [new CsvTriageRule.Condition(channelName, op, threshold, null, options)]);
        var scanned = Assert.Single(scan.Files);
        Assert.Equal(CsvCatalogScanner.ScannedStatus, scanned.Status);
        var triage = Assert.Single(scanned.RuleResults!);
        Assert.Equal(CsvTriageRuleEvaluator.MatchedStatus, triage.Status);

        var channelId = imported.Channels.Single(channel => channel.Name == channelName).Id;
        var replay = new ReplaySession(imported.Recording, imported.Reader);
        var rule = new ConditionalBreakpoint(Guid.NewGuid(), channelId, op, threshold, stateful: options);
        var hit = Assert.Single(replay.FindBreakpointHitsInRange([rule], from, through + 1));
        Assert.InRange(hit.SampleSequence, from, through);
        Assert.True(hit.WindowStartSampleIndex <= hit.SampleSequence);
        Assert.Equal(triage.MatchCount,
            replay.FindBreakpointHitsInRange([rule], 0, imported.Reader.SampleCount).Count);
    }

    private static ConditionalBreakpoint Rule(ComparisonOperator op, double threshold, StatefulBreakpointOptions options) =>
        new(Guid.NewGuid(), Channel, op, threshold, stateful: options);

    private static TelemetrySample[] Samples(params double?[] values) =>
        values.Select((value, index) => new TelemetrySample(index, new TelemetryTimestamp(index * 1_000_000_000L),
            new Dictionary<Guid, double?> { [Channel] = value })).ToArray();
}
