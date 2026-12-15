using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class QuantizedSpikeScoringTests
{
    private static readonly Guid RecordingId = Guid.Parse("2b36294a-ac99-4814-8557-7e7db26d305d");
    private static readonly ChannelDefinition Channel = new(Guid.Parse("9ead30b1-705d-4c64-8b5a-891a019fa240"), "Quantized", null);
    private readonly Xunit.Abstractions.ITestOutputHelper _output;

    public QuantizedSpikeScoringTests(Xunit.Abstractions.ITestOutputHelper output) => _output = output;

    [Fact]
    public void ZeroMadEvidenceDoesNotTurnNumericalFloorsIntoSeverityOrConfidence()
    {
        var timestamp = new TelemetryTimestamp(1);
        var baseline = new SpikeBaselineEvidence(0, 0, 16);
        var spike = new SpikeEvidence(Channel.Id, 10, timestamp, 10, timestamp, 10, timestamp,
            0.001, 0, 0, 0.001, null, SpikeDirection.AboveBaseline, 32, 3.5, baseline, baseline);
        var options = new AnomalyScanOptions();
        var (spikeSeverity, spikeConfidence) = AnomalyScorer.Score(spike, options);
        Assert.Equal(0.5, spikeSeverity);
        Assert.InRange(spikeConfidence, 0, 0.5);

        var step = new StepChangeEvidence(Channel.Id, 10, timestamp, 18, timestamp, 0, 0.001,
            0, 0, 0.001, null, double.MaxValue, StepChangeDirection.Upward, 12, 8,
            8_000_000_000, 4);
        var (stepSeverity, stepConfidence) = AnomalyScorer.Score(step, options);
        Assert.Equal(0.4375, stepSeverity);
        Assert.InRange(stepConfidence, 0, 0.65);
        Assert.True(double.IsFinite(stepSeverity));
        Assert.True(double.IsFinite(stepConfidence));
    }

    [Theory]
    [InlineData(100d, 0.01d)]
    [InlineData(-100d, -0.01d)]
    public void NearResolutionMadDoesNotInflateSpikeSeverity(double baseline, double deviation)
    {
        var below = Math.BitDecrement(baseline);
        var above = Math.BitIncrement(baseline);
        var index = new ChannelIndex([Channel.Id]);
        var samples = Enumerable.Range(0, 100).Select(sequence =>
            new TelemetrySample(sequence, new TelemetryTimestamp(sequence), index,
                [(double?)(sequence == 50 ? baseline + deviation : sequence % 2 == 0 ? below : above)])).ToArray();
        var reader = new InMemoryTelemetryReader(RecordingId, samples);
        var result = new AnomalyScanner().Scan(reader, [Channel]);
        var suggestion = Assert.Single(result.Suggestions, item => item.AnomalyType == AnomalyType.Spike &&
            item.StartSequence <= 50 && item.EndSequence >= 50);
        var evidence = Assert.IsType<SpikeEvidence>(suggestion.Evidence);

        Assert.True(evidence.MedianAbsoluteDeviation > 0);
        Assert.Null(evidence.ModifiedZScore);
        Assert.Null(evidence.StatisticalScale);
        Assert.Equal(StatisticalScaleMethod.Unavailable, evidence.ScaleMethod);
        Assert.Equal(0.5, suggestion.SeverityScore);
        Assert.InRange(suggestion.Confidence, 0, 0.5);
    }

    [Fact]
    public void SmallButMeaningfulMadRetainsModifiedZScore()
    {
        const double amplitude = 1e-200;
        var index = new ChannelIndex([Channel.Id]);
        var samples = Enumerable.Range(0, 100).Select(sequence =>
            new TelemetrySample(sequence, new TelemetryTimestamp(sequence), index,
                [(double?)(sequence == 50 ? 10 * amplitude : (sequence % 4 - 1) * amplitude)])).ToArray();
        var result = new AnomalyScanner().Scan(new InMemoryTelemetryReader(RecordingId, samples), [Channel]);
        var suggestion = Assert.Single(result.Suggestions, item => item.AnomalyType == AnomalyType.Spike &&
            item.StartSequence <= 50 && item.EndSequence >= 50);
        var evidence = Assert.IsType<SpikeEvidence>(suggestion.Evidence);

        Assert.Equal(StatisticalScaleMethod.MedianAbsoluteDeviation, evidence.ScaleMethod);
        Assert.True(evidence.MedianAbsoluteDeviation > 0);
        Assert.Equal(0.6745 * (evidence.PeakValue - evidence.BaselineMedian) / evidence.MedianAbsoluteDeviation,
            evidence.ModifiedZScore!.Value, 10);
        Assert.InRange(suggestion.SeverityScore, 0, 1);
        Assert.InRange(suggestion.Confidence, 0, 1);
    }

    [Theory]
    [InlineData(0, 1, 1)]
    [InlineData(100, 1, 1)]
    [InlineData(-100, 1, 1)]
    [InlineData(100, 10, 1)]
    [InlineData(100, 1, 0.01)]
    public void CompareScoringOnQuantizedSignalsWithLabeledSpikes(double offset, double scale, double spikeMagnitude)
    {
        var index = new ChannelIndex([Channel.Id]);
        var samples = Enumerable.Range(0, 360).Select(sequence =>
        {
            var deviation = sequence switch
            {
                120 => spikeMagnitude,
                220 => -spikeMagnitude,
                _ when sequence % 31 == 0 => 0.01d,
                _ => 0d,
            };
            return new TelemetrySample(sequence, new TelemetryTimestamp(sequence * 1_000_000_000L), index,
                [(double?)(offset + deviation * scale)]);
        }).ToArray();
        var reader = new InMemoryTelemetryReader(RecordingId, samples);
        var scanner = new AnomalyScanner();
        var result = scanner.Scan(reader, [Channel]);
        var repeated = scanner.Scan(reader, [Channel]);
        Assert.False(result.Truncated);
        Assert.Equal(result.Suggestions.Select(item => item.Id), repeated.Suggestions.Select(item => item.Id));
        foreach (var sequence in new[] { 120, 220 })
            Assert.Contains(result.Suggestions, item => item.AnomalyType == AnomalyType.Spike &&
                item.StartSequence <= sequence && item.EndSequence >= sequence);

        foreach (var strategy in Enum.GetValues<ExperimentalSpikeScoring.Strategy>())
        {
            var ranked = ExperimentalSpikeScoring.Rank(result.Suggestions, strategy);
            var correct = ranked.Take(5).Count(IsLabeledSpike);
            var labeled = ranked.Where(IsLabeledSpike).ToArray();
            Assert.Equal(2, labeled.Length);
            Assert.Equal(ranked.Select(item => item.Id), ExperimentalSpikeScoring.Rank(repeated.Suggestions, strategy).Select(item => item.Id));
            Assert.All(labeled, item =>
            {
                var evidence = Assert.IsType<SpikeEvidence>(item.Evidence);
                Assert.Null(evidence.ModifiedZScore);
                Assert.Equal(StatisticalScaleMethod.RecurringIncrement, evidence.ScaleMethod);
                Assert.True(evidence.StatisticalScale > 0);
            });
            Assert.All(ranked, item => Assert.InRange(ExperimentalSpikeScoring.Severity(item, strategy), 0, 1));
            if (strategy == ExperimentalSpikeScoring.Strategy.Current)
            {
                var expectedStrength = spikeMagnitude / 0.01;
                var expectedSeverity = expectedStrength / (expectedStrength + 3.5);
                Assert.All(labeled, item => Assert.Equal(expectedSeverity, item.SeverityScore, 6));
            }
            _output.WriteLine($"offset={offset}; scale={scale}; spike={spikeMagnitude}; strategy={strategy}; total={ranked.Length}; labeled-top5={correct}; " +
                $"labeled-ranks={string.Join(",", labeled.Select(item => Array.IndexOf(ranked, item) + 1))}; " +
                $"labeled-scores={string.Join(",", labeled.Select(item => ExperimentalSpikeScoring.Severity(item, strategy).ToString("G6")))}");
        }
    }

    private static bool IsLabeledSpike(AnomalySuggestion item) => item.AnomalyType == AnomalyType.Spike &&
        (item.StartSequence <= 120 && item.EndSequence >= 120 || item.StartSequence <= 220 && item.EndSequence >= 220);
}

internal static class ExperimentalSpikeScoring
{
    internal enum Strategy
    {
        Current,
        ThresholdFallback,
        RelativeOnePercent,
    }

    internal static double Severity(AnomalySuggestion suggestion, Strategy strategy)
    {
        if (strategy == Strategy.Current || suggestion.Evidence is not SpikeEvidence { ModifiedZScore: null } spike)
            return suggestion.SeverityScore;
        if (strategy == Strategy.ThresholdFallback)
            return 0.5;
        var deviation = spike.AbsoluteDeviation ?? throw new InvalidOperationException("The experimental score requires a representable deviation.");
        var scale = Math.Max(Math.Abs(spike.BaselineMedian) * 0.01, 1e-12);
        return deviation / (deviation + scale);
    }

    internal static AnomalySuggestion[] Rank(IEnumerable<AnomalySuggestion> suggestions, Strategy strategy) => suggestions
        .OrderByDescending(item => Severity(item, strategy))
        .ThenByDescending(item => item.Confidence)
        .ThenBy(item => item.StartSequence)
        .ThenBy(item => item.Id, StringComparer.Ordinal)
        .ToArray();
}
