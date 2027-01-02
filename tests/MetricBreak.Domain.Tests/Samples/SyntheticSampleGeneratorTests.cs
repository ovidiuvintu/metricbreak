using System.Globalization;
using System.Text.Json;
using MetricBreak.Domain.Breakpoints;
using MetricBreak.Domain.Calculations;
using MetricBreak.Domain.Recordings;
using MetricBreak.Ingestion.Csv;
using MetricBreak.SampleGenerator;

namespace MetricBreak.Domain.Tests.Samples;

public sealed class SyntheticSampleGeneratorTests
{
    public static TheoryData<string> DemoIds => new()
    {
        "frac-clean", "frac-pump-trip", "frac-screenout", "frac-cavitation",
        "frac-data-quality", "frac-multiple-faults", "frac-sensor-faults", "frac-recording-gaps", "frac-extended"
    };

    [Theory]
    [MemberData(nameof(DemoIds))]
    public void GeneratedDemo_ImportsAndMatchesIndependentRuleWindows(string id)
    {
        using TemporaryFolder folder = new();
        Scenario scenario = ScenarioCatalog.All().Single(item => item.Id == id);
        AnswerKey key = Assert.Single(ScenarioWriter.Generate([scenario], folder.Path));
        string path = System.IO.Path.Combine(folder.Path, ScenarioWriter.RecordingPath(scenario));
        Assert.Equal(File.ReadAllText(path), ScenarioWriter.RenderCsv(scenario));
        ImportedCsvRecording imported = new CsvRecordingImporter().Import(path);
        Assert.Equal((long)scenario.TickCount - (id is "frac-data-quality" or "frac-recording-gaps" ? 15 : 0), imported.Reader.SampleCount);
        Assert.Equal(scenario.Channels, imported.Channels.Select(channel => channel.Name));
        Assert.Equal(scenario.Units, imported.Channels.Select(channel => channel.Unit));
        Assert.All(imported.Channels, channel => Assert.Equal(ChannelValueType.Numeric, channel.ValueType));
        Assert.Equal(key.RecordingSha256, imported.Recording.Source.ContentHash);
        Assert.Empty(imported.ImportIssues);
        Assert.Equal(scenario.Timeline.Count(item => item.Type == "Stage"), imported.Timeline.Stages.Count);
        Assert.Equal(scenario.Timeline.Count(item => item.Type == "Event"), imported.Timeline.Events.Count);
        Assert.Equal(key.RecordedSamples, (int)imported.Reader.SampleCount);

        // Read the emitted JSON rather than only the in-memory preset.
        JsonSerializerOptions options = new(JsonSerializerDefaults.Web);
        string json = File.ReadAllText(System.IO.Path.Combine(folder.Path, ScenarioWriter.PresetPath(scenario)));
        ImportPreset preset = JsonSerializer.Deserialize<ImportPreset>(json, options)!;
        Assert.Equal(1, preset.SchemaVersion);
        using JsonDocument document = JsonDocument.Parse(json);
        CalculatedChannel[] calculations = document.RootElement.GetProperty("calculatedChannels")
            .Deserialize<CalculatedChannel[]>(options)!;
        ImportedCsvRecording calculated = imported.WithCalculatedChannels(calculations);
        Assert.Equal(imported.Channels.Count + calculations.Length, calculated.Channels.Count);
        Assert.Equal(imported.Reader.SampleCount, calculated.Reader.SampleCount);
        Assert.Equal(imported.Reader.Read(0).Timestamp, calculated.Reader.Read(0).Timestamp);

        Dictionary<string, Guid> channels = calculated.Channels.ToDictionary(channel => channel.Name, channel => channel.Id);
        foreach (Rule rule in preset.Breakpoints)
        {
            BreakpointCondition[] clauses = rule.Conditions.Select(condition => new BreakpointCondition(
                channels[condition.ChannelName], Enum.Parse<ComparisonOperator>(condition.Operator), (double)condition.Threshold)).ToArray();
            IBreakpoint breakpoint = clauses.Length == 1
                ? new ConditionalBreakpoint(Guid.NewGuid(), clauses[0].ChannelId, clauses[0].Operator, clauses[0].Threshold)
                : new CompositeBreakpoint(Guid.NewGuid(), Enum.Parse<LogicalOperator>(rule.LogicalOperator!), clauses);
            int[] hits = StatefulBreakpointEvaluator.Compile(breakpoint, calculated.Reader.SampleCount, calculated.Reader.Read,
                imported.Continuity).HitSampleIndices;
            int[] expected = key.Events.Where(item => item.BreakpointName == rule.Name)
                .SelectMany(item => Enumerable.Range(item.FirstRecordedSequence!.Value,
                    item.LastRecordedSequence!.Value - item.FirstRecordedSequence.Value + 1))
                .Distinct().Order().ToArray();
            Assert.Equal(expected, hits);
            if (expected.Length == 0) Assert.Contains(rule.Name, key.RulesExpectedNeverToMatch);
            else Assert.Equal(expected[0], key.Events.Where(item => item.BreakpointName == rule.Name)
                .Min(item => item.ExpectedFirstHitSequence)!.Value);
        }
    }

    [Fact]
    public void DataQuality_MapsNominalTicksToRecordedSequenceAndPreservesDuplicate()
    {
        using TemporaryFolder folder = new();
        Scenario scenario = ScenarioCatalog.All().Single(item => item.Id == "frac-data-quality");
        AnswerKey key = Assert.Single(ScenarioWriter.Generate([scenario], folder.Path));
        ImportedCsvRecording imported = new CsvRecordingImporter().Import(
            System.IO.Path.Combine(folder.Path, ScenarioWriter.RecordingPath(scenario)));
        EventTruth gap = Assert.Single(key.Events, item => item.Type == "RecordingGap");
        Assert.Equal(4860, gap.StartTick);
        Assert.Equal(4875, gap.EndTickExclusive);
        Assert.Null(gap.FirstRecordedSequence);
        Assert.Equal(4860, gap.NextRecordedSequence);
        Assert.Equal(16_000_000_000L, imported.Reader.Read(4860).Timestamp.UnixNanoseconds -
            imported.Reader.Read(4859).Timestamp.UnixNanoseconds);
        EventTruth duplicate = Assert.Single(key.Events, item => item.Type == "DuplicateTimestamp");
        Assert.Equal(6645, duplicate.FirstRecordedSequence);
        Assert.Equal(imported.Reader.Read(6644).Timestamp, imported.Reader.Read(6645).Timestamp);
        Guid suction = imported.Channels.Single(channel => channel.Name == "Suction_Pressure_psi").Id;
        for (int sequence = 4000; sequence < 4030; sequence++)
            Assert.Null(imported.Reader.Read(sequence).GetValue(suction));
        Guid temperature = imported.Channels.Single(channel => channel.Name == "Wellhead_Temp_F").Id;
        double? anchor = imported.Reader.Read(2999).GetValue(temperature);
        for (int sequence = 3000; sequence < 3120; sequence++)
            Assert.Equal(anchor, imported.Reader.Read(sequence).GetValue(temperature));
    }

    [Fact]
    public void Generation_IsCultureIndependentAndProtectsExistingOutputs()
    {
        using TemporaryFolder first = new();
        using TemporaryFolder second = new();
        Scenario[] scenarios = ScenarioCatalog.All().Where(item => item.Id is "frac-clean" or "frac-pump-trip").ToArray();
        CultureInfo prior = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("en-US");
            ScenarioWriter.Generate(scenarios, first.Path);
            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("de-DE");
            ScenarioWriter.Generate(scenarios.Reverse(), second.Path);
        }
        finally
        {
            CultureInfo.CurrentCulture = prior;
        }
        foreach (Scenario scenario in scenarios)
        {
            foreach (string relative in new[] { ScenarioWriter.RecordingPath(scenario), ScenarioWriter.AnswerKeyPath(scenario), ScenarioWriter.PresetPath(scenario) })
                Assert.Equal(File.ReadAllBytes(System.IO.Path.Combine(first.Path, relative)),
                    File.ReadAllBytes(System.IO.Path.Combine(second.Path, relative)));
        }

        string recording = System.IO.Path.Combine(first.Path, ScenarioWriter.RecordingPath(scenarios[0]));
        File.WriteAllText(recording, "unrelated existing bytes");
        string unrelated = System.IO.Path.Combine(first.Path, "do-not-touch.csv");
        File.WriteAllText(unrelated, "preserve");
        Assert.Throws<IOException>(() => ScenarioWriter.Generate(scenarios, first.Path));
        Assert.Equal("unrelated existing bytes", File.ReadAllText(recording));
        ScenarioWriter.Generate(scenarios, first.Path, replace: true);
        Assert.Equal("preserve", File.ReadAllText(unrelated));

        // Matched reference and faulty files share all readings outside the injected interval.
        Scenario clean = scenarios.Single(item => item.Id == "frac-clean");
        Scenario faulty = scenarios.Single(item => item.Id == "frac-pump-trip");
        for (int tick = 0; tick < clean.TickCount; tick++)
        {
            if (tick >= 3600 && tick < 3720) continue;
            Assert.Equal(clean.Row(tick)!.Values, faulty.Row(tick)!.Values);
        }
    }

    [Fact]
    public void Catalog_ContainsOnlyFracturingDemosAndPerformanceScenario()
    {
        var scenarios = ScenarioCatalog.All();
        Assert.Equal(10, scenarios.Count);
        Assert.Equal(9, scenarios.Count(item => item.Domain == "fracturing"));
        Assert.Equal("performance-max", Assert.Single(scenarios, item => item.Domain == "performance").Id);
        Assert.Equal(scenarios.Count, scenarios.Select(item => item.Id).Distinct(StringComparer.Ordinal).Count());
    }

    [Fact]
    public void PerformanceScenario_UsesExactlyTheSupportedRecordingLimits()
    {
        Scenario scenario = ScenarioCatalog.All().Single(item => item.Id == "performance-max");
        Assert.Equal(RecordingLimits.MaximumSamples, scenario.TickCount);
        Assert.Equal(RecordingLimits.MaximumChannels, scenario.Channels.Length);
        Assert.Equal(scenario.Channels.Length, scenario.Row(0)!.Values.Length);
        Assert.Equal(scenario.Channels.Length, scenario.Row(scenario.TickCount - 1)!.Values.Length);
        Assert.Empty(scenario.Events);
    }

    private sealed class TemporaryFolder : IDisposable
    {
        public string Path { get; } = System.IO.Path.Combine(System.IO.Path.GetTempPath(),
            "metricbreak-sample-tests-" + Guid.NewGuid().ToString("N"));
        public TemporaryFolder() => Directory.CreateDirectory(Path);
        public void Dispose() => Directory.Delete(Path, recursive: true);
    }
}
