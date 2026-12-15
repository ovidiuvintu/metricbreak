using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class SpikeDetectorTests
{
    private static readonly Guid RecordingId = Guid.Parse("e130bdee-a918-4d54-bff4-c632c05e6d70");
    private static readonly ChannelDefinition Channel = new(Guid.Parse("9d8d7667-d7e0-40f3-aa08-0596593b2dbc"), "Pressure", "psi");

    [Fact]
    public void ReportsPositiveAndNegativeOutliersWithIndependentEvidence()
    {
        var values = Pattern(100);
        values[30] = 10;
        values[70] = -12;
        var reader = Reader(values);
        var findings = Detect(reader);
        Assert.Collection(findings,
            positive =>
            {
                Assert.Equal((30, 30, 30), (positive.StartSequence, positive.EndSequence, positive.PeakSequence));
                Assert.Equal(Channel.Id, positive.ChannelId);
                Assert.Equal(new TelemetryTimestamp(30), positive.PeakTimestamp);
                Assert.Equal(SpikeDirection.AboveBaseline, positive.Direction);
                Assert.Equal(10, positive.PeakValue);
                Assert.Equal(0, positive.BaselineMedian);
                Assert.Equal(1, positive.MedianAbsoluteDeviation);
                Assert.Equal(10, positive.AbsoluteDeviation);
                Assert.Equal(6.745, positive.ModifiedZScore!.Value, 12);
                Assert.Equal(32, positive.BaselineSampleCount);
                Assert.Equal(3.5, positive.DetectionThreshold);
                Assert.Equal(new SpikeBaselineEvidence(0, 1, 16), positive.BeforeBaseline);
                Assert.Equal(new SpikeBaselineEvidence(0, 1, 16), positive.AfterBaseline);
            },
            negative =>
            {
                Assert.Equal((70, 70, 70), (negative.StartSequence, negative.EndSequence, negative.PeakSequence));
                Assert.Equal(SpikeDirection.BelowBaseline, negative.Direction);
                Assert.Equal(-12, negative.PeakValue);
                Assert.Equal(-8.094, negative.ModifiedZScore!.Value, 12);
            });
    }

    [Fact]
    public void CombinesContiguousOutliersAndRetainsPeakEvidence()
    {
        var values = Pattern(100);
        values[40] = 12;
        values[41] = 30;
        values[42] = 20;
        var finding = Assert.Single(Detect(Reader(values)));
        Assert.Equal((40, 42, 41), (finding.StartSequence, finding.EndSequence, finding.PeakSequence));
        Assert.Equal(30, finding.PeakValue);
        Assert.Equal(new TelemetryTimestamp(40), finding.StartTimestamp);
        Assert.Equal(new TelemetryTimestamp(42), finding.EndTimestamp);
    }

    [Fact]
    public void ZeroMadPreservesCandidatesWithoutInventingStatisticalStrength()
    {
        var values = Enumerable.Repeat<double?>(100, 100).ToArray();
        values[30] = 100 + 1e-8;
        values[70] = 120;
        var findings = Detect(Reader(values));
        Assert.Equal(new long[] { 30, 70 }, findings.Select(item => item.PeakSequence));
        Assert.All(findings, finding =>
        {
            Assert.Equal(0, finding.MedianAbsoluteDeviation);
            Assert.Null(finding.ModifiedZScore);
            Assert.Null(finding.StatisticalScale);
            Assert.Equal(StatisticalScaleMethod.Unavailable, finding.ScaleMethod);
        });
        Assert.Equal(20, findings[1].AbsoluteDeviation);
        Assert.Empty(Detect(Reader(Enumerable.Repeat<double?>(0, 60).ToArray())));
    }

    [Fact]
    public void SupportsExtremeMagnitudesAndDoesNotEmitNanScores()
    {
        var values = Enumerable.Repeat<double?>(-double.MaxValue, 80).ToArray();
        values[40] = double.MaxValue;
        var finding = Assert.Single(Detect(Reader(values)));
        Assert.Equal(40, finding.PeakSequence);
        Assert.Equal(SpikeDirection.AboveBaseline, finding.Direction);
        Assert.False(finding.AbsoluteDeviation.HasValue);
        Assert.Null(finding.ModifiedZScore);
        Assert.Null(finding.StatisticalScale);
        var score = AnomalyScorer.Score(finding, new AnomalyScanOptions());
        Assert.True(double.IsFinite(score.Severity));
        Assert.True(double.IsFinite(score.Confidence));
        var json = System.Text.Json.JsonSerializer.Serialize(finding);
        Assert.Contains("\"AbsoluteDeviation\":null", json);
    }

    [Fact]
    public void CleanPeriodicSignalsDriftAndSustainedChangesAreNotSpikes()
    {
        var sine = Enumerable.Range(0, 400).Select(i => (double?)(100 + 10 * Math.Sin(i * Math.PI / 20))).ToArray();
        var drift = Enumerable.Range(0, 250).Select(i => (double?)(i * 0.1)).ToArray();
        var step = Enumerable.Range(0, 200).Select(i => (double?)(i < 100 ? 10 : 80)).ToArray();
        var noise = Enumerable.Range(0, 300).Select(i => (double?)((i * 17 % 101) - 50)).ToArray();
        Assert.Empty(Detect(Reader(sine)));
        Assert.Empty(Detect(Reader(drift)));
        Assert.Empty(Detect(Reader(step)));
        Assert.Empty(Detect(Reader(noise)));
    }

    [Fact]
    public void AdjacentOppositeDirectionsStaySeparate()
    {
        var values = Pattern(100);
        values[40] = 20;
        values[41] = -20;
        var findings = Detect(Reader(values));
        Assert.Equal(2, findings.Count);
        Assert.Equal(SpikeDirection.AboveBaseline, findings[0].Direction);
        Assert.Equal(SpikeDirection.BelowBaseline, findings[1].Direction);
    }

    [Fact]
    public void FindsOutlierWithinLocalRegimeDespiteLargeGlobalShift()
    {
        var values = Enumerable.Range(0, 180).Select(i => (double?)(i % 3 - 1 + (i >= 90 ? 1000 : 0))).ToArray();
        values[135] = 1010;
        var spike = Assert.Single(Detect(Reader(values)));
        Assert.Equal(135, spike.PeakSequence);
        Assert.Equal(1000, spike.BaselineMedian);
        Assert.Equal(10, spike.AbsoluteDeviation);
    }

    [Fact]
    public void InvalidSamplesAndGapsLimitBaselineAndSeparateEpisodes()
    {
        var values = Pattern(100);
        values[20] = double.NaN;
        values[25] = 50;
        values[50] = 50;
        values[51] = 50;
        values[80] = double.PositiveInfinity;
        var times = Enumerable.Range(0, 100).Select(i => (long)(i < 51 ? i : i + 20)).ToArray();
        var findings = Detect(Reader(values, times));
        Assert.DoesNotContain(findings, item => item.StartSequence <= 25 && item.EndSequence >= 25);
        Assert.DoesNotContain(findings, item => item.StartSequence <= 50 && item.EndSequence >= 50);
        Assert.DoesNotContain(findings, item => item.StartSequence <= 51 && item.EndSequence >= 51);

        var backwards = Enumerable.Range(0, 100).Select(i => (long)(i == 51 ? 30 : i)).ToArray();
        var reversedFindings = Detect(Reader(values, backwards));
        Assert.DoesNotContain(reversedFindings, item => item.StartSequence <= 50 && item.EndSequence >= 50);
        Assert.DoesNotContain(reversedFindings, item => item.StartSequence <= 51 && item.EndSequence >= 51);
    }

    [Fact]
    public void DuplicateTimestampsRemainDistinctAndIdentityUsesSequences()
    {
        var values = Pattern(80);
        values[40] = 20;
        values[41] = 30;
        var times = Enumerable.Range(0, 80).Select(i => (long)(i == 41 ? 40 : i)).ToArray();
        var reader = Reader(values, times);
        var first = Assert.Single(Detect(reader));
        var second = Assert.Single(Detect(reader));
        Assert.Equal(first, second);
        Assert.Equal((40, 41, 41), (first.StartSequence, first.EndSequence, first.PeakSequence));
        Assert.Equal(first.StartTimestamp, first.EndTimestamp);
        string Identity(SpikeEvidence evidence) => AnomalySuggestionIdentity.Create(RecordingId, "test-v1",
            AnomalySensitivity.Balanced, AnomalyScope.Channel, evidence.ChannelId, AnomalyType.Spike,
            evidence.StartSequence, evidence.EndSequence, evidence.PeakSequence);
        Assert.Equal(Identity(first), Identity(second));
    }

    [Fact]
    public void HonorsPresetsAndValidatesWindowConfiguration()
    {
        var values = Pattern(80);
        values[40] = 5;
        var reader = Reader(values);
        Assert.Single(Detect(reader, new AnomalyScanOptions(AnomalySensitivity.Sensitive)));
        Assert.Empty(Detect(reader, new AnomalyScanOptions(AnomalySensitivity.Balanced)));
        Assert.Empty(Detect(reader, new AnomalyScanOptions(AnomalySensitivity.Conservative)));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(spikeBaselineWindowSize: 1));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(spikeBaselineWindowSize: 257));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(spikeMinimumBaselineSamplesPerSide: 17));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(spikeMinimumBaselineSamplesPerSide: 1));
        Assert.Equal(10, new AnomalyScanOptions(spikeBaselineWindowSize: 10).SpikeBaselineWindowSize);
    }

    [Fact]
    public void InsufficientDataDoesNotCreateCandidate()
    {
        Assert.Empty(Detect(Reader([])));
        Assert.Empty(Detect(Reader([1, 1, 1, 100, 1, 1, 1])));
        var channel = new ChannelDefinition(Guid.NewGuid(), "State", null, ChannelValueType.Boolean);
        Assert.Throws<ArgumentException>(() => SpikeDetector.DetectChannel(Reader([]), channel, new AnomalyScanOptions(), _ => { }));
    }

    [Fact]
    public void CancellationThrowsAndDoesNotMutateSource()
    {
        var values = Pattern(80);
        values[40] = 20;
        var reader = Reader(values);
        var before = reader.Read(40);
        using var source = new CancellationTokenSource();
        source.Cancel();
        Assert.Throws<OperationCanceledException>(() => SpikeDetector.DetectChannel(reader, Channel, new AnomalyScanOptions(), _ => { }, cancellationToken: source.Token));
        Detect(reader);
        Assert.Same(before, reader.Read(40));
        Assert.Equal(20, reader.Read(40).GetValue(Channel.Id));
    }

    [Fact]
    public void CancellationDuringDetectionThrows()
    {
        var inner = Reader(Pattern(100));
        var cadence = RecordingCadenceProfiler.Profile(inner);
        using var source = new CancellationTokenSource();
        var reader = new CancellingReader(inner, source);
        Assert.Throws<OperationCanceledException>(() => SpikeDetector.DetectChannel(reader, Channel,
            new AnomalyScanOptions(), _ => { }, cadence, source.Token));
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

    private static double?[] Pattern(int count) => Enumerable.Range(0, count).Select(i => (double?)(i % 3 - 1)).ToArray();

    private static List<SpikeEvidence> Detect(ITelemetryReader reader, AnomalyScanOptions? options = null)
    {
        var findings = new List<SpikeEvidence>();
        SpikeDetector.DetectChannel(reader, Channel, options ?? new AnomalyScanOptions(), findings.Add);
        return findings;
    }

    private static InMemoryTelemetryReader Reader(double?[] values, long[]? times = null) => new(
        RecordingId, values.Select((value, index) => new TelemetrySample(index,
            new TelemetryTimestamp(times?[index] ?? index), new Dictionary<Guid, double?> { [Channel.Id] = value })));
}
