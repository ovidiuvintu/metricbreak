using System.Text.Json;
using System.Text.Json.Serialization;
using MetricBreak.Domain.Breakpoints;
using MetricBreak.Domain.Calculations;
using MetricBreak.Domain.Recordings;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Samples;

public sealed class FracTreatmentSampleTests
{
    [Theory]
    [InlineData("frac_stage_18_treatment.csv", true)]
    [InlineData("frac_stage_17_reference.csv", false)]
    public void BundledTreatment_ImportsTimelineAndMatchesExactNativeRules(string file, bool hasFaults)
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (root is not null && !File.Exists(Path.Combine(root.FullName, "MetricBreak.slnx")))
            root = root.Parent;
        Assert.NotNull(root);
        var samples = Path.Combine(root.FullName, "src", "MetricBreak.Web", "public", "samples");
        var imported = new CsvRecordingImporter().Import(Path.Combine(samples, file));
        Assert.Equal(5400L, imported.Reader.SampleCount);
        Assert.Equal(19, imported.Channels.Count);
        Assert.All(imported.Channels, channel => Assert.Equal(ChannelValueType.Numeric, channel.ValueType));
        Assert.Empty(imported.ImportIssues);
        Assert.Empty(imported.Continuity.Discontinuities);
        Assert.Equal(10, imported.Timeline.Stages.Count);
        Assert.Equal(16, imported.Timeline.Events.Count);
        Assert.Equal(4380L, imported.Timeline.Stages.Single(stage => stage.Name == "Shut-In & Pressure Fall-Off").SampleSequence);
        Assert.Equal(5280L, imported.Timeline.Events.Single(item => item.Name == "15-min shut-in").SampleSequence);

        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        options.Converters.Add(new JsonStringEnumConverter<StatefulConditionKind>());
        using var preset = JsonDocument.Parse(File.ReadAllText(Path.Combine(samples, "frac_treatment_presets.json")));
        var calculations = preset.RootElement.GetProperty("calculatedChannels").Deserialize<CalculatedChannel[]>(options)!;
        Assert.Equal(4, calculations.Length);
        var calculated = imported.WithCalculatedChannels(calculations);
        Assert.Equal(23, calculated.Channels.Count);
        var channels = calculated.Channels.ToDictionary(channel => channel.Name, channel => channel.Id);
        var expected = new Dictionary<string, int>(StringComparer.Ordinal)
        {
            ["Friction Reducer Underdelivery"] = 1150,
            ["Pump Trip"] = 1650,
            ["Pressure Sensor Freeze"] = 2729,
            ["Potential Screenout"] = 3480,
        };
        var rules = preset.RootElement.GetProperty("breakpoints").EnumerateArray().ToArray();
        Assert.Equal(expected.Count, rules.Length);
        foreach (var rule in rules)
        {
            var name = rule.GetProperty("name").GetString()!;
            var clauses = rule.GetProperty("conditions").EnumerateArray().Select(condition =>
                new BreakpointCondition(
                    channels[condition.GetProperty("channelName").GetString()!],
                    Enum.Parse<ComparisonOperator>(condition.GetProperty("operator").GetString()!),
                    condition.GetProperty("threshold").GetDouble(),
                    stateful: condition.TryGetProperty("stateful", out var state)
                        ? state.Deserialize<StatefulBreakpointOptions>(options)
                        : null)).ToArray();
            var breakpoint = new CompositeBreakpoint(Guid.NewGuid(),
                Enum.Parse<LogicalOperator>(rule.GetProperty("logicalOperator").GetString()!), clauses);
            var hits = StatefulBreakpointEvaluator.Compile(breakpoint, calculated.Reader.SampleCount,
                calculated.Reader.Read, imported.Continuity).HitSampleIndices;
            if (hasFaults)
                Assert.Equal(new[] { expected[name] }, hits);
            else
                Assert.Empty(hits);
        }
    }
}
