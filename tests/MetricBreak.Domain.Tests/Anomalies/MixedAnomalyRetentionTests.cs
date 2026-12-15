using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class MixedAnomalyRetentionTests
{
    private readonly Xunit.Abstractions.ITestOutputHelper _output;

    public MixedAnomalyRetentionTests(Xunit.Abstractions.ITestOutputHelper output) => _output = output;

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    public void MixedRecordingsCompareEpisodeRetention(int scenario)
    {
        var fixture = CreateFixture(scenario);
        var smallSpike = fixture.Episodes.Single(item => item.Name == "small-quantized-spike");
        var analogSpike = fixture.Episodes.Single(item => item.Name == "analog-spike");
        var step = fixture.Episodes.Single(item => item.Name == "level-step");
        Assert.Equal(scenario == 0 ? 99.98 : 100.02, fixture.Reader.Read(smallSpike.Start).GetValue(smallSpike.ChannelId));
        Assert.Equal(scenario == 0 ? 30.5 : 29.5, fixture.Reader.Read(analogSpike.Start).GetValue(analogSpike.ChannelId));
        var beforeStep = Assert.IsType<double>(fixture.Reader.Read(step.Start - 1).GetValue(step.ChannelId));
        var afterStep = Assert.IsType<double>(fixture.Reader.Read(step.Start + 30).GetValue(step.ChannelId));
        Assert.True(scenario == 0 ? afterStep - beforeStep > 19 : beforeStep - afterStep > 9);
        var freeze = fixture.Episodes.Single(item => item.Name == "frozen-sensor");
        var dropout = fixture.Episodes.Single(item => item.Name == "missing-values");
        var frozenValue = fixture.Reader.Read(freeze.Start).GetValue(freeze.ChannelId);
        Assert.NotNull(frozenValue);
        for (var sequence = freeze.Start; sequence <= freeze.End; sequence++)
            Assert.Equal(frozenValue, fixture.Reader.Read(sequence).GetValue(freeze.ChannelId));
        for (var sequence = dropout.Start; sequence <= dropout.End; sequence++)
            Assert.Null(fixture.Reader.Read(sequence).GetValue(dropout.ChannelId));
        Assert.NotNull(fixture.Reader.Read(dropout.Start - 1).GetValue(dropout.ChannelId));
        Assert.NotNull(fixture.Reader.Read(dropout.End + 1).GetValue(dropout.ChannelId));
        var scanner = new AnomalyScanner();
        var full = scanner.Scan(fixture.Reader, fixture.Channels, new AnomalyScanOptions(maximumSuggestions: 10_000));
        var repeated = scanner.Scan(fixture.Reader, fixture.Channels, new AnomalyScanOptions(maximumSuggestions: 10_000));
        Assert.False(full.Truncated);
        Assert.True(full.Suggestions.Count > 1000);
        Assert.Equal(full.Suggestions.Count, full.TotalSuggestionCount);
        Assert.Equal(full.Suggestions.Count, full.Suggestions.Select(item => item.Id).Distinct().Count());
        Assert.Equal(full.TotalSuggestionCount, full.DetectedSuggestionCount);
        Assert.Equal(full.TotalSuggestionCount, full.ChannelCountsByType.Values.Sum());
        Assert.Equal(full.Suggestions.Select(item => item.Id), repeated.Suggestions.Select(item => item.Id));
        Assert.Equal(full.Suggestions.Select(item => item.SeverityScore), repeated.Suggestions.Select(item => item.SeverityScore));
        Assert.Equal(fixture.Episodes.Count, Match(fixture.Episodes, full.Suggestions).Count);
        var labeledRanks = fixture.Episodes.ToDictionary(episode => episode.Name,
            episode => Array.FindIndex(full.Suggestions.ToArray(), item => Matches(episode, item)) + 1,
            StringComparer.Ordinal);
        Assert.All(fixture.Episodes, episode => Assert.InRange(labeledRanks[episode.Name], 1, 10));
        _output.WriteLine($"  revised injected ranks: {string.Join(", ", labeledRanks.Select(item => $"{item.Key}={item.Value}"))}");

        foreach (var limit in new[] { 1, 2, 10, 50, 100, 1000 })
        {
            var bounded = scanner.Scan(fixture.Reader, fixture.Channels, new AnomalyScanOptions(maximumSuggestions: limit));
            Assert.True(bounded.Truncated);
            Assert.InRange(bounded.Suggestions.Count, 1, limit);
            Assert.Equal(full.TotalSuggestionCount, bounded.TotalSuggestionCount);
            _output.WriteLine($"  bounded top {limit}: matched={Match(fixture.Episodes, bounded.Suggestions).Count}/{fixture.Episodes.Count}");
            var globalLeaders = full.Suggestions.Take((limit + 1) / 2).Select(item => item.Id).ToHashSet(StringComparer.Ordinal);
            var allIds = full.Suggestions.Select(item => item.Id).ToHashSet(StringComparer.Ordinal);
            Assert.All(bounded.Suggestions, item => Assert.Contains(item.Id, allIds));
            Assert.All(globalLeaders, id => Assert.Contains(bounded.Suggestions, item => item.Id == id));
            if (limit >= 100)
                Assert.True(bounded.Suggestions.Select(item => item.AnomalyType).Distinct().Count() >= 3);
            Assert.Equal(bounded.Suggestions.Select(item => item.Id), scanner.Scan(fixture.Reader, fixture.Channels,
                new AnomalyScanOptions(maximumSuggestions: limit)).Suggestions.Select(item => item.Id));
        }

        _output.WriteLine($"Scenario={scenario}; total={full.TotalSuggestionCount}; labels={fixture.Episodes.Count}");
        foreach (var strategy in Enum.GetValues<ExperimentalSpikeScoring.Strategy>())
        {
            var ranked = ExperimentalSpikeScoring.Rank(full.Suggestions, strategy);
            Assert.Equal(ranked.Select(item => item.Id), ExperimentalSpikeScoring.Rank(repeated.Suggestions, strategy).Select(item => item.Id));
            if (strategy == ExperimentalSpikeScoring.Strategy.Current)
                Assert.Equal(full.Suggestions.Select(item => item.Id), ranked.Select(item => item.Id));
            foreach (var limit in new[] { 100, 1000 })
            {
                var matches = Match(fixture.Episodes, ranked.Take(limit));
                var missed = fixture.Episodes.Where(episode => !matches.Contains(episode.Name)).Select(episode => episode.Name);
                _output.WriteLine($"  {strategy} top {limit}: matched={matches.Count}/{fixture.Episodes.Count}; missed={string.Join(",", missed)}; unmatched={limit - matches.Count}");
            }
            foreach (var episode in fixture.Episodes)
            {
                var first = Array.FindIndex(ranked, item => Matches(episode, item));
                _output.WriteLine($"    {strategy} {episode.Name}: rank={(first < 0 ? "not detected" : (first + 1).ToString())}");
            }
        }
    }

    private static HashSet<string> Match(IReadOnlyList<Episode> episodes, IEnumerable<AnomalySuggestion> suggestions)
    {
        var remaining = suggestions.ToList();
        var matched = new HashSet<string>(StringComparer.Ordinal);
        foreach (var episode in episodes.OrderBy(item => item.Start))
        {
            var suggestion = remaining.FirstOrDefault(item => Matches(episode, item));
            if (suggestion is null)
                continue;
            remaining.Remove(suggestion);
            matched.Add(episode.Name);
        }
        return matched;
    }

    private static bool Matches(Episode episode, AnomalySuggestion suggestion) =>
        suggestion.Scope == AnomalyScope.Channel && suggestion.ChannelId == episode.ChannelId &&
        suggestion.AnomalyType == episode.Type && suggestion.StartSequence <= episode.End + episode.Tolerance &&
        suggestion.EndSequence >= episode.Start - episode.Tolerance;

    private static Fixture CreateFixture(int scenario)
    {
        const int count = 7000;
        var channels = Enumerable.Range(0, 9)
            .Select(index => new ChannelDefinition(Guid.Parse($"5fd556c6-683b-4000-8000-{index + 1:D12}"), $"Channel{index}", null))
            .ToArray();
        var index = new ChannelIndex(channels.Select(channel => channel.Id));
        var shift = scenario * 200;
        var freezeEnd = 3000 + shift + (scenario == 0 ? 149 : 79);
        var dropoutEnd = 3900 + shift + (scenario == 0 ? 19 : 39);
        var episodes = new[]
        {
            new Episode("small-quantized-spike", channels[0].Id, AnomalyType.Spike, 1300 + shift, 1300 + shift, 0),
            new Episode("analog-spike", channels[1].Id, AnomalyType.Spike, 2200 + shift, 2200 + shift, 0),
            new Episode("frozen-sensor", channels[2].Id, AnomalyType.Flatline, 3000 + shift, freezeEnd, 2),
            new Episode("missing-values", channels[3].Id, AnomalyType.Dropout, 3900 + shift, dropoutEnd, 0),
            new Episode("level-step", channels[4].Id, AnomalyType.StepChange, 4800 + shift, 4800 + shift, 8),
        };
        var samples = Enumerable.Range(0, count).Select(sequence =>
        {
            double?[] values = new double?[channels.Length];
            values[0] = 100 + (sequence % 31 == 0 ? 0.01 : 0);
            values[1] = 30 + (scenario == 0 ? Math.Sin(sequence * 0.23) : Math.Cos(sequence * 0.17)) * 0.03;
            values[2] = 200 + (sequence % (scenario == 0 ? 7 : 9)) * 0.05;
            values[3] = 50 + (scenario == 0 ? Math.Sin(sequence * 0.13) : Math.Cos(sequence * 0.19));
            values[4] = 20 + (sequence % 5) * 0.01 + (sequence >= 4800 + shift ? (scenario == 0 ? 20 : -10) : 0);
            for (var channel = 5; channel < channels.Length; channel++)
            {
                var period = scenario == 0 ? 23 : 21 + channel;
                values[channel] = 10 + channel + ((sequence + channel * 3 + scenario * 7) % period == 0 ? 0.01 : 0);
            }
            if (sequence == 1300 + shift) values[0] = scenario == 0 ? 99.98 : 100.02;
            if (sequence == 2200 + shift) values[1] = scenario == 0 ? 30.5 : 29.5;
            if (sequence >= 3000 + shift && sequence <= freezeEnd) values[2] = 200;
            if (sequence >= 3900 + shift && sequence <= dropoutEnd) values[3] = null;
            return new TelemetrySample(sequence, new TelemetryTimestamp(sequence * 1_000_000_000L), index, values);
        }).ToArray();
        return new Fixture(new InMemoryTelemetryReader(Guid.Parse($"0f5183a0-b5fd-48ea-8f25-{scenario + 1:D12}"), samples), channels, episodes);
    }

    private sealed record Episode(string Name, Guid ChannelId, AnomalyType Type, long Start, long End, long Tolerance);
    private sealed record Fixture(InMemoryTelemetryReader Reader, ChannelDefinition[] Channels, IReadOnlyList<Episode> Episodes);
}
