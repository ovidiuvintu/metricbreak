using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class FlatlineDetectorTests
{
    private static readonly Guid RecordingId = Guid.Parse("e130bdee-a918-4d54-bff4-c632c05e6d70");
    private static readonly ChannelDefinition Channel = new(Guid.Parse("9d8d7667-d7e0-40f3-aa08-0596593b2dbc"), "Pressure", "psi");

    [Fact]
    public void VariableSignalBecomesFrozenWithExactBoundariesAndEvidence()
    {
        var values = Enumerable.Range(0, 60).Select(i => (double?)(100 + i % 3)).ToArray();
        for (var i = 30; i < 45; i++) values[i] = 123;
        var result = Assert.Single(Detect(Reader(values)));
        Assert.Equal((30, 44, 39), (result.StartSequence, result.EndSequence, result.TriggerSequence));
        Assert.Equal((new TelemetryTimestamp(30), new TelemetryTimestamp(44), new TelemetryTimestamp(39)),
            (result.StartTimestamp, result.EndTimestamp, result.TriggerTimestamp));
        Assert.Equal(15, result.SampleCount);
        Assert.Equal(14m, result.ElapsedNanoseconds);
        Assert.Equal(123, result.RepresentativeValue);
        Assert.InRange(result.Tolerance, 0.019, 0.041);
        Assert.True(result.PriorChangeCount >= 6);
        Assert.True(result.PriorIntervalCount >= result.PriorChangeCount);
        Assert.True(result.MedianPriorChange > 0);
    }

    [Fact]
    public void ConstantAndLegitimateZeroChannelsAreNotReported()
    {
        Assert.Empty(Detect(Reader(Enumerable.Repeat<double?>(0, 100).ToArray())));
        Assert.Empty(Detect(Reader(Enumerable.Repeat<double?>(42, 100).ToArray())));
        Assert.Empty(Detect(Reader(Enumerable.Repeat<double?>(null, 100).ToArray())));
        Assert.Empty(Detect(Reader([])));
    }

    [Fact]
    public void ShutdownCanBeReportedAsStableObservationWithoutFaultClaim()
    {
        var values = Enumerable.Range(0, 70).Select(i => (double?)(i < 30 ? 10 + i % 3 : 0)).ToArray();
        var candidate = Assert.Single(Detect(Reader(values)));
        Assert.Equal(0, candidate.RepresentativeValue);
        Assert.Equal((30, 69), (candidate.StartSequence, candidate.EndSequence));
    }

    [Fact]
    public void PresetMinimumControlsQualification()
    {
        var values = Enumerable.Range(0, 60).Select(i => (double?)(100 + i % 3)).ToArray();
        for (var i = 30; i < 37; i++) values[i] = 123;
        var reader = Reader(values);
        Assert.Empty(Detect(reader));
        Assert.Empty(Detect(reader, AnomalySensitivity.Conservative));
        var sensitive = Assert.Single(Detect(reader, AnomalySensitivity.Sensitive));
        Assert.Equal((30, 36, 34), (sensitive.StartSequence, sensitive.EndSequence, sensitive.TriggerSequence));
    }

    [Fact]
    public void InvalidSamplesAndGapsDoNotJoinEpisodesOrReusePriorHistory()
    {
        var values = Enumerable.Range(0, 90).Select(i => (double?)(100 + i % 3)).ToArray();
        for (var i = 30; i < 50; i++) values[i] = 123;
        values[40] = double.NaN;
        var findings = Detect(Reader(values));
        var first = Assert.Single(findings);
        Assert.Equal((30, 39), (first.StartSequence, first.EndSequence));
        var times = Enumerable.Range(0, 90).Select(i => (long)(i < 40 ? i : i + 30)).ToArray();
        values[40] = 123;
        var gapFindings = Detect(Reader(values, times));
        var beforeGap = Assert.Single(gapFindings);
        Assert.Equal((30, 39), (beforeGap.StartSequence, beforeGap.EndSequence));
        times[40] = 0;
        var backwards = Assert.Single(Detect(Reader(values, times)));
        Assert.Equal((30, 39), (backwards.StartSequence, backwards.EndSequence));
        foreach (var invalid in new double?[] { null, double.PositiveInfinity, double.NegativeInfinity })
        {
            values[40] = invalid;
            var beforeInvalid = Assert.Single(Detect(Reader(values)));
            Assert.Equal((30, 39), (beforeInvalid.StartSequence, beforeInvalid.EndSequence));
        }
    }

    [Fact]
    public void DuplicateTimestampsRemainSeparateSamples()
    {
        var values = Enumerable.Range(0, 60).Select(i => (double?)(100 + i % 3)).ToArray();
        for (var i = 30; i < 45; i++) values[i] = 123;
        var times = Enumerable.Range(0, 60).Select(i => (long)(i is >= 30 and < 45 ? 30 : i)).ToArray();
        var result = Assert.Single(Detect(Reader(values, times)));
        Assert.Equal((30, 44, 39), (result.StartSequence, result.EndSequence, result.TriggerSequence));
        Assert.Equal(0m, result.ElapsedNanoseconds);
    }

    [Fact]
    public void QuantizedPlateausNeedRecentVariation()
    {
        var values = Enumerable.Range(0, 140).Select(i => (double?)(i < 40 ? 5 : i < 80 ? i % 2 + 5 : 8)).ToArray();
        var result = Assert.Single(Detect(Reader(values)));
        Assert.Equal((80, 139), (result.StartSequence, result.EndSequence));
        Assert.True(result.PriorChangeCount >= 6);
    }

    [Fact]
    public void NearConstantValuesRespectToleranceAndExtremeValuesRemainValid()
    {
        var values = Enumerable.Range(0, 70).Select(i => (double?)(i < 30 ? 100 + i % 3 : 150 + (i % 2) * 0.001)).ToArray();
        var result = Assert.Single(Detect(Reader(values)));
        Assert.Equal((30, 69), (result.StartSequence, result.EndSequence));
        Assert.True(result.Tolerance > 0.001);
        var extreme = Enumerable.Range(0, 60).Select(i => (double?)(i < 30 ? 1e300 + (i % 3) * 1e290 : double.MaxValue)).ToArray();
        var extremeResult = Assert.Single(Detect(Reader(extreme)));
        Assert.True(double.IsFinite(extremeResult.Tolerance));
        Assert.Equal(double.MaxValue, extremeResult.RepresentativeValue);
        var noisy = Enumerable.Range(0, 150).Select(i => (double?)(100 + i % 3)).ToArray();
        Assert.Empty(Detect(Reader(noisy)));
    }

    [Fact]
    public void ResultsAreDeterministicAndTelemetryIsUnchanged()
    {
        var values = Enumerable.Range(0, 60).Select(i => (double?)(i < 30 ? i % 3 : 25)).ToArray();
        var reader = Reader(values);
        var before = reader.Read(30);
        Assert.Equal(Detect(reader), Detect(reader));
        Assert.Same(before, reader.Read(30));
        Assert.Equal(25, before.GetValue(Channel.Id));
    }

    [Fact]
    public void CancellationIsHonoredBeforeAndDuringDetection()
    {
        var reader = Reader(Enumerable.Range(0, 60).Select(i => (double?)(i % 3)).ToArray());
        using var source = new CancellationTokenSource();
        source.Cancel();
        Assert.Throws<OperationCanceledException>(() => FlatlineDetector.DetectChannel(reader, Channel, new(), _ => { }, cancellationToken: source.Token));
        var stats = ChannelStatisticsProfiler.Profile(reader, Channel);
        var cadence = RecordingCadenceProfiler.Profile(reader);
        using var during = new CancellationTokenSource();
        Assert.Throws<OperationCanceledException>(() => FlatlineDetector.DetectChannel(new CancellingReader(reader, during), Channel,
            new(), _ => { }, cadence, stats, during.Token));
    }

    [Fact]
    public void ValidatesChannelStatisticsAndCadence()
    {
        var reader = Reader([1, 2, 3]);
        var other = new ChannelDefinition(Guid.NewGuid(), "Other", null);
        var stats = ChannelStatisticsProfiler.Profile(reader, other);
        Assert.Throws<ArgumentException>(() => FlatlineDetector.DetectChannel(reader, Channel, new(), _ => { }, statistics: stats));
        var nonnumeric = new ChannelDefinition(Guid.NewGuid(), "Flag", null, ChannelValueType.Boolean);
        Assert.Throws<ArgumentException>(() => FlatlineDetector.DetectChannel(reader, nonnumeric, new(), _ => { }));
        var invalidCadence = new RecordingCadenceStatistics(null, -1, null, null, 0, 0, false);
        Assert.Throws<ArgumentOutOfRangeException>(() => FlatlineDetector.DetectChannel(reader, Channel, new(), _ => { }, invalidCadence));
    }

    private static List<FlatlineEvidence> Detect(ITelemetryReader reader, AnomalySensitivity sensitivity = AnomalySensitivity.Balanced)
    {
        var result = new List<FlatlineEvidence>();
        FlatlineDetector.DetectChannel(reader, Channel, new AnomalyScanOptions(sensitivity), result.Add);
        return result;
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
