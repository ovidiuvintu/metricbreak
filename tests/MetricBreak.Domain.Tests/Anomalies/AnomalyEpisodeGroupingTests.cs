using System.Diagnostics;
using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class AnomalyEpisodeGroupingTests
{
    private static readonly Guid RecordingId = Guid.Parse("acc68cfd-a2cc-4d66-aeba-673ea2d129a1");

    private static AnomalySuggestion Finding(long start, long end, int channel, AnomalyType type = AnomalyType.Spike,
        double severity = 0.7, long? startTime = null, long? endTime = null)
    {
        var channelId = channel == 0 ? (Guid?)null : new Guid(channel, 0, 0, new byte[8]);
        var first = new TelemetryTimestamp(startTime ?? start * 1_000_000_000);
        var last = new TelemetryTimestamp(endTime ?? end * 1_000_000_000);
        return new AnomalySuggestion(RecordingId, AnomalyScanner.CurrentAlgorithmVersion, AnomalySensitivity.Balanced,
            channelId.HasValue ? AnomalyScope.Channel : AnomalyScope.Recording, channelId,
            channelId.HasValue ? $"Channel {channel}" : null, type, start, end, start, first, last, first,
            severity, 0.8, "Evidence");
    }

    [Fact]
    public void GroupsOverlapsAndNearbyFindingsAcrossTypesAndScopesWithoutChangingMembers()
    {
        var a = Finding(10, 12, 1);
        var b = Finding(12, 14, 2, AnomalyType.Flatline, 0.99);
        var c = Finding(17, 18, 0, AnomalyType.Dropout);
        var far = Finding(45, 46, 3);
        var result = AnomalyEpisodeGrouper.Group([far, b, c, a, a], 4, 100);
        Assert.Equal(2, result.TotalEpisodeCount);
        var episode = result.Episodes[0];
        Assert.Equal(new[] { a, b, c }, episode.Findings);
        Assert.Equal(10, episode.StartSequence);
        Assert.Equal(18, episode.EndSequence);
        Assert.Equal(a.StartTimestamp, episode.StartTimestamp);
        Assert.Equal(c.EndTimestamp, episode.EndTimestamp);
        Assert.Equal(0.99, episode.MaximumSeverity);
        Assert.Equal(2, episode.Channels.Count);
        Assert.True(episode.ContainsRecordingLevelFinding);
        Assert.Equal(4, result.ReturnedFindingCount);
        Assert.Equal(0, result.ProcessingOmittedFindingCount);
        var reversed = AnomalyEpisodeGrouper.Group([c, a, b, far], 4, 100);
        Assert.Equal(result.Episodes.Select(item => item.Id), reversed.Episodes.Select(item => item.Id));
        Assert.Equal(result.Episodes.SelectMany(item => item.Findings).Select(item => item.Id),
            reversed.Episodes.SelectMany(item => item.Findings).Select(item => item.Id));
    }

    [Fact]
    public void AnchorsStartToPreventUnboundedChainsEvenWhenIntervalsOverlap()
    {
        var findings = Enumerable.Range(0, 12).Select(i => Finding(i * 5, i * 5 + 6, i + 1)).ToArray();
        var result = AnomalyEpisodeGrouper.Group(findings, findings.Length, 100);
        Assert.Equal(2, result.TotalEpisodeCount);
        Assert.Equal(7, result.Episodes[0].FindingCount);
        Assert.All(result.Episodes, episode =>
            Assert.InRange(episode.Findings.Max(finding => finding.StartSequence) - episode.StartSequence, 0, 30));
        Assert.Equal(findings.Length, result.ReturnedFindingCount);
    }

    [Fact]
    public void ChecksBothTimeAndSequenceAndPreservesDuplicateTimestamps()
    {
        var a = Finding(0, 0, 1, startTime: 0, endTime: 0);
        var b = Finding(2, 2, 2, startTime: 0, endTime: 0);
        var c = Finding(4, 4, 3, startTime: 10_000_000_000, endTime: 10_000_000_000);
        var d = Finding(9, 9, 4, startTime: 10_000_000_000, endTime: 10_000_000_000);
        var e = Finding(10, 10, 5, startTime: 9_000_000_000, endTime: 9_000_000_000);
        var result = AnomalyEpisodeGrouper.Group([e, d, c, b, a], 5, 100);
        Assert.Equal(4, result.TotalEpisodeCount);
        Assert.Equal(new[] { a, b }, result.Episodes[0].Findings);
        Assert.NotEqual(a.Id, b.Id);
    }

    [Fact]
    public void EmptyAndCancelledGrouping()
    {
        var empty = AnomalyEpisodeGrouper.Group([], 0, 100);
        Assert.Empty(empty.Episodes);
        Assert.Equal(0, empty.ReturnedFindingCount);
        Assert.Throws<OperationCanceledException>(() => AnomalyEpisodeGrouper.Group([], 0, 100, new CancellationToken(true)));
    }

    [Fact]
    public void ScannerGroupsBeforeIndividualLimitAndPreservesLegacySelectionAndEvidence()
    {
        var channels = Enumerable.Range(1, 80).Select(i =>
            new ChannelDefinition(new Guid(i, 0, 0, new byte[8]), $"Channel {i}", null)).ToArray();
        var index = new ChannelIndex(channels.Select(channel => channel.Id));
        var samples = Enumerable.Range(0, 120).Select(sequence => new TelemetrySample(sequence,
            new TelemetryTimestamp(sequence * 1_000_000_000L), index,
            Enumerable.Repeat<double?>(sequence is >= 10 and <= 15 or >= 80 and <= 85 ? null : sequence % 7, channels.Length).ToArray())).ToArray();
        var reader = new InMemoryTelemetryReader(RecordingId, samples);
        var scanner = new AnomalyScanner();
        var legacy = scanner.Scan(reader, channels, new AnomalyScanOptions(maximumSuggestions: 100, anomalyType: AnomalyType.Dropout));
        var grouped = scanner.Scan(reader, channels.Reverse(), new AnomalyScanOptions(maximumSuggestions: 100, anomalyType: AnomalyType.Dropout, includeEpisodes: true));
        Assert.Null(legacy.EpisodeGrouping);
        Assert.Equal(legacy.Suggestions.Select(item => item.Id), grouped.Suggestions.Select(item => item.Id));
        Assert.Equal(100, grouped.Suggestions.Count);
        var episodes = Assert.IsType<AnomalyEpisodeGroupingResult>(grouped.EpisodeGrouping);
        Assert.Equal(160, episodes.EligibleFindingCount);
        Assert.Equal(160, episodes.ReturnedFindingCount);
        Assert.Equal(2, episodes.Episodes.Count);
        Assert.All(episodes.Episodes, episode => Assert.Equal(80, episode.FindingCount));
        var full = scanner.Scan(reader, channels, new AnomalyScanOptions(maximumSuggestions: 1000, anomalyType: AnomalyType.Dropout));
        foreach (var finding in episodes.Episodes.SelectMany(episode => episode.Findings))
        {
            var original = Assert.Single(full.Suggestions, item => item.Id == finding.Id);
            Assert.Equal(original.Evidence, finding.Evidence);
            Assert.Equal(original.SeverityScore, finding.SeverityScore);
            Assert.Equal(original.SuggestedBreakpoint?.GetType(), finding.SuggestedBreakpoint?.GetType());
        }
        var filtered = scanner.Scan(reader, channels, new AnomalyScanOptions(anomalyType: AnomalyType.Dropout,
            channelId: channels[0].Id, includeEpisodes: true));
        Assert.Equal(2, filtered.EpisodeGrouping!.ReturnedFindingCount);
        Assert.All(filtered.EpisodeGrouping.Episodes, episode => Assert.Single(episode.Channels));
        Assert.Null(reader.Read(10).GetValue(channels[0].Id));
    }

    [Fact]
    public void ScannerProcessingCapIsIndependentOfDisplayRetentionAndDeterministic()
    {
        var channels = Enumerable.Range(1, 100).Select(i =>
            new ChannelDefinition(new Guid(i, 0, 0, new byte[8]), $"Channel {i}", null)).ToArray();
        var index = new ChannelIndex(channels.Select(channel => channel.Id));
        // 101 distinct single-sample dropouts per channel; each episode is far from the next.
        var samples = Enumerable.Range(0, 4040).Select(sequence => new TelemetrySample(sequence,
            new TelemetryTimestamp(sequence * 1_000_000_000L), index,
            Enumerable.Repeat<double?>(sequence % 40 == 10 ? null : sequence % 7, channels.Length).ToArray())).ToArray();
        var reader = new InMemoryTelemetryReader(RecordingId, samples);
        var scanner = new AnomalyScanner();
        var options = new AnomalyScanOptions(maximumSuggestions: 100, anomalyType: AnomalyType.Dropout, includeEpisodes: true);
        var first = scanner.Scan(reader, channels, options).EpisodeGrouping!;
        var repeated = scanner.Scan(reader, channels.Reverse(), options).EpisodeGrouping!;
        Assert.Equal(10_100, first.EligibleFindingCount);
        Assert.Equal(10_000, first.ProcessedFindingCount);
        Assert.Equal(100, first.ProcessingOmittedFindingCount);
        Assert.Equal(100, first.ReturnedEpisodeCount);
        Assert.Equal(10_000, first.ReturnedFindingCount);
        Assert.Equal(first.Episodes.Select(episode => episode.Id), repeated.Episodes.Select(episode => episode.Id));
    }

    [Fact]
    public void BoundedGroupingPerformanceAndSeparateOmissionCounts()
    {
        var findings = Enumerable.Range(0, AnomalyEpisodeGrouper.ProcessingLimit)
            .Select(i => Finding(i / 50 * 100, i / 50 * 100 + 1, i % 50 + 1)).ToArray();
        var clock = Stopwatch.StartNew();
        var result = AnomalyEpisodeGrouper.Group(findings.Reverse(), 12_345, 100);
        clock.Stop();
        Assert.Equal(10_000, result.ProcessedFindingCount);
        Assert.Equal(2_345, result.ProcessingOmittedFindingCount);
        Assert.Equal(200, result.TotalEpisodeCount);
        Assert.Equal(100, result.ReturnedEpisodeCount);
        Assert.Equal(100, result.DisplayOmittedEpisodeCount);
        Assert.Equal(5_000, result.ReturnedFindingCount);
        Assert.Equal(5_000, result.DisplayOmittedFindingCount);
        Assert.True(clock.Elapsed < TimeSpan.FromSeconds(10), $"Grouping exceeded generous regression budget: {clock.Elapsed}");
        Assert.Equal(result.Episodes.Select(item => item.Id),
            AnomalyEpisodeGrouper.Group(findings, 12_345, 100).Episodes.Select(item => item.Id));
    }
}
