using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class AnomalyEpisodeCountTests
{
    private static readonly Guid RecordingId = Guid.Parse("e130bdee-a918-4d54-bff4-c632c05e6d70");
    private static readonly ChannelDefinition Channel = new(Guid.Parse("9d8d7667-d7e0-40f3-aa08-0596593b2dbc"), "Server load", "%");

    [Theory]
    [InlineData(80, 100)]
    [InlineData(150, 100)]
    [InlineData(150, 150)]
    public void MissingRunsCountAsDistinctEpisodesBeforeRetention(int episodeCount, int limit)
    {
        var other = new ChannelDefinition(Guid.Parse("9d8d7667-d7e0-40f3-aa08-0596593b2dbd"), "Other", null);
        var samples = Enumerable.Range(0, episodeCount * 3).Select(sequence => new TelemetrySample(sequence,
            new TelemetryTimestamp(sequence / 2), new Dictionary<Guid, double?>
            {
                [Channel.Id] = sequence % 3 < 2 ? null : 1,
                [other.Id] = 1,
            })).ToArray();
        var reader = new InMemoryTelemetryReader(RecordingId, samples);
        var scanner = new AnomalyScanner();
        var full = scanner.Scan(reader, [Channel, other], new AnomalyScanOptions(maximumSuggestions: episodeCount));
        var result = scanner.Scan(reader, [Channel, other], new AnomalyScanOptions(maximumSuggestions: limit));
        var empty = scanner.Scan(reader, [Channel, other], new AnomalyScanOptions(maximumSuggestions: limit,
            anomalyType: AnomalyType.Dropout, channelId: other.Id));

        Assert.Equal(episodeCount, result.DetectedSuggestionCount);
        Assert.Equal(episodeCount, result.TotalSuggestionCount);
        Assert.Equal(episodeCount, result.EligibleSuggestionCount);
        Assert.Equal(episodeCount, result.ChannelCountsByType[AnomalyType.Dropout]);
        Assert.Equal(episodeCount, result.EligibleCountsByType[AnomalyType.Dropout]);
        Assert.Equal(Math.Min(limit, episodeCount), result.Suggestions.Count);
        Assert.Equal(result.Suggestions.Count, result.ReturnedCountsByType[AnomalyType.Dropout]);
        Assert.Equal(Math.Max(0, episodeCount - limit), result.OmittedSuggestionCount);
        Assert.Equal(episodeCount > limit, result.Truncated);
        Assert.Equal(full.MaximumSeverity, result.MaximumSeverity);
        Assert.Equal(result.Suggestions.Count, result.Suggestions.Select(item => item.Id).Distinct().Count());
        Assert.All(result.Suggestions, item =>
        {
            var original = Assert.Single(full.Suggestions, expected => expected.Id == item.Id);
            Assert.Equal(original.Evidence, item.Evidence);
            Assert.Equal(original.SeverityScore, item.SeverityScore);
            Assert.Equal(original.Confidence, item.Confidence);
            var evidence = Assert.IsType<ChannelDropoutEvidence>(item.Evidence);
            Assert.Equal(2, evidence.InvalidSampleCount);
            Assert.Equal(evidence.EndSequence, item.TriggerSequence);
            Assert.Equal(item.TriggerTimestamp, reader.Read(item.TriggerSequence).Timestamp);
        });
        Assert.Equal(episodeCount, empty.DetectedSuggestionCount);
        Assert.Equal(0, empty.TotalSuggestionCount);
        Assert.Equal(0, empty.ChannelCountsByType.Values.Sum());
        Assert.Equal(0, empty.OmittedSuggestionCount);
        Assert.False(empty.Truncated);
        Assert.Null(empty.MaximumSeverity);
        Assert.Empty(empty.Suggestions);
        Assert.Same(samples[0], reader.Read(0));
    }

    [Fact]
    public void RecordingGapsRemainSeparateAndAreExcludedByChannelFilter()
    {
        var times = Enumerable.Range(0, 80).Select(sequence => (long)sequence +
            (sequence >= 30 ? 100 : 0) + (sequence >= 50 ? 100 : 0)).ToArray();
        var reader = new InMemoryTelemetryReader(RecordingId, times.Select((time, sequence) =>
            new TelemetrySample(sequence, new TelemetryTimestamp(time),
                new Dictionary<Guid, double?> { [Channel.Id] = 1 })));
        var scanner = new AnomalyScanner();
        var all = scanner.Scan(reader, [Channel], new AnomalyScanOptions(anomalyType: AnomalyType.Dropout));
        var channel = scanner.Scan(reader, [Channel], new AnomalyScanOptions(anomalyType: AnomalyType.Dropout, channelId: Channel.Id));
        Assert.Equal(2, all.DetectedSuggestionCount);
        Assert.Equal(2, all.TotalSuggestionCount);
        Assert.Equal(2, all.RecordingLevelSuggestionCount);
        Assert.Equal(2, all.ReturnedRecordingLevelSuggestionCount);
        Assert.Equal(new long[] { 30, 50 }, all.Suggestions.OrderBy(item => item.TriggerSequence).Select(item => item.TriggerSequence));
        Assert.All(all.Suggestions, item => Assert.Equal(AnomalyScope.Recording, item.Scope));
        Assert.Equal(2, channel.DetectedSuggestionCount);
        Assert.Equal(0, channel.TotalSuggestionCount);
        Assert.Equal(0, channel.RecordingLevelSuggestionCount);
        Assert.False(channel.Truncated);
        Assert.Empty(channel.Suggestions);
    }

    [Fact]
    public void FinalizedDetectorEpisodesRemainUniqueAcrossTypeFilters()
    {
        var values = Enumerable.Range(0, 180).Select(sequence => (double?)(100 + sequence % 3)).ToArray();
        values[25] = 1000;
        values[50] = null;
        values[51] = double.NaN;
        for (var sequence = 80; sequence < 105; sequence++) values[sequence] = 250;
        for (var sequence = 130; sequence < 150; sequence++) values[sequence] = 500;
        var reader = new InMemoryTelemetryReader(RecordingId, values.Select((value, sequence) =>
            new TelemetrySample(sequence, new TelemetryTimestamp(sequence),
                new Dictionary<Guid, double?> { [Channel.Id] = value })));
        var scanner = new AnomalyScanner();
        var all = scanner.Scan(reader, [Channel]);
        Assert.False(all.Truncated);
        Assert.Equal(all.Suggestions.Count, all.TotalSuggestionCount);
        Assert.Equal(all.TotalSuggestionCount, all.DetectedSuggestionCount);
        foreach (var type in Enum.GetValues<AnomalyType>())
        {
            var expected = all.Suggestions.Where(item => item.AnomalyType == type).ToArray();
            Assert.NotEmpty(expected);
            Assert.Equal(expected.Length, expected.Select(item => item.Id).Distinct().Count());
            var filtered = scanner.Scan(reader, [Channel], new AnomalyScanOptions(anomalyType: type));
            Assert.Equal(expected.Length, filtered.TotalSuggestionCount);
            Assert.Equal(all.DetectedSuggestionCount, filtered.DetectedSuggestionCount);
            Assert.Equal(all.ChannelCountsByType.OrderBy(pair => pair.Key), filtered.ChannelCountsByType.OrderBy(pair => pair.Key));
            Assert.Equal(expected.Select(item => item.Id), filtered.Suggestions.Select(item => item.Id));
            Assert.Equal(expected.Select(item => item.Evidence), filtered.Suggestions.Select(item => item.Evidence));
            Assert.Equal(expected.Max(item => item.SeverityScore), filtered.MaximumSeverity);
            Assert.False(filtered.Truncated);
        }
    }

    [Fact]
    public void ResultRejectsDuplicateIdentitiesAndInconsistentReturnedTypeCounts()
    {
        var timestamp = new TelemetryTimestamp(1);
        var suggestion = new AnomalySuggestion(RecordingId, "test", AnomalySensitivity.Balanced,
            AnomalyScope.Channel, Channel.Id, Channel.Name, AnomalyType.Spike, 0, 1, 1,
            timestamp, timestamp, timestamp, 0.5, 0.5, "Spike");
        Assert.Throws<ArgumentException>(() => new AnomalyScanResult(RecordingId, "test", AnomalySensitivity.Balanced,
            2, 1, [suggestion, suggestion], 2, false));
        Assert.Throws<ArgumentException>(() => new AnomalyScanResult(RecordingId, "test", AnomalySensitivity.Balanced,
            2, 1, [suggestion], 1, false, eligibleCountsByType: new Dictionary<AnomalyType, long>
            {
                [AnomalyType.Flatline] = 1,
            }));
    }
}
