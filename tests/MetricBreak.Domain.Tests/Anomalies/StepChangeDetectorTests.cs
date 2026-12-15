using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class StepChangeDetectorTests
{
    private static readonly Guid RecordingId = Guid.Parse("e130bdee-a918-4d54-bff4-c632c05e6d70");
    private static readonly ChannelDefinition Channel = new(Guid.Parse("9d8d7667-d7e0-40f3-aa08-0596593b2dbc"), "PumpRate", "bpm");

    [Fact]
    public void DetectsSustainedUpwardShiftWithEvidenceAndPercentage()
    {
        var values = Enumerable.Range(0, 100).Select(i => (double?)(10 + i % 3)).ToArray();
        for (var i = 40; i < values.Length; i++) values[i] += 50;
        var finding = Assert.Single(Detect(Reader(values)));
        Assert.Equal(40, finding.TransitionSequence);
        Assert.Equal(59, finding.ConfirmationSequence);
        Assert.Equal(11, finding.PreviousBaseline);
        Assert.Equal(61, finding.NewBaseline);
        Assert.Equal(50, finding.AbsoluteBaselineDifference);
        Assert.Equal(100d * 50 / 11, finding.PercentageDifference!.Value, 10);
        Assert.Equal(StepChangeDirection.Upward, finding.Direction);
        Assert.True(finding.NormalizedDeviation > finding.DetectionThreshold);
        Assert.Equal(StatisticalScaleMethod.MedianAbsoluteDeviation, finding.ScaleMethod);
        Assert.True(finding.StatisticalScale > 0);
        Assert.Equal(12, finding.SamplesPerBaseline);
        Assert.Equal(8, finding.PersistenceSampleCount);
        Assert.Equal(19m, finding.PersistenceNanoseconds);
        Assert.Equal(new TelemetryTimestamp(40), finding.TransitionTimestamp);
        Assert.Equal(new TelemetryTimestamp(59), finding.ConfirmationTimestamp);
    }

    [Fact]
    public void DetectsDownwardAndZeroBaselineHasUnavailablePercentage()
    {
        var values = Enumerable.Range(0, 100).Select(i => (double?)(100 + i % 2)).ToArray();
        for (var i = 50; i < values.Length; i++) values[i] = 20 + i % 2;
        var down = Assert.Single(Detect(Reader(values)));
        Assert.Equal(StepChangeDirection.Downward, down.Direction);
        Assert.InRange(Assert.IsType<double>(down.AbsoluteBaselineDifference), 79.9, 80.1);
        var zero = Enumerable.Range(0, 70).Select(i => (double?)(i < 30 ? 0 : 10)).ToArray();
        var zeroFinding = Assert.Single(Detect(Reader(zero)));
        Assert.Equal(0, zeroFinding.PreviousBaseline);
        Assert.Null(zeroFinding.PercentageDifference);
    }

    [Fact]
    public void FindsMultipleDistinctTransitionsWithoutRepeatingSameTransition()
    {
        var values = Enumerable.Range(0, 150).Select(i => (double?)(i < 40 ? 0 : i < 85 ? 100 : 10)).ToArray();
        var findings = Detect(Reader(values));
        Assert.Equal(2, findings.Count);
        Assert.Equal((40, 85), (findings[0].TransitionSequence, findings[1].TransitionSequence));
        Assert.Equal(StepChangeDirection.Upward, findings[0].Direction);
        Assert.Equal(StepChangeDirection.Downward, findings[1].Direction);
    }

    [Fact]
    public void RejectsTransientPulseAndGradualRamp()
    {
        var pulse = Enumerable.Range(0, 100).Select(i => (double?)(i is >= 40 and < 48 ? 100 : 0)).ToArray();
        var ramp = Enumerable.Range(0, 180).Select(i => (double?)(i < 60 ? 0 : i < 120 ? (i - 60) * 2 : 120)).ToArray();
        Assert.Empty(Detect(Reader(pulse)));
        Assert.Empty(Detect(Reader(ramp)));
    }

    [Fact]
    public void CleanPeriodicAndBoundedNoiseDoNotCreateChanges()
    {
        var sine = Enumerable.Range(0, 400).Select(i => (double?)(100 + 10 * Math.Sin(i * Math.PI / 20))).ToArray();
        var noise = Enumerable.Range(0, 500).Select(i => (double?)((i * 17 % 101) - 50)).ToArray();
        Assert.Empty(Detect(Reader(sine)));
        Assert.Empty(Detect(Reader(noise)));
    }

    [Fact]
    public void MissingValuesAndSamplingGapsAreNotBridged()
    {
        var values = Enumerable.Range(0, 100).Select(i => (double?)(i < 45 ? 0 : 100)).ToArray();
        values[39] = null;
        Assert.Empty(Detect(Reader(values)));
        values[39] = 0;
        var times = Enumerable.Range(0, 100).Select(i => (long)(i < 45 ? i : i + 100)).ToArray();
        Assert.Empty(Detect(Reader(values, times)));
    }

    [Theory]
    [InlineData(100)]
    [InlineData(-100)]
    public void ConfirmationCannotBridgeDiscontinuityAtPersistenceBoundary(int offset)
    {
        var values = Enumerable.Range(0, 100).Select(i => (double?)(i < 40 ? 0 : 100)).ToArray();
        var times = Enumerable.Range(0, 100).Select(i => (long)(i < 52 ? i : i + offset)).ToArray();
        Assert.Empty(Detect(Reader(values, times)));
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(0)]
    [InlineData(2)]
    public void ConfirmationAcceptsContinuousPersistenceBoundary(int offset)
    {
        var values = Enumerable.Range(0, 100).Select(i => (double?)(i < 40 ? 0 : 100)).ToArray();
        var times = Enumerable.Range(0, 100).Select(i => (long)(i < 52 ? i : i + offset)).ToArray();
        var finding = Assert.Single(Detect(Reader(values, times)));
        Assert.Equal(40, finding.TransitionSequence);
        Assert.Equal(59, finding.ConfirmationSequence);
        Assert.Equal(19m + offset, finding.PersistenceNanoseconds);
        Assert.Equal(new TelemetryTimestamp(59 + offset), finding.ConfirmationTimestamp);
    }

    [Fact]
    public void DuplicateTimestampsRemainAndBackwardTimestampsBreakWindows()
    {
        var values = Enumerable.Range(0, 100).Select(i => (double?)(i < 40 ? 1 : 50)).ToArray();
        var duplicateTimes = Enumerable.Range(0, 100).Select(i => (long)(i is >= 40 and < 60 ? 40 : i)).ToArray();
        var finding = Assert.Single(Detect(Reader(values, duplicateTimes)));
        Assert.Equal(40, finding.TransitionSequence);
        Assert.Equal(finding.TransitionTimestamp, Reader(values, duplicateTimes).Read(40).Timestamp);
        var backwardTimes = Enumerable.Range(0, 100).Select(i => (long)(i == 40 ? 0 : i)).ToArray();
        Assert.Empty(Detect(Reader(values, backwardTimes)));
    }

    [Fact]
    public void SensitivityAndWindowOptionsAreValidated()
    {
        var values = Enumerable.Range(0, 80).Select(i => (double?)(i < 35 ? i % 3 : 7 + i % 3)).ToArray();
        var reader = Reader(values);
        Assert.Empty(Detect(reader, new AnomalyScanOptions(AnomalySensitivity.Conservative)));
        Assert.Single(Detect(reader, new AnomalyScanOptions(AnomalySensitivity.Balanced)));
        Assert.Single(Detect(reader, new AnomalyScanOptions(AnomalySensitivity.Sensitive)));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(stepChangeWindowSize: 3));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(stepChangeWindowSize: 257));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(stepChangePersistenceSamples: 1));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(stepChangeWindowSize: 8, stepChangePersistenceSamples: 9));
        Assert.Equal(10, new AnomalyScanOptions(stepChangeWindowSize: 10, stepChangePersistenceSamples: 6).StepChangeWindowSize);
        Assert.Equal(6, new AnomalyScanOptions(stepChangeWindowSize: 10, stepChangePersistenceSamples: 6).StepChangePersistenceSamples);
    }

    [Fact]
    public void ExtremeMagnitudesAndShortRecordingsAreHandled()
    {
        var values = Enumerable.Range(0, 60).Select(i => (double?)(i < 30 ? -double.MaxValue : double.MaxValue)).ToArray();
        var result = Assert.Single(Detect(Reader(values)));
        Assert.False(result.AbsoluteBaselineDifference.HasValue);
        Assert.Null(result.NormalizedDeviation);
        Assert.Null(result.StatisticalScale);
        Assert.Equal(StatisticalScaleMethod.Unavailable, result.ScaleMethod);
        var score = AnomalyScorer.Score(result, new AnomalyScanOptions());
        Assert.True(double.IsFinite(score.Severity));
        Assert.True(double.IsFinite(score.Confidence));
        var json = System.Text.Json.JsonSerializer.Serialize(result);
        Assert.Contains("\"AbsoluteBaselineDifference\":null", json);
        Assert.Empty(Detect(Reader([1, 2, 3, 100, 100, 100])));
    }

    [Fact]
    public void OverflowingDifferenceUsesRepresentableNormalizedStrength()
    {
        var values = Enumerable.Range(0, 100)
            .Select(i => (double?)((i < 40 ? -1e308 : 1e308) + (i % 2 == 0 ? -1e307 : 1e307)))
            .ToArray();
        var result = Assert.Single(Detect(Reader(values)));
        Assert.Equal(40, result.TransitionSequence);
        Assert.False(result.AbsoluteBaselineDifference.HasValue);
        Assert.Equal(StatisticalScaleMethod.MedianAbsoluteDeviation, result.ScaleMethod);
        var expectedStrength = (result.NewBaseline / 2 - result.PreviousBaseline / 2) / (result.StatisticalScale!.Value / 2);
        Assert.Equal(expectedStrength, result.NormalizedDeviation!.Value, 10);
        Assert.InRange(expectedStrength, 13, 14);
        Assert.InRange(AnomalyScorer.Score(result, new AnomalyScanOptions()).Severity, 0.6, 0.7);
        System.Text.Json.JsonSerializer.Serialize(result);
    }

    [Fact]
    public void HonorsCancellationAndDoesNotMutateSourceTelemetry()
    {
        var reader = Reader(Enumerable.Range(0, 80).Select(i => (double?)(i < 40 ? 0 : 100)).ToArray());
        var transition = reader.Read(40);
        using var source = new CancellationTokenSource();
        source.Cancel();
        Assert.Throws<OperationCanceledException>(() => StepChangeDetector.DetectChannel(reader, Channel, new(), _ => { }, cancellationToken: source.Token));
        var findings = Detect(reader);
        Assert.Single(findings);
        Assert.Same(transition, reader.Read(40));
        using var during = new CancellationTokenSource();
        var cadence = RecordingCadenceProfiler.Profile(reader);
        Assert.Throws<OperationCanceledException>(() => StepChangeDetector.DetectChannel(new CancellingReader(reader, during), Channel,
            new(), _ => { }, cadence, during.Token));
    }

    [Fact]
    public void RejectsNonNumericChannel()
    {
        var channel = new ChannelDefinition(Guid.NewGuid(), "Status", null, ChannelValueType.Boolean);
        Assert.Throws<ArgumentException>(() => StepChangeDetector.DetectChannel(Reader([]), channel, new(), _ => { }));
    }

    private static List<StepChangeEvidence> Detect(ITelemetryReader reader, AnomalyScanOptions? options = null)
    {
        var results = new List<StepChangeEvidence>();
        StepChangeDetector.DetectChannel(reader, Channel, options ?? new AnomalyScanOptions(), results.Add);
        return results;
    }

    private static InMemoryTelemetryReader Reader(double?[] values, long[]? times = null) => new(
        RecordingId, values.Select((value, index) => new TelemetrySample(index,
            new TelemetryTimestamp(times?[index] ?? index), new Dictionary<Guid, double?> { [Channel.Id] = value })));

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
