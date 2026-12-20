using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class FracRecordingValidationTests
{
    [Fact]
    public void BalancedScanReportsPlantedEvidenceAndPreservesRetentionContract()
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (root is not null && !File.Exists(Path.Combine(root.FullName, "MetricBreak.slnx")))
            root = root.Parent;
        Assert.NotNull(root);
        var path = Path.Combine(root.FullName, "tests", "fixtures", "recordings", "anomaly-regression.csv");
        var imported = new CsvRecordingImporter().Import(path, null,
            Guid.Parse("d60a1a64-de8d-4c8f-b9f2-4ed18b688f99"));
        var wellhead = Assert.Single(imported.Channels, c => c.Name == "Wellhead_Pressure_psi");
        var pumps = Assert.Single(imported.Channels, c => c.Name == "Active_Pump_Count");
        var rate = Assert.Single(imported.Channels, c => c.Name == "Slurry_Rate_bpm");
        var pressure = Assert.Single(imported.Channels, c => c.Name == "Treating_Pressure_psi");
        var ramp = Assert.Single(imported.Channels, c => c.Name == "Screenout_Pressure_psi");

        Assert.Equal(1500, imported.Reader.SampleCount);
        Assert.Equal(TelemetryTimestamp.FromDateTimeOffset(DateTimeOffset.Parse("2026-11-22T14:01:40Z")), imported.Reader.Read(100).Timestamp);
        Assert.Equal(TelemetryTimestamp.FromDateTimeOffset(DateTimeOffset.Parse("2026-11-22T14:04:09Z")), imported.Reader.Read(249).Timestamp);
        Assert.All(Enumerable.Range(100, 150), i => Assert.Equal(7150d, imported.Reader.Read(i).GetValue(wellhead.Id)));
        Assert.Equal(16d, imported.Reader.Read(419).GetValue(pumps.Id));
        Assert.Equal(13d, imported.Reader.Read(420).GetValue(pumps.Id));
        Assert.InRange(Assert.IsType<double>(imported.Reader.Read(420).GetValue(rate.Id)), 65, 67);
        Assert.Equal(1000d, imported.Reader.Read(1050).GetValue(ramp.Id));
        Assert.Equal(3000d, imported.Reader.Read(1150).GetValue(ramp.Id));

        var scanner = new AnomalyScanner();
        var result = scanner.Scan(imported.Reader, imported.Channels, new AnomalyScanOptions(maximumSuggestions: 10_000));
        var repeated = scanner.Scan(imported.Reader, imported.Channels, new AnomalyScanOptions(maximumSuggestions: 10_000));
        Assert.False(result.Truncated);
        Assert.Equal(1500, result.SamplesAnalyzed);
        Assert.Equal(result.Suggestions.Count, result.TotalSuggestionCount);
        Assert.Equal(result.TotalSuggestionCount, result.ChannelCountsByType.Values.Sum());
        Assert.Equal(result.Suggestions.Count, result.Suggestions.Select(item => item.Id).Distinct().Count());
        Assert.Equal(result.Suggestions.Select(item => item.Id), repeated.Suggestions.Select(item => item.Id));
        Assert.Equal(result.Suggestions.Select(item => item.SeverityScore), repeated.Suggestions.Select(item => item.SeverityScore));

        var freeze = Assert.Single(result.Suggestions, item => item.ChannelId == wellhead.Id &&
            item.AnomalyType == AnomalyType.Flatline && item.StartSequence == 100 && item.EndSequence == 249);
        Assert.Equal(150, Assert.IsType<FlatlineEvidence>(freeze.Evidence).SampleCount);
        var trip = Assert.Single(result.Suggestions, item => item.ChannelId == pumps.Id &&
            item.AnomalyType == AnomalyType.StepChange && item.StartSequence == 420);
        var tripEvidence = Assert.IsType<StepChangeEvidence>(trip.Evidence);
        Assert.Equal(439, tripEvidence.ConfirmationSequence);
        Assert.Equal(StepChangeDirection.Downward, tripEvidence.Direction);
        Assert.Equal(16d, tripEvidence.PreviousBaseline);
        Assert.Equal(13d, tripEvidence.NewBaseline);
        var glitch = Assert.Single(result.Suggestions, item => item.ChannelId == pressure.Id &&
            item.AnomalyType == AnomalyType.Spike && item.StartSequence == 600 && item.EndSequence == 604);
        Assert.Equal(SpikeDirection.BelowBaseline, Assert.IsType<SpikeEvidence>(glitch.Evidence).Direction);
        var dropout = Assert.Single(result.Suggestions, item => item.ChannelId == pressure.Id &&
            item.AnomalyType == AnomalyType.Dropout && item.StartSequence == 760 && item.EndSequence == 789);
        Assert.Equal(30, Assert.IsType<ChannelDropoutEvidence>(dropout.Evidence).InvalidSampleCount);
        var gap = Assert.Single(result.Suggestions, item => item.Scope == AnomalyScope.Recording);
        Assert.Equal(12, Assert.IsType<RecordingGapEvidence>(gap.Evidence).EstimatedMissingSampleCount);
        Assert.DoesNotContain(result.Suggestions, item => item.ChannelId == ramp.Id &&
            (item.AnomalyType is AnomalyType.Spike or AnomalyType.StepChange) &&
            item.StartSequence <= 1220 && item.EndSequence >= 1100);

        foreach (var finding in new[] { freeze, trip, glitch, dropout })
        {
            var filtered = scanner.Scan(imported.Reader, imported.Channels,
                new AnomalyScanOptions(maximumSuggestions: 100, anomalyType: finding.AnomalyType, channelId: finding.ChannelId));
            Assert.Contains(filtered.Suggestions, item => item.Id == finding.Id);
        }
        var defaultResult = scanner.Scan(imported.Reader, imported.Channels);
        var uiLimit = scanner.Scan(imported.Reader, imported.Channels, new AnomalyScanOptions(maximumSuggestions: 100));
        var recordingGaps = scanner.Scan(imported.Reader, imported.Channels, new AnomalyScanOptions(maximumSuggestions: 100, anomalyType: AnomalyType.Dropout));
        Assert.Contains(recordingGaps.Suggestions, item => item.Id == gap.Id);
        // The deliberately bounded scan genuinely truncates, regardless of incidental
        // detector counts. Large-scale retention/rank coverage is separately provided
        // by MixedAnomalyRetentionTests with >1000 planted/background findings.
        var bounded = scanner.Scan(imported.Reader, imported.Channels, new AnomalyScanOptions(maximumSuggestions: 4));
        Assert.True(bounded.Truncated);
        foreach (var scan in new[] { defaultResult, uiLimit, bounded })
        {
            Assert.Equal(result.TotalSuggestionCount, scan.TotalSuggestionCount);
            var selected = scan.Suggestions.Select(item => item.Id).ToHashSet();
            Assert.All(result.Suggestions.Take((scan.Suggestions.Count + 1) / 2), item => Assert.Contains(item.Id, selected));
            Assert.All(scan.Suggestions, item => Assert.Contains(result.Suggestions, full => full.Id == item.Id));
        }
        Assert.Contains(uiLimit.Suggestions, item => item.AnomalyType == AnomalyType.Flatline);
        Assert.Contains(uiLimit.Suggestions, item => item.AnomalyType == AnomalyType.StepChange);
        Assert.True(uiLimit.ReturnedRecordingLevelSuggestionCount > 0);
        Assert.Equal(result.Suggestions.Select(item => item.Id),
            ExperimentalSpikeScoring.Rank(result.Suggestions, ExperimentalSpikeScoring.Strategy.Current).Select(item => item.Id));
    }
}
