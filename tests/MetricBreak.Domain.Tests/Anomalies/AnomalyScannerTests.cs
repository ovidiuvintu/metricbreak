using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Breakpoints;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class AnomalyScannerTests
{
    private static readonly Guid _recordingId = Guid.Parse("e130bdee-a918-4d54-bff4-c632c05e6d70");
    private static readonly ChannelDefinition _pressure = new(Guid.Parse("9d8d7667-d7e0-40f3-aa08-0596593b2dbc"), "Pressure", "psi");

    [Fact]
    public void ScanRunsDetectorsWithStableEvidenceSuggestionsAndBreakpointIds()
    {
        var values = Enumerable.Range(0, 180).Select(index => (double?)(100 + index % 3)).ToArray();
        values[25] = 1000;
        values[50] = null;
        values[51] = double.NaN;
        for (var index = 80; index < 105; index++) values[index] = 250;
        for (var index = 130; index < 150; index++) values[index] = 500;
        var times = Enumerable.Range(0, values.Length)
            .Select(index => (long)(index < 165 ? index : index + 100) * 1_000_000_000L).ToArray();
        var reader = Reader(values, times);
        var before = reader.Read(25);
        var scanner = new AnomalyScanner();

        var first = scanner.Scan(reader, [_pressure]);
        var second = scanner.Scan(reader, [_pressure]);

        Assert.Equal(values.Length, first.SamplesAnalyzed);
        Assert.Equal(1, first.NumericChannelsAnalyzed);
        Assert.Equal(first.Suggestions.Select(static suggestion => suggestion.Id),
            second.Suggestions.Select(static suggestion => suggestion.Id));
        Assert.Equal(first.Suggestions.Select(static suggestion => suggestion.SeverityScore),
            second.Suggestions.Select(static suggestion => suggestion.SeverityScore));
        Assert.Contains(first.Suggestions, static suggestion => suggestion.AnomalyType == AnomalyType.Spike);
        Assert.Contains(first.Suggestions, static suggestion => suggestion.AnomalyType == AnomalyType.Flatline);
        Assert.Contains(first.Suggestions, static suggestion => suggestion.AnomalyType == AnomalyType.StepChange);
        Assert.Contains(first.Suggestions, static suggestion => suggestion.AnomalyType == AnomalyType.Dropout);
        Assert.All(first.Suggestions, suggestion => Assert.NotNull(suggestion.Evidence));
        Assert.All(first.Suggestions, suggestion => Assert.Equal(suggestion.SeverityScore,
            AnomalyScorer.Score(suggestion.Evidence!, new AnomalyScanOptions()).Severity));
        var spike = Assert.Single(first.Suggestions, static suggestion => suggestion.AnomalyType == AnomalyType.Spike);
        Assert.IsType<SpikeEvidence>(spike.Evidence);
        Assert.IsType<ConditionalBreakpoint>(spike.SuggestedBreakpoint);
        Assert.Equal(spike.SuggestedBreakpoint!.Id,
            Assert.Single(second.Suggestions, suggestion => suggestion.Id == spike.Id).SuggestedBreakpoint!.Id);
        Assert.Same(before, reader.Read(25));
    }

    [Fact]
    public void ScanRanksDeterministicallyAndReportsTruncationAndOverallMaximum()
    {
        var values = Enumerable.Range(0, 90).Select(static _ => (double?)1).ToArray();
        for (var index = 2; index < values.Length; index += 3) values[index] = null;
        var options = new AnomalyScanOptions(maximumSuggestions: 2);
        var scanner = new AnomalyScanner();
        var first = scanner.Scan(Reader(values), [_pressure], options);
        var second = scanner.Scan(Reader(values), [_pressure], options);

        Assert.True(first.Truncated);
        Assert.True(first.TotalSuggestionCount > first.Suggestions.Count);
        Assert.Equal(first.TotalSuggestionCount, second.TotalSuggestionCount);
        Assert.Equal(first.MaximumSeverity, second.MaximumSeverity);
        Assert.Equal(first.Suggestions.Select(static suggestion => suggestion.Id),
            second.Suggestions.Select(static suggestion => suggestion.Id));
        Assert.Equal(first.MaximumSeverity, first.Suggestions.Max(static suggestion => suggestion.SeverityScore));
        Assert.Equal(first.Suggestions.OrderByDescending(static suggestion => suggestion.SeverityScore)
            .ThenByDescending(static suggestion => suggestion.Confidence)
            .ThenBy(static suggestion => suggestion.StartSequence)
            .Select(static suggestion => suggestion.Id), first.Suggestions.Select(static suggestion => suggestion.Id));
    }

    [Fact]
    public void CancellationThrowsAndProgressReportsCompletionOnlyAfterFullScan()
    {
        var reader = Reader(Enumerable.Range(0, 80).Select(static _ => (double?)1).ToArray());
        var progress = new List<AnomalyScanProgress>();
        var result = new AnomalyScanner().Scan(reader, [_pressure], progress: new InlineProgress(progress.Add));
        Assert.Equal(AnomalyScanStage.Completed, progress[^1].Stage);
        Assert.Equal(0, result.TotalSuggestionCount);

        using var source = new CancellationTokenSource();
        var cancellingReader = new CancellingReader(reader, source);
        Assert.Throws<OperationCanceledException>(() => new AnomalyScanner().Scan(
            cancellingReader, [_pressure], cancellationToken: source.Token));
    }

    [Fact]
    public void ScanRejectsRecordingsBeyondSupportedSampleAndChannelLimits()
    {
        var oversizedReader = Reader(Enumerable.Repeat<double?>(1, RecordingLimits.MaximumAnomalyScanSamples + 1).ToArray());
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanner().Scan(oversizedReader, [_pressure]));

        var targetReader = Reader(Enumerable.Repeat<double?>(1, RecordingLimits.MaximumAnomalyScanSamples).ToArray());
        var targetResult = new AnomalyScanner().Scan(targetReader, [_pressure]);
        Assert.Equal(RecordingLimits.MaximumAnomalyScanSamples, targetResult.SamplesAnalyzed);

        var reader = Reader([1]);
        var tooManyChannels = Enumerable.Range(0, RecordingLimits.MaximumChannels + 1)
            .Select(index => new ChannelDefinition(Guid.NewGuid(), $"Channel{index}", null))
            .ToArray();
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanner().Scan(reader, tooManyChannels));
    }

    [Fact]
    public void RepeatedLargeCandidateScansRemainDeterministicAndDoNotRetainPartialState()
    {
        var values = Enumerable.Range(0, 2_000)
            .Select(index => index % 7 == 0 ? (double?)null : index % 5 == 0 ? (double?)1_000 : (double?)1)
            .ToArray();
        var reader = Reader(values);
        var scanner = new AnomalyScanner();

        var first = scanner.Scan(reader, [_pressure], new AnomalyScanOptions(maximumSuggestions: 100));
        for (var iteration = 0; iteration < 20; iteration++)
        {
            var repeated = scanner.Scan(reader, [_pressure], new AnomalyScanOptions(maximumSuggestions: 100));
            Assert.Equal(first.TotalSuggestionCount, repeated.TotalSuggestionCount);
            Assert.Equal(first.MaximumSeverity, repeated.MaximumSeverity);
            Assert.Equal(first.Suggestions.Select(static suggestion => suggestion.Id),
                repeated.Suggestions.Select(static suggestion => suggestion.Id));
        }

        GC.Collect();
        GC.WaitForPendingFinalizers();
        GC.Collect();
        Assert.Equal(100, first.Suggestions.Count);
    }

    [Fact]
    public void NonNumericChannelsAreExcludedAndOptionsAreBounded()
    {
        var channel = new ChannelDefinition(Guid.NewGuid(), "Status", null, ChannelValueType.Boolean);
        var reader = Reader(Enumerable.Repeat<double?>(1, 12).ToArray());
        var result = new AnomalyScanner().Scan(reader, [channel]);
        Assert.Equal(0, result.NumericChannelsAnalyzed);
        Assert.Empty(result.Suggestions);
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(maximumSuggestions: 0));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(maximumSuggestions: 10_001));
    }

    private static InMemoryTelemetryReader Reader(double?[] values, long[]? times = null) => new(
        _recordingId, values.Select((value, index) => new TelemetrySample(index,
            new TelemetryTimestamp(times?[index] ?? index * 1_000_000_000L),
            new Dictionary<Guid, double?> { [_pressure.Id] = value })));

    private sealed class InlineProgress(Action<AnomalyScanProgress> report) : IProgress<AnomalyScanProgress>
    {
        public void Report(AnomalyScanProgress value) => report(value);
    }

    private sealed class CancellingReader(ITelemetryReader inner, CancellationTokenSource source) : ITelemetryReader
    {
        public Guid RecordingId => inner.RecordingId;
        public long SampleCount => inner.SampleCount;

        public TelemetrySample Read(long sequenceNumber)
        {
            var sample = inner.Read(sequenceNumber);
            source.Cancel();
            return sample;
        }
    }
}
