using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class DropoutDetectorTests
{
    private static readonly Guid RecordingId = Guid.Parse("e130bdee-a918-4d54-bff4-c632c05e6d70");
    private static readonly ChannelDefinition Channel = new(Guid.Parse("9d8d7667-d7e0-40f3-aa08-0596593b2dbc"), "Pressure", "psi");

    [Fact]
    public void InvalidRunsAreGroupedAndRecoveryIsObserved()
    {
        var reader = Reader([null, 1, null, double.NaN, double.PositiveInfinity, double.NegativeInfinity, 2, null],
            [0, 1, 2, 2, 3, 4, 5, 6]);
        var findings = new List<ChannelDropoutEvidence>();
        DropoutDetector.DetectChannel(reader, Channel, findings.Add);
        Assert.Collection(findings,
            first =>
            {
                Assert.Equal((0, 0, 1), (first.StartSequence, first.EndSequence, first.InvalidSampleCount));
                Assert.Equal(0m, first.ObservedDurationNanoseconds);
                Assert.Equal(1, first.RecoverySequence);
                Assert.Equal(new TelemetryTimestamp(1), first.RecoveryTimestamp);
            },
            second =>
            {
                Assert.Equal((2, 5, 4), (second.StartSequence, second.EndSequence, second.InvalidSampleCount));
                Assert.Equal(2m, second.ObservedDurationNanoseconds);
                Assert.Equal(6, second.RecoverySequence);
            },
            last =>
            {
                Assert.Equal((7, 7, 1), (last.StartSequence, last.EndSequence, last.InvalidSampleCount));
                Assert.Null(last.RecoverySequence);
                Assert.Null(last.RecoveryTimestamp);
            });
        Assert.Equal(8, reader.SampleCount);
        Assert.True(double.IsNaN(reader.Read(3).GetValue(Channel.Id)!.Value));
    }

    [Fact]
    public void EntirelyMissingAndAbsentChannelsProduceOneEpisode()
    {
        var reader = Reader([null, null, null]);
        var findings = new List<ChannelDropoutEvidence>();
        DropoutDetector.DetectChannel(reader, Channel, findings.Add);
        var result = Assert.Single(findings);
        Assert.Equal(3, result.InvalidSampleCount);
        Assert.Null(result.RecoverySequence);
        var absent = new ChannelDefinition(Guid.NewGuid(), "Absent", null);
        findings.Clear();
        DropoutDetector.DetectChannel(reader, absent, findings.Add);
        Assert.Equal(absent.Id, Assert.Single(findings).ChannelId);
        findings.Clear();
        DropoutDetector.DetectChannel(Reader([]), Channel, findings.Add);
        Assert.Empty(findings);
    }

    [Fact]
    public void BackwardsTimeDoesNotInventAnElapsedDuration()
    {
        var reader = Reader([null, null, null], [10, 4, 12]);
        var findings = new List<ChannelDropoutEvidence>();
        DropoutDetector.DetectChannel(reader, Channel, findings.Add);
        Assert.Null(Assert.Single(findings).ObservedDurationNanoseconds);
    }

    [Fact]
    public void DetectsDistinctRecordingGapsWithoutCreatingSamples()
    {
        long[] times = [0, 1, 2, 3, 4, 5, 6, 7, 8, 24, 25, 26, 27, 28, 29, 30, 31, 32, 55];
        var reader = Reader(Enumerable.Repeat<double?>(1, times.Length).ToArray(), times);
        var findings = Gaps(reader);
        Assert.Collection(findings,
            first =>
            {
                Assert.Equal((8, 9), (first.PreviousSequence, first.NextSequence));
                Assert.Equal(1m, first.ExpectedIntervalNanoseconds);
                Assert.Equal(16m, first.ObservedIntervalNanoseconds);
                Assert.Equal(15, first.EstimatedMissingSampleCount);
                Assert.Equal(16d / 18d, first.CadenceRegularity, 12);
            },
            second =>
            {
                Assert.Equal((17, 18), (second.PreviousSequence, second.NextSequence));
                Assert.Equal(22, second.EstimatedMissingSampleCount);
            });
        Assert.Equal(times.Length, reader.SampleCount);
    }

    [Fact]
    public void DuplicateAndBackwardsIntervalsAreNeverGaps()
    {
        long[] times = [0, 1, 2, 3, 4, 5, 6, 7, 8, 8, 7, 8, 9, 10];
        Assert.Empty(Gaps(Reader(Enumerable.Repeat<double?>(1, times.Length).ToArray(), times)));
        long[] shuffled = [0, 1, 2, 3, 4, 5, 6, 7, 8, 100, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
        Assert.Empty(Gaps(Reader(Enumerable.Repeat<double?>(1, shuffled.Length).ToArray(), shuffled)));
    }

    [Fact]
    public void SuppressesGapsWhenCadenceIsInsufficientOrIrregular()
    {
        Assert.Empty(Gaps(Reader([1, 1, 1], [0, 1, 100])));
        long[] times = [0, 1, 5, 6, 10, 11, 15, 16, 20, 21, 100];
        Assert.Empty(Gaps(Reader(Enumerable.Repeat<double?>(1, times.Length).ToArray(), times)));
    }

    [Fact]
    public void PresetGapMultiplierControlsThreshold()
    {
        long[] times = [0, 10, 20, 30, 40, 50, 60, 70, 80, 110];
        var reader = Reader(Enumerable.Repeat<double?>(1, times.Length).ToArray(), times);
        Assert.Empty(Gaps(reader, AnomalySensitivity.Balanced));
        Assert.Single(Gaps(reader, AnomalySensitivity.Sensitive));
        Assert.Empty(Gaps(reader, AnomalySensitivity.Conservative));
    }

    [Fact]
    public void FullTimestampRangeDoesNotOverflow()
    {
        long[] times = [long.MinValue, long.MinValue + 1, long.MinValue + 2, long.MinValue + 3,
            long.MinValue + 4, long.MinValue + 5, long.MinValue + 6, long.MinValue + 7,
            long.MinValue + 8, long.MaxValue];
        var reader = Reader(Enumerable.Repeat<double?>(1, times.Length).ToArray(), times);
        var gap = Assert.Single(Gaps(reader));
        Assert.Equal((decimal)long.MaxValue - (long.MinValue + 8m), gap.ObservedIntervalNanoseconds);
        Assert.Null(gap.EstimatedMissingSampleCount);
    }

    [Fact]
    public void InfrastructureTelemetryDropoutAndGapAreIndustryIndependent()
    {
        var serverLoad = new ChannelDefinition(Guid.Parse("9d8d7667-d7e0-40f3-aa08-0596593b2dbc"), "server_cpu", "%");
        var times = Enumerable.Range(0, 40).Select(i => (long)(i < 25 ? i : i + 8) * 1_000_000_000).ToArray();
        var values = Enumerable.Range(0, 40).Select(i => i is >= 12 and <= 14 ? (double?)null : 30 + i % 4).ToArray();
        var reader = Reader(values, times);
        var missing = new List<ChannelDropoutEvidence>();
        DropoutDetector.DetectChannel(reader, serverLoad, missing.Add);
        var dropout = Assert.Single(missing);
        Assert.Equal((12, 14, 3), (dropout.StartSequence, dropout.EndSequence, dropout.InvalidSampleCount));
        var gap = Assert.Single(Gaps(reader));
        Assert.Equal((24, 25), (gap.PreviousSequence, gap.NextSequence));
        Assert.Equal(8, gap.EstimatedMissingSampleCount);
    }

    [Fact]
    public void CancellationIsNotReportedAsSuccess()
    {
        using var source = new CancellationTokenSource();
        var reader = new CancellingReader(Reader([null, null, null]), source);
        Assert.Throws<OperationCanceledException>(() => DropoutDetector.DetectChannel(reader, Channel, _ => { }, source.Token));
        using var another = new CancellationTokenSource();
        var regular = Reader(Enumerable.Repeat<double?>(1, 12).ToArray());
        var cadence = RecordingCadenceProfiler.Profile(regular);
        var cancelling = new CancellingReader(regular, another);
        Assert.Throws<OperationCanceledException>(() => DropoutDetector.DetectRecordingGaps(cancelling, cadence,
            new AnomalyScanOptions(), _ => { }, another.Token));
    }

    [Fact]
    public void RejectsNonNumericChannel()
    {
        var channel = new ChannelDefinition(Guid.NewGuid(), "Flag", null, ChannelValueType.Boolean);
        Assert.Throws<ArgumentException>(() => DropoutDetector.DetectChannel(Reader([]), channel, _ => { }));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public void RejectsImpossibleCadence(int median)
    {
        var cadence = new RecordingCadenceStatistics(null, median, null, null, 0, 0, false);
        Assert.Throws<ArgumentOutOfRangeException>(() => DropoutDetector.DetectRecordingGaps(
            Reader([]), cadence, new AnomalyScanOptions(), _ => { }));
    }

    private static List<RecordingGapEvidence> Gaps(ITelemetryReader reader, AnomalySensitivity sensitivity = AnomalySensitivity.Balanced)
    {
        var results = new List<RecordingGapEvidence>();
        var cadence = RecordingCadenceProfiler.Profile(reader);
        DropoutDetector.DetectRecordingGaps(reader, cadence, new AnomalyScanOptions(sensitivity), results.Add);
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
