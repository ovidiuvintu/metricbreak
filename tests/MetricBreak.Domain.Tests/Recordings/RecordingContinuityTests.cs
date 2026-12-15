using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Domain.Tests.Recordings;

public sealed class RecordingContinuityTests
{
    [Theory]
    [InlineData(2, false)]
    [InlineData(3, false)]
    [InlineData(4, true)]
    [InlineData(301, true)]
    public void UsesExistingBalancedDetectorWithoutChangingSamples(long interval, bool expected)
    {
        var times = Enumerable.Range(0, 30).Select(i => (long)i + (i >= 15 ? interval - 1 : 0)).ToArray();
        var reader = Reader(times);
        var profile = RecordingContinuity.Analyze(reader);
        var findings = new List<RecordingGapEvidence>();
        DropoutDetector.DetectRecordingGaps(reader, profile.Cadence,
            new AnomalyScanOptions(AnomalySensitivity.Balanced), findings.Add);
        Assert.Equal(expected ? 1 : 0, findings.Count);
        Assert.Equal(findings.Count, profile.Discontinuities.Count);
        if (expected)
        {
            var gap = Assert.Single(profile.Discontinuities);
            Assert.Equal("RecordingGap", gap.Classification);
            Assert.Equal((14L, 15L), (gap.PreviousSequence, gap.NextSequence));
            Assert.Equal(new TelemetryTimestamp(14), gap.PreviousTimestamp);
            Assert.Equal(new TelemetryTimestamp(14 + interval), gap.NextTimestamp);
            Assert.Equal(interval, gap.ObservedIntervalNanoseconds);
            Assert.Equal(1m, gap.ExpectedIntervalNanoseconds);
            Assert.Equal(interval - 1, gap.EstimatedExcessIntervalNanoseconds);
        }
        Assert.Equal(times.Length, reader.SampleCount);
        Assert.Equal(times, Enumerable.Range(0, times.Length).Select(i => reader.Read(i).Timestamp.UnixNanoseconds));
    }

    [Fact]
    public void RangeLookupIncludesBothTouchingEdgesButNotEmptyOrDistantRanges()
    {
        var profile = RecordingContinuity.Analyze(Reader(Enumerable.Range(0, 30).Select(i => (long)i + (i >= 15 ? 60 : 0)).ToArray()));
        Assert.Single(profile.InRange(0, 15));
        Assert.Single(profile.InRange(15, 16));
        Assert.Single(profile.InRange(14, 16));
        Assert.Empty(profile.InRange(0, 14));
        Assert.Empty(profile.InRange(16, 30));
        Assert.Empty(profile.InRange(15, 15));
    }

    [Fact]
    public void InsufficientIrregularAndDuplicateOnlyTimestampsDoNotInventGaps()
    {
        Assert.Empty(RecordingContinuity.Analyze(Reader([0, 1, 100])).Discontinuities);
        Assert.Empty(RecordingContinuity.Analyze(Reader(Enumerable.Range(0, 30).Select(i => (long)i * i).ToArray())).Discontinuities);
        Assert.Empty(RecordingContinuity.Analyze(Reader([7, 7, 7])).Discontinuities);
        Assert.Empty(RecordingContinuity.Analyze(Reader([])).Discontinuities);
    }

    [Theory]
    [InlineData(7, 0)]
    [InlineData(8, 2)]
    [InlineData(9, 1)]
    public void UsesTheExistingEightyPercentRegularityBoundary(int regular, int gapCount)
    {
        var intervals = Enumerable.Repeat(1L, regular).Concat(Enumerable.Repeat(4L, 10 - regular));
        var times = new List<long> { 0 };
        foreach (var interval in intervals) times.Add(times[^1] + interval);
        Assert.Equal(gapCount, RecordingContinuity.Analyze(Reader(times.ToArray())).Discontinuities.Count);
    }

    [Fact]
    public void UsesEightPositiveIntervalsAndRetainsFractionalMedianPrecision()
    {
        Assert.Empty(RecordingContinuity.Analyze(Reader([0, 1, 2, 3, 4, 5, 6, 10])).Discontinuities);
        Assert.Single(RecordingContinuity.Analyze(Reader([0, 1, 2, 3, 4, 5, 6, 7, 11])).Discontinuities);
        var times = new List<long> { 0 };
        foreach (var interval in Enumerable.Repeat(10L, 6).Concat(Enumerable.Repeat(11L, 5)).Append(61L))
            times.Add(times[^1] + interval);
        var gap = Assert.Single(RecordingContinuity.Analyze(Reader(times.ToArray())).Discontinuities);
        Assert.Equal(10.5m, gap.ExpectedIntervalNanoseconds);
        Assert.Equal(50.5m, gap.EstimatedExcessIntervalNanoseconds);
    }

    [Fact]
    public void BackwardTimestampIsSeparateAndDoesNotInventMissingTime()
    {
        var profile = RecordingContinuity.Analyze(Reader([0, 1, 2, 3, 4, 5, 6, 7, 8, 8, 7, 8, 9]));
        var boundary = Assert.Single(profile.Discontinuities);
        Assert.Equal("BackwardTimestamp", boundary.Classification);
        Assert.Equal((9L, 10L), (boundary.PreviousSequence, boundary.NextSequence));
        Assert.Equal(-1m, boundary.ObservedIntervalNanoseconds);
        Assert.Null(boundary.ExpectedIntervalNanoseconds);
        Assert.Null(boundary.EstimatedExcessIntervalNanoseconds);
    }

    [Fact]
    public void PreservesLargeIntervalPrecisionAndCancellation()
    {
        var times = Enumerable.Range(0, 20).Select(i => i < 10 ? long.MinValue + i : long.MaxValue - 19 + i).ToArray();
        var reader = Reader(times);
        var gap = Assert.Single(RecordingContinuity.Analyze(reader).Discontinuities);
        Assert.Equal((decimal)times[10] - times[9], gap.ObservedIntervalNanoseconds);
        Assert.Throws<OperationCanceledException>(() => RecordingContinuity.Analyze(reader, new CancellationToken(true)));
    }

    private static InMemoryTelemetryReader Reader(long[] timestamps) => new(Guid.NewGuid(), timestamps.Select((time, index) =>
        new TelemetrySample(index, new TelemetryTimestamp(time), new Dictionary<Guid, double?>())));
}
