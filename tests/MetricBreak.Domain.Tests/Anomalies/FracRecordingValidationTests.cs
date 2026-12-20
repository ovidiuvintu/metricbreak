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
        var path = Path.Combine(root.FullName, "tests", "fixtures", "recordings", "fracturing", "synthetic_frac_job_log_3hr_anomalies.csv");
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
        var uiLimitResult = scanner.Scan(imported.Reader, imported.Channels, new AnomalyScanOptions(maximumSuggestions: 100));
        _output.WriteLine($"Default: total={defaultResult.TotalSuggestionCount}; returned={defaultResult.Suggestions.Count}; truncated={defaultResult.Truncated}");
        var result = scanner.Scan(imported.Reader, imported.Channels, new AnomalyScanOptions(maximumSuggestions: 10_000));
        Assert.Equal(10_788, result.SamplesAnalyzed);
        Assert.Equal(1_975, result.TotalSuggestionCount);
        Assert.False(result.Truncated);
        Assert.Equal(1_389, result.Suggestions.Count(item => item.AnomalyType == AnomalyType.Spike));
        Assert.Equal(433, result.Suggestions.Count(item => item.AnomalyType == AnomalyType.Flatline));
        Assert.Equal(150, result.Suggestions.Count(item => item.AnomalyType == AnomalyType.StepChange));
        Assert.Equal(3, result.Suggestions.Count(item => item.AnomalyType == AnomalyType.Dropout));
        Assert.Equal(result.TotalSuggestionCount, defaultResult.TotalSuggestionCount);
        Assert.Equal(result.TotalSuggestionCount, uiLimitResult.TotalSuggestionCount);
        Assert.Equal(result.Suggestions.Take(defaultResult.Suggestions.Count / 2).Select(item => item.Id),
            defaultResult.Suggestions.Where(item => result.Suggestions.Take(defaultResult.Suggestions.Count / 2).Any(global => global.Id == item.Id))
                .Select(item => item.Id));
        Assert.Equal(result.Suggestions.Take(uiLimitResult.Suggestions.Count / 2).Select(item => item.Id),
            uiLimitResult.Suggestions.Where(item => result.Suggestions.Take(uiLimitResult.Suggestions.Count / 2).Any(global => global.Id == item.Id))
                .Select(item => item.Id));
        Assert.Contains(uiLimitResult.Suggestions, item => item.AnomalyType == AnomalyType.Flatline);
        Assert.Contains(uiLimitResult.Suggestions, item => item.AnomalyType == AnomalyType.StepChange);
        Assert.True(uiLimitResult.RecordingLevelSuggestionCount > 0);
        Assert.True(uiLimitResult.ReturnedRecordingLevelSuggestionCount > 0);
        var freeze = Assert.Single(result.Suggestions, item => item.ChannelId == wellhead.Id &&
            item.AnomalyType == AnomalyType.Flatline && item.StartSequence <= 2520 && item.EndSequence >= 2669);
        var freezeEvidence = Assert.IsType<FlatlineEvidence>(freeze.Evidence);
        Assert.Equal(150, freezeEvidence.SampleCount);
        Assert.InRange(freeze.StartSequence, 2519, 2520);
        Assert.InRange(freeze.EndSequence, 2669, 2670);
        var filteredFreeze = scanner.Scan(imported.Reader, imported.Channels,
            new AnomalyScanOptions(maximumSuggestions: 100, anomalyType: AnomalyType.Flatline, channelId: wellhead.Id));
        Assert.Contains(filteredFreeze.Suggestions, item => item.Id == freeze.Id);
        var filteredTrip = scanner.Scan(imported.Reader, imported.Channels,
            new AnomalyScanOptions(maximumSuggestions: 100, anomalyType: AnomalyType.StepChange, channelId: pumps.Id));
        Assert.Contains(filteredTrip.Suggestions, item => item.ChannelId == pumps.Id &&
            item.StartSequence is >= 3900 and <= 3930 &&
            Assert.IsType<StepChangeEvidence>(item.Evidence).Direction == StepChangeDirection.Downward);
        var recordingGaps = scanner.Scan(imported.Reader, imported.Channels,
            new AnomalyScanOptions(maximumSuggestions: 100, anomalyType: AnomalyType.Dropout));
        Assert.Contains(recordingGaps.Suggestions, item => item.Scope == AnomalyScope.Recording);
        var trip = Assert.Single(result.Suggestions, item => item.ChannelId == pumps.Id &&
            item.AnomalyType == AnomalyType.StepChange && item.StartSequence is >= 3900 and <= 3930);
        Assert.Contains(defaultResult.Suggestions, item => item.Id == trip.Id);
        Assert.DoesNotContain(result.Suggestions, item => item.ChannelId == pressure.Id &&
            item.StartSequence <= 8940 && item.EndSequence >= 8520);
        var tripEvidence = Assert.IsType<StepChangeEvidence>(trip.Evidence);
        Assert.Equal(StepChangeDirection.Downward, tripEvidence.Direction);
        Assert.InRange(tripEvidence.PreviousBaseline, 15.9, 16.1);
        Assert.InRange(tripEvidence.NewBaseline, 12.9, 13.1);
        var rank = result.Suggestions.IndexOf(freeze) + 1;
        _output.WriteLine($"Freeze: rank={rank}; severity={freeze.SeverityScore:R}; confidence={freeze.Confidence:R}; retained by default={defaultResult.Suggestions.Any(item => item.Id == freeze.Id)}");
        foreach (var strategy in Enum.GetValues<ExperimentalSpikeScoring.Strategy>())
        {
            var ranked = ExperimentalSpikeScoring.Rank(result.Suggestions, strategy);
            if (strategy == ExperimentalSpikeScoring.Strategy.Current)
                Assert.Equal(result.Suggestions.Select(item => item.Id), ranked.Select(item => item.Id));
            var top = ranked.Take(1000).ToArray();
            _output.WriteLine($"Experimental {strategy}: freeze rank={Array.IndexOf(ranked, freeze) + 1}; trip rank={Array.IndexOf(ranked, trip) + 1}; top 1000 spikes={top.Count(item => item.AnomalyType == AnomalyType.Spike)}; flatlines={top.Count(item => item.AnomalyType == AnomalyType.Flatline)}; dropouts={top.Count(item => item.AnomalyType == AnomalyType.Dropout)}");
        }
        foreach (var (label, suggestions) in new[] { ("all", result.Suggestions), ("top 1000", defaultResult.Suggestions), ("top 100", uiLimitResult.Suggestions) })
        {
            _output.WriteLine($"{label} by type: {string.Join(", ", suggestions.GroupBy(item => item.AnomalyType).OrderByDescending(group => group.Count()).Select(group => $"{group.Key}={group.Count()}"))}");
            _output.WriteLine($"{label} by channel/type: {string.Join(", ", suggestions.GroupBy(item => (item.ChannelName, item.AnomalyType)).OrderByDescending(group => group.Count()).ThenBy(group => group.Key.ChannelName, StringComparer.Ordinal).Take(10).Select(group => $"{group.Key.ChannelName}/{group.Key.AnomalyType}={group.Count()}"))}");
        }
        var cutoff = defaultResult.Suggestions[^1];
        _output.WriteLine($"Default cutoff: {cutoff.ChannelName} {cutoff.AnomalyType}; severity={cutoff.SeverityScore:R}; confidence={cutoff.Confidence:R}");
        var spikes = defaultResult.Suggestions.Select(item => item.Evidence).OfType<SpikeEvidence>().ToArray();
        _output.WriteLine($"Top 1000 spikes with zero pooled MAD={spikes.Count(item => item.MedianAbsoluteDeviation == 0)}; zero MAD on either side={spikes.Count(item => item.BeforeBaseline.MedianAbsoluteDeviation == 0 || item.AfterBaseline.MedianAbsoluteDeviation == 0)}");
        foreach (var channelName in new[] { "Biocide_Rate_gpm", "Dry_Oxidizer_Breaker_Rate_lb_min", "Scale_Inhibitor_Rate_gpm", "Fluid_pH" })
        {
            var example = defaultResult.Suggestions.FirstOrDefault(item => item.ChannelName == channelName && item.AnomalyType == AnomalyType.Spike);
            if (example is not null)
                _output.WriteLine($"Example {channelName}: severity={example.SeverityScore:R}, evidence={example.Evidence}");
        }
        _output.WriteLine($"ANOM-05 pressure: {initialPressure:F2} at 8520, {elevatedPressure:F2} at 8610");
        var severityValues = result.Suggestions.Select(item => item.SeverityScore).ToArray();
        var zeroMadCount = result.Suggestions.Count(item => item.Evidence switch
        {
            SpikeEvidence spike => spike.MedianAbsoluteDeviation == 0,
            StepChangeEvidence step => step.PreviousMedianAbsoluteDeviation == 0 && step.NewMedianAbsoluteDeviation == 0,
            _ => false,
        });
        var nearZeroMadCount = result.Suggestions.Count(item => item.Evidence switch
        {
            SpikeEvidence spike => IsNearZeroMad(spike.BaselineMedian, spike.MedianAbsoluteDeviation),
            StepChangeEvidence step => IsNearZeroMad(step.PreviousBaseline, step.PreviousMedianAbsoluteDeviation) ||
                IsNearZeroMad(step.NewBaseline, step.NewMedianAbsoluteDeviation),
            _ => false,
        });
        _output.WriteLine($"Severity saturation: >0.95={severityValues.Count(score => score > 0.95)}, >0.99={severityValues.Count(score => score > 0.99)}, >0.999={severityValues.Count(score => score > 0.999)} / {result.Suggestions.Count}; " +
            $"median severity={Median(severityValues)}; median confidence={Median(result.Suggestions.Select(item => item.Confidence))}; " +
            $"zero-MAD={zeroMadCount}; near-zero-MAD={nearZeroMadCount}; recording-level={result.RecordingLevelSuggestionCount}");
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

    private static bool IsNearZeroMad(double median, double mad)
    {
        if (!(mad > 0) || !double.IsFinite(median))
            return false;
        var adjacent = median >= 0 ? Math.BitIncrement(median) : Math.BitDecrement(median);
        var resolution = Math.Abs(adjacent - median);
        return double.IsFinite(resolution) && mad <= resolution * 2;
    }

    private static double Median(IEnumerable<double> values)
    {
        var ordered = values.Order().ToArray();
        return ordered.Length == 0 ? 0 : ordered[ordered.Length / 2];
    }
}
