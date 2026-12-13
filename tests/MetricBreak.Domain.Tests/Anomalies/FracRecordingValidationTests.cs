using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class FracRecordingValidationTests
{
    private readonly Xunit.Abstractions.ITestOutputHelper _output;

    public FracRecordingValidationTests(Xunit.Abstractions.ITestOutputHelper output)
    {
        _output = output;
    }

    [Fact]
    public void BalancedScanReportsEvidenceForDocumentedThreeHourEvents()
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (root is not null && !File.Exists(Path.Combine(root.FullName, "MetricBreak.slnx")))
            root = root.Parent;
        Assert.NotNull(root);
        var path = Path.Combine(root.FullName, "samples", "synthetic_frac_job_log_3hr_anomalies.csv");
        var imported = new CsvRecordingImporter().Import(path, null,
            Guid.Parse("d60a1a64-de8d-4c8f-b9f2-4ed18b688f99"));
        var wellhead = Assert.Single(imported.Channels, channel => channel.Name == "Wellhead_Pressure_psi");
        var pumps = Assert.Single(imported.Channels, channel => channel.Name == "Active_Pump_Count");
        var rate = Assert.Single(imported.Channels, channel => channel.Name == "Slurry_Rate_bpm");
        var pressure = Assert.Single(imported.Channels, channel => channel.Name == "Treating_Pressure_psi");
        Assert.Equal(TelemetryTimestamp.FromDateTimeOffset(DateTimeOffset.Parse("2026-11-22T08:42:00Z")), imported.Reader.Read(2520).Timestamp);
        Assert.Equal(TelemetryTimestamp.FromDateTimeOffset(DateTimeOffset.Parse("2026-11-22T08:44:29Z")), imported.Reader.Read(2669).Timestamp);
        Assert.Equal(TelemetryTimestamp.FromDateTimeOffset(DateTimeOffset.Parse("2026-11-22T09:05:00Z")), imported.Reader.Read(3900).Timestamp);
        Assert.Equal(TelemetryTimestamp.FromDateTimeOffset(DateTimeOffset.Parse("2026-11-22T09:09:00Z")), imported.Reader.Read(4140).Timestamp);
        Assert.Equal(TelemetryTimestamp.FromDateTimeOffset(DateTimeOffset.Parse("2026-11-22T10:22:00Z")), imported.Reader.Read(8520).Timestamp);
        Assert.Equal(TelemetryTimestamp.FromDateTimeOffset(DateTimeOffset.Parse("2026-11-22T10:29:00Z")), imported.Reader.Read(8940).Timestamp);
        var frozenValue = imported.Reader.Read(2520).GetValue(wellhead.Id);
        Assert.NotNull(frozenValue);
        Assert.All(Enumerable.Range(2520, 150), sequence =>
            Assert.Equal(frozenValue, imported.Reader.Read(sequence).GetValue(wellhead.Id)));
        Assert.Equal(16, imported.Reader.Read(3899).GetValue(pumps.Id));
        Assert.Equal(13, imported.Reader.Read(3930).GetValue(pumps.Id));
        Assert.InRange(Assert.IsType<double>(imported.Reader.Read(3930).GetValue(rate.Id)), 65, 67);
        var initialPressure = Assert.IsType<double>(imported.Reader.Read(8520).GetValue(pressure.Id));
        var elevatedPressure = Assert.IsType<double>(imported.Reader.Read(8610).GetValue(pressure.Id));
        Assert.True(elevatedPressure - initialPressure > 1_000);

        var scanner = new AnomalyScanner();
        var defaultResult = scanner.Scan(imported.Reader, imported.Channels);
        _output.WriteLine($"Default: total={defaultResult.TotalSuggestionCount}; returned={defaultResult.Suggestions.Count}; truncated={defaultResult.Truncated}");
        var result = scanner.Scan(imported.Reader, imported.Channels, new AnomalyScanOptions(maximumSuggestions: 10_000));
        Assert.Equal(10_788, result.SamplesAnalyzed);
        Assert.False(result.Truncated);
        Assert.Equal(result.TotalSuggestionCount, defaultResult.TotalSuggestionCount);
        Assert.Equal(result.Suggestions.Take(defaultResult.Suggestions.Count).Select(item => item.Id),
            defaultResult.Suggestions.Select(item => item.Id));
        var freeze = Assert.Single(result.Suggestions, item => item.ChannelId == wellhead.Id &&
            item.AnomalyType == AnomalyType.Flatline && item.StartSequence <= 2520 && item.EndSequence >= 2669);
        var freezeEvidence = Assert.IsType<FlatlineEvidence>(freeze.Evidence);
        Assert.Equal(150, freezeEvidence.SampleCount);
        Assert.InRange(freeze.StartSequence, 2519, 2520);
        Assert.InRange(freeze.EndSequence, 2669, 2670);
        var trip = Assert.Single(result.Suggestions, item => item.ChannelId == pumps.Id &&
            item.AnomalyType == AnomalyType.StepChange && item.StartSequence is >= 3900 and <= 3930);
        var tripEvidence = Assert.IsType<StepChangeEvidence>(trip.Evidence);
        Assert.Equal(StepChangeDirection.Downward, tripEvidence.Direction);
        Assert.InRange(tripEvidence.PreviousBaseline, 15.9, 16.1);
        Assert.InRange(tripEvidence.NewBaseline, 12.9, 13.1);
        _output.WriteLine($"Freeze retained by default: {defaultResult.Suggestions.Any(item => item.Id == freeze.Id)}");
        _output.WriteLine($"ANOM-05 pressure: {initialPressure:F2} at 8520, {elevatedPressure:F2} at 8610");
        _output.WriteLine($"Samples={result.SamplesAnalyzed}; channels={result.NumericChannelsAnalyzed}; total={result.TotalSuggestionCount}; returned={result.Suggestions.Count}; truncated={result.Truncated}");
        foreach (var (name, start, end, channels) in new[]
        {
            ("ANOM-01", 2520L, 2669L, new[] { wellhead.Id }),
            ("ANOM-02", 3900L, 4140L, new[] { pumps.Id, rate.Id, pressure.Id }),
            ("ANOM-05", 8520L, 8940L, new[] { rate.Id, pressure.Id }),
        })
        {
            _output.WriteLine(name);
            foreach (var suggestion in result.Suggestions.Where(item => item.ChannelId.HasValue && channels.Contains(item.ChannelId.Value) && item.StartSequence <= end && item.EndSequence >= start).OrderBy(item => item.StartSequence))
                _output.WriteLine($"  {suggestion.ChannelName} {suggestion.AnomalyType} {suggestion.StartSequence}-{suggestion.EndSequence} trigger={suggestion.TriggerSequence} evidence={suggestion.Evidence}");
        }
    }
}
