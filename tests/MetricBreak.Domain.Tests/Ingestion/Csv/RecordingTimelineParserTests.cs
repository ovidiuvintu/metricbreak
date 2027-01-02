using System.Globalization;
using System.Text;
using MetricBreak.Domain.Recordings;
using MetricBreak.Ingestion.Csv;
using MetricBreak.SampleGenerator;

namespace MetricBreak.Domain.Tests.Ingestion.Csv;

public sealed class RecordingTimelineParserTests
{
    private static readonly DateTimeOffset Start = new(2026, 11, 22, 8, 0, 0, TimeSpan.Zero);

    private static string RepositoryPath(params string[] relativePath)
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (root is not null && !File.Exists(Path.Combine(root.FullName, "MetricBreak.slnx")))
            root = root.Parent;
        Assert.NotNull(root);
        return Path.Combine(root.FullName, Path.Combine(relativePath));
    }

    [Fact]
    public void Parse_GeneratedFracturingTimeline_ImportsTelemetryAndAnnotations()
    {
        var parsed = ParseGenerated("frac-clean");
        Assert.Equal(10_800, parsed.Samples.Count);
        Assert.False(parsed.Timeline.IsEmpty);
        Assert.Single(parsed.Timeline.Events);
        Assert.Equal(8, parsed.Timeline.Stages.Count);
        var complete = Assert.Single(parsed.Timeline.Events, item => item.Name == "Recording complete");
        Assert.Equal(10_799, complete.SampleSequence);
        Assert.Equal("End of synthetic treatment.", complete.Description);
        var stage = Assert.Single(parsed.Timeline.Stages, item => item.Name == "Proppant 1.5 ppg");
        Assert.Equal(3000, stage.SampleSequence);
        Assert.Equal("Planned surface concentration step.", stage.Description);
    }

    [Fact]
    public void Parse_PumpTripTimelineFile_ImportsDescriptions()
    {
        var path = RepositoryPath("samples", "metricbreak_treatments_33_to_35_anomalies", "metricbreak_treatment_33_3hr_pump_trip.csv");
        using var reader = File.OpenText(path);
        var parsed = new IndexedCsvTelemetryParser().Parse(reader);
        Assert.Equal(10_800, parsed.Samples.Count);
        Assert.False(parsed.Timeline.IsEmpty);
        var started = Assert.Single(parsed.Timeline.Events, item => item.Name == "Treatment Start (Pumps Online)");
        Assert.Equal("Controlled treatment ramp begins.", started.Description);
    }

    [Fact]
    public void Parse_TelemetryAndQuotedAnnotations_ImportsAllEventsAndStages()
    {
        // Purpose-built annotation fixture: independent counts and exact
        // descriptions including comma and escaped quotes in the CSV fields.
        var csv = TelemetryRows(20, "yyyy-MM-dd'T'HH:mm:ss'Z'");
        csv.AppendLine().AppendLine("Timestamp,Type,Name,Description");
        for (var i = 0; i < 11; i++)
            csv.AppendLine(FormattableString.Invariant(
                $"{Start.AddSeconds(i):yyyy-MM-dd'T'HH:mm:ss'Z'},Event,Event {i},\"Pressure drop, then \"\"recovery\"\"\""));
        for (var i = 0; i < 7; i++)
            csv.AppendLine(FormattableString.Invariant(
                $"{Start.AddSeconds(i * 2):yyyy-MM-dd'T'HH:mm:ss'Z'},Stage,Stage {i},\"Stage note, verified\""));
        using var reader = new StringReader(csv.ToString());
        var parsed = new IndexedCsvTelemetryParser().Parse(reader);
        Assert.Equal(20, parsed.Samples.Count);
        Assert.Equal(11, parsed.Timeline.Events.Count);
        Assert.Equal(7, parsed.Timeline.Stages.Count);
        var breakdown = Assert.Single(parsed.Timeline.Events, item => item.Name == "Event 3");
        Assert.Equal("Pressure drop, then \"recovery\"", breakdown.Description);
        Assert.Equal(3, breakdown.SampleSequence);
        var stage = Assert.Single(parsed.Timeline.Stages, item => item.Name == "Stage 4");
        Assert.Equal("Stage note, verified", stage.Description);
        Assert.Equal(8, stage.SampleSequence);
    }

    [Fact]
    public void Parse_GeneratedFourHourData_AcceptsWallClockTimestamps()
    {
        using var reader = new StringReader(TelemetryRows(14_400, "yyyy-MM-dd HH:mm:ss").ToString());
        var parsed = new IndexedCsvTelemetryParser().Parse(reader);
        Assert.Equal(14_400, parsed.Samples.Count);
        Assert.Equal(TimestampOrigin.Unix, parsed.TimestampOrigin);
        Assert.Equal(TelemetryTimestamp.FromDateTimeOffset(Start), parsed.Samples[0].Timestamp);
        Assert.Equal(parsed.Samples[0].Timestamp.UnixNanoseconds + 14_399L * 1_000_000_000L,
            parsed.Samples[^1].Timestamp.UnixNanoseconds);
    }

    [Fact]
    public void Parse_TelemetryOnlyFile_HasEmptyTimeline()
    {
        using var reader = new StringReader(TelemetryRows(3, "yyyy-MM-dd'T'HH:mm:ss'Z'").ToString());
        var parsed = new IndexedCsvTelemetryParser().Parse(reader);
        Assert.Equal(3, parsed.Samples.Count);
        Assert.True(parsed.Timeline.IsEmpty);
    }

    [Fact]
    public void Parse_SubsecondTimeline_ResolvesExactTelemetrySamples()
    {
        using var reader = new StringReader("""
            Timestamp,Pressure
            2026-11-22T08:00:00.000Z,100
            2026-11-22T08:00:00.200Z,101
            2026-11-22T08:00:00.400Z,102
            2026-11-22T08:00:00.600Z,103
            2026-11-22T08:00:00.800Z,104
            2026-11-22T08:00:01.000Z,105

            Timestamp,Type,Name,Description
            2026-11-22T08:00:00.400Z,Stage,Pressure ramp,Subsecond stage marker
            2026-11-22T08:00:00.800Z,Event,Pressure observation,Subsecond event marker
            """);
        var parsed = new IndexedCsvTelemetryParser().Parse(reader);
        Assert.Equal(6, parsed.Samples.Count);
        Assert.Single(parsed.Channels);
        Assert.Equal(200_000_000L, parsed.Samples[1].Timestamp.UnixNanoseconds -
            parsed.Samples[0].Timestamp.UnixNanoseconds);
        var stage = Assert.Single(parsed.Timeline.Stages);
        var observation = Assert.Single(parsed.Timeline.Events);
        Assert.Equal(2, stage.SampleSequence);
        Assert.Equal(4, observation.SampleSequence);
        Assert.Equal(parsed.Samples[2].Timestamp.UnixNanoseconds, stage.TimestampNanoseconds);
        Assert.Equal(parsed.Samples[4].Timestamp.UnixNanoseconds, observation.TimestampNanoseconds);
        Assert.Equal("Subsecond stage marker", stage.Description);
        Assert.Equal("Subsecond event marker", observation.Description);
    }

    private static StringBuilder TelemetryRows(int count, string timestampFormat)
    {
        var csv = new StringBuilder("Timestamp,Pressure\n");
        for (var i = 0; i < count; i++)
            csv.Append(Start.AddSeconds(i).ToString(timestampFormat, CultureInfo.InvariantCulture))
                .Append(',').Append((100 + i % 10).ToString(CultureInfo.InvariantCulture)).Append('\n');
        return csv;
    }

    private static IndexedCsvTelemetryResult ParseGenerated(string id)
    {
        var output = Path.Combine(Path.GetTempPath(), "metricbreak-timeline-" + Guid.NewGuid().ToString("N"));
        try
        {
            var scenario = ScenarioCatalog.All().Single(item => item.Id == id);
            ScenarioWriter.Generate([scenario], output);
            using var reader = File.OpenText(Path.Combine(output, ScenarioWriter.RecordingPath(scenario)));
            return new IndexedCsvTelemetryParser().Parse(reader);
        }
        finally
        {
            if (Directory.Exists(output)) Directory.Delete(output, recursive: true);
        }
    }
}
