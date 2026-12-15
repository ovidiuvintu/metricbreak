using System.Globalization;
using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Breakpoints;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class AnomalyFoundationTests
{
    private static readonly Guid RecordingId = Guid.Parse("2fb8ab8a-f5e2-41ae-95e3-a452bc49ee60");
    private static readonly ChannelDefinition Channel = new(Guid.Parse("39b3cd7a-b66c-4c44-8d15-e195d97a6167"), "Pressure", null);

    [Fact]
    public void ProfilesKnownSequenceWithPopulationDeviationAndMad()
    {
        var result = Profile(1, 2, 2, 4, 6);
        Assert.Equal(5, result.TotalSampleCount);
        Assert.Equal(5, result.ValidSampleCount);
        Assert.Equal(0, result.MissingSampleCount);
        Assert.Equal(1, result.Minimum);
        Assert.Equal(6, result.Maximum);
        Assert.Equal(3, result.Mean);
        Assert.Equal(Math.Sqrt(3.2), result.PopulationStandardDeviation!.Value, 12);
        Assert.Equal(2, result.Median);
        Assert.Equal(1, result.MedianAbsoluteDeviation);
        Assert.Equal(3, result.ConsecutiveValueChangeCount);
        Assert.False(result.IsConstant);
        Assert.False(result.QuantilesAreApproximate);
    }

    [Fact]
    public void EvenMedianAndMadHandleNegativeAndZeroValues()
    {
        var result = Profile(-4, -2, 0, 6);
        Assert.Equal(-1, result.Median);
        Assert.Equal(2, result.MedianAbsoluteDeviation);
        Assert.Equal(0, result.Mean);
        Assert.Equal(Math.Sqrt(14), result.PopulationStandardDeviation!.Value, 12);
        Assert.Equal(1, result.ZeroValueCount);
        Assert.Equal(3, result.ConsecutiveValueChangeCount);
    }

    [Fact]
    public void MeanAndVarianceRemainStableWithLargeOffsetAndExtremeValues()
    {
        var offset = Profile(1_000_000_000_001d, 1_000_000_000_002d, 1_000_000_000_003d);
        Assert.Equal(1_000_000_000_002d, offset.Mean);
        Assert.Equal(Math.Sqrt(2d / 3), offset.PopulationStandardDeviation!.Value, 12);
        var extreme = Profile(-double.MaxValue, double.MaxValue);
        Assert.Equal(0, extreme.Mean);
        Assert.Equal(0, extreme.Median);
        Assert.Equal(double.MaxValue, extreme.PopulationStandardDeviation);
        Assert.Equal(double.MaxValue, extreme.MedianAbsoluteDeviation);
        Assert.Equal(double.Epsilon, Profile(double.Epsilon, double.Epsilon).Median);
    }

    [Fact]
    public void ConstantAndZeroMadAreDistinguished()
    {
        var constant = Profile(0, 0, 0);
        Assert.True(constant.IsConstant);
        Assert.Equal(3, constant.ZeroValueCount);
        Assert.Equal(0, constant.PopulationStandardDeviation);
        Assert.Equal(0, constant.MedianAbsoluteDeviation);
        var zeroMad = Profile(1, 1, 1, 2, 3);
        Assert.False(zeroMad.IsConstant);
        Assert.Equal(0, zeroMad.MedianAbsoluteDeviation);
    }

    [Fact]
    public void MissingAndNonFiniteValuesDoNotEnterStatisticsOrBridgeChanges()
    {
        var result = Profile(1, null, 2, double.NaN, double.PositiveInfinity, double.NegativeInfinity, 2, 3);
        Assert.Equal(8, result.TotalSampleCount);
        Assert.Equal(4, result.ValidSampleCount);
        Assert.Equal(4, result.MissingSampleCount);
        Assert.Equal(2, result.Mean);
        Assert.Equal(2, result.Median);
        Assert.Equal(1, result.ConsecutiveValueChangeCount);
        Assert.False(result.IsConstant);
    }

    [Fact]
    public void EmptyAndEntirelyMissingChannelsHaveUnavailableStatistics()
    {
        foreach (var result in new[] { Profile(), Profile(null, double.NaN, double.PositiveInfinity) })
        {
            Assert.Equal(0, result.ValidSampleCount);
            Assert.Equal(result.TotalSampleCount, result.MissingSampleCount);
            Assert.Null(result.Minimum);
            Assert.Null(result.Maximum);
            Assert.Null(result.Mean);
            Assert.Null(result.PopulationStandardDeviation);
            Assert.Null(result.Median);
            Assert.Null(result.MedianAbsoluteDeviation);
            Assert.False(result.IsConstant);
        }
        var nonNumeric = new ChannelDefinition(Guid.NewGuid(), "Status", null, ChannelValueType.Boolean);
        Assert.Throws<ArgumentException>(() => ChannelStatisticsProfiler.Profile(Reader([]), nonNumeric));
    }

    [Fact]
    public void ProfilesRecurringQuantizedIncrementsButNotAnIsolatedTransition()
    {
        var recurring = Profile(10, 10.01, 10, 10.01, 10, 10.01, 10);
        Assert.Equal(0.01, recurring.RecurringIncrementScale!.Value, 12);
        Assert.Equal(6, recurring.RecurringIncrementSupportCount);
        Assert.Equal(6, recurring.NonZeroIncrementSampleCount);

        var isolated = Profile(10, 10, 10, 10.01, 10, 10, 10);
        Assert.Null(isolated.RecurringIncrementScale);
        Assert.Equal(2, isolated.NonZeroIncrementSampleCount);
    }

    [Fact]
    public void QuantileSamplingIsBoundedAndDeterministic()
    {
        var reader = Reader(Enumerable.Range(0, 9000).Select(i => (double?)i).ToArray());
        var first = ChannelStatisticsProfiler.Profile(reader, Channel);
        var second = ChannelStatisticsProfiler.Profile(reader, Channel);
        Assert.True(first.QuantilesAreApproximate);
        Assert.Equal(first, second);
        Assert.InRange(first.Median!.Value, 4300, 4700);
    }

    [Fact]
    public void CadencePreservesDuplicatesAndSeparatesBackwardsSteps()
    {
        var reader = Reader([1, 2, 3, 4, 5, 6], [0, 10, 10, 5, 20, 0]);
        var result = RecordingCadenceProfiler.Profile(reader);
        Assert.Equal(20, result.DurationNanoseconds);
        Assert.Equal(12.5m, result.MedianPositiveIntervalNanoseconds);
        Assert.Equal(10, result.MinimumPositiveIntervalNanoseconds);
        Assert.Equal(15, result.MaximumPositiveIntervalNanoseconds);
        Assert.Equal(2, result.DuplicateTimestampCount);
        Assert.Equal(2, result.OutOfOrderTimestampCount);
        Assert.False(result.MedianIsApproximate);
        Assert.Equal(6, reader.SampleCount);
    }

    [Fact]
    public void CadenceHandlesNoPositiveIntervalsAndEntireTimestampRange()
    {
        var empty = RecordingCadenceProfiler.Profile(Reader([]));
        Assert.Null(empty.DurationNanoseconds);
        Assert.Null(empty.MedianPositiveIntervalNanoseconds);
        var backwards = RecordingCadenceProfiler.Profile(Reader([1, 1, 1], [4, 4, 3]));
        Assert.Equal(1, backwards.DurationNanoseconds);
        Assert.Null(backwards.MinimumPositiveIntervalNanoseconds);
        Assert.Null(backwards.MaximumPositiveIntervalNanoseconds);
        Assert.Equal(1, backwards.DuplicateTimestampCount);
        Assert.Equal(1, backwards.OutOfOrderTimestampCount);
        var extreme = RecordingCadenceProfiler.Profile(Reader([1, 1], [long.MinValue, long.MaxValue]));
        Assert.Equal(18446744073709551615m, extreme.DurationNanoseconds);
        Assert.Equal(18446744073709551615m, extreme.MedianPositiveIntervalNanoseconds);
    }

    [Theory]
    [InlineData(AnomalySensitivity.Conservative, 5.0, 30, 6.0, 5.0)]
    [InlineData(AnomalySensitivity.Balanced, 3.5, 10, 4.0, 3.0)]
    [InlineData(AnomalySensitivity.Sensitive, 2.8, 5, 3.0, 2.0)]
    public void PresetsAreValidated(AnomalySensitivity sensitivity, double z, int flatline, double step, double gap)
    {
        var options = new AnomalyScanOptions(sensitivity);
        Assert.Equal(z, options.RobustZScoreThreshold);
        Assert.Equal(flatline, options.MinimumFlatlineSamples);
        Assert.Equal(step, options.StepChangeDeviationThreshold);
        Assert.Equal(gap, options.SamplingGapMultiplier);
        Assert.Equal(AnomalySensitivity.Balanced, new AnomalyScanOptions().Sensitivity);
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions((AnomalySensitivity)99));
    }

    [Fact]
    public void IdentityIsStableCultureIndependentAndIncludesAllIdentityFields()
    {
        string Create(Guid recording, string version, AnomalySensitivity sensitivity, AnomalyScope scope,
            Guid? channel, AnomalyType type, long start, long end, long trigger) =>
            AnomalySuggestionIdentity.Create(recording, version, sensitivity, scope, channel, type, start, end, trigger);
        string Baseline() => Create(RecordingId, "1.0", AnomalySensitivity.Balanced, AnomalyScope.Channel,
            Channel.Id, AnomalyType.Spike, 1, 3, 2);
        var original = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("en-US");
            var id = Baseline();
            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("tr-TR");
            Assert.Equal(id, Baseline());
            Assert.Equal("97BAD7E1A49A9EBE91B0DC6C087304F688366DB61FAC3D8A26D0627B690F5694", id);
            Assert.NotEqual(id, Create(Guid.NewGuid(), "1.0", AnomalySensitivity.Balanced, AnomalyScope.Channel, Channel.Id, AnomalyType.Spike, 1, 3, 2));
            Assert.NotEqual(id, Create(RecordingId, "2.0", AnomalySensitivity.Balanced, AnomalyScope.Channel, Channel.Id, AnomalyType.Spike, 1, 3, 2));
            Assert.NotEqual(id, Create(RecordingId, "1.0", AnomalySensitivity.Sensitive, AnomalyScope.Channel, Channel.Id, AnomalyType.Spike, 1, 3, 2));
            Assert.NotEqual(id, Create(RecordingId, "1.0", AnomalySensitivity.Balanced, AnomalyScope.Recording, null, AnomalyType.Spike, 1, 3, 2));
            Assert.NotEqual(id, Create(RecordingId, "1.0", AnomalySensitivity.Balanced, AnomalyScope.Channel, Guid.NewGuid(), AnomalyType.Spike, 1, 3, 2));
            Assert.NotEqual(id, Create(RecordingId, "1.0", AnomalySensitivity.Balanced, AnomalyScope.Channel, Channel.Id, AnomalyType.Dropout, 1, 3, 2));
            Assert.NotEqual(id, Create(RecordingId, "1.0", AnomalySensitivity.Balanced, AnomalyScope.Channel, Channel.Id, AnomalyType.Spike, 0, 3, 2));
            Assert.NotEqual(id, Create(RecordingId, "1.0", AnomalySensitivity.Balanced, AnomalyScope.Channel, Channel.Id, AnomalyType.Spike, 1, 4, 2));
            Assert.NotEqual(id, Create(RecordingId, "1.0", AnomalySensitivity.Balanced, AnomalyScope.Channel, Channel.Id, AnomalyType.Spike, 1, 3, 3));
            Assert.Throws<ArgumentException>(() => Create(RecordingId, "1", AnomalySensitivity.Balanced, AnomalyScope.Channel, null, AnomalyType.Spike, 1, 3, 2));
            Assert.Throws<ArgumentOutOfRangeException>(() => Create(RecordingId, "1", AnomalySensitivity.Balanced, AnomalyScope.Recording, null, AnomalyType.Spike, 1, 3, 4));
            Assert.Throws<System.Text.EncoderFallbackException>(() => Create(RecordingId, "\ud800", AnomalySensitivity.Balanced, AnomalyScope.Channel, Channel.Id, AnomalyType.Spike, 1, 3, 2));
        }
        finally { CultureInfo.CurrentCulture = original; }
    }

    [Fact]
    public void SuggestionsAndResultsValidateAndSnapshotTheirInputs()
    {
        var timestamp = new TelemetryTimestamp(5);
        AnomalySuggestion Make(double severity, double confidence = 0.5) => new(
            RecordingId, "1", AnomalySensitivity.Balanced, AnomalyScope.Channel, Channel.Id, Channel.Name,
            AnomalyType.Flatline, 0, 1, 1, timestamp, timestamp, timestamp, severity, confidence, "Flatline",
            new BreakpointCondition(Channel.Id, ComparisonOperator.Equal, 1));
        var suggestion = Make(0.4);
        Assert.Throws<ArgumentOutOfRangeException>(() => Make(double.NaN));
        Assert.Throws<ArgumentOutOfRangeException>(() => Make(0.1, 1.1));
        var list = new List<AnomalySuggestion> { suggestion };
        var result = new AnomalyScanResult(RecordingId, "1", AnomalySensitivity.Balanced, 2, 1, list, 2, true, 0.9);
        list.Clear();
        Assert.Same(suggestion, Assert.Single(result.Suggestions));
        Assert.Equal(0.9, result.MaximumSeverity);
        Assert.Equal(2, result.TotalSuggestionCount);
        Assert.Throws<ArgumentException>(() => new AnomalyScanResult(RecordingId, "1", AnomalySensitivity.Balanced, 2, 1, [suggestion], 2, true));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanResult(RecordingId, "1", AnomalySensitivity.Balanced, 2, 1, [suggestion], 2, true, 0.1));
        Assert.Throws<ArgumentException>(() => new AnomalyScanResult(RecordingId, "other", AnomalySensitivity.Balanced, 2, 1, [suggestion], 1, false));
    }

    [Fact]
    public void ProfilersHonorCancellationAndLeaveTelemetryUnchanged()
    {
        var reader = Reader([1, null, 3], [3, 3, 1]);
        var before = Enumerable.Range(0, 3).Select(i => reader.Read(i)).ToArray();
        using var source = new CancellationTokenSource();
        source.Cancel();
        Assert.Throws<OperationCanceledException>(() => ChannelStatisticsProfiler.Profile(reader, Channel, source.Token));
        Assert.Throws<OperationCanceledException>(() => RecordingCadenceProfiler.Profile(reader, source.Token));
        ChannelStatisticsProfiler.Profile(reader, Channel);
        RecordingCadenceProfiler.Profile(reader);
        Assert.Equal(before, Enumerable.Range(0, 3).Select(i => reader.Read(i)).ToArray());
        Assert.Equal(new double?[] { 1, null, 3 }, before.Select(s => s.GetValue(Channel.Id)));
        Assert.Equal(new long[] { 3, 3, 1 }, before.Select(s => s.Timestamp.UnixNanoseconds));
    }

    [Fact]
    public void ProfilersHonorCancellationDuringReading()
    {
        using var channelCancellation = new CancellationTokenSource();
        var missing = new CancellingReader(Reader([null]), channelCancellation);
        Assert.Throws<OperationCanceledException>(() => ChannelStatisticsProfiler.Profile(missing, Channel, channelCancellation.Token));
        using var cadenceCancellation = new CancellationTokenSource();
        var cadence = new CancellingReader(Reader([1]), cadenceCancellation);
        Assert.Throws<OperationCanceledException>(() => RecordingCadenceProfiler.Profile(cadence, cadenceCancellation.Token));
    }

    private sealed class CancellingReader(ITelemetryReader inner, CancellationTokenSource cancellation) : ITelemetryReader
    {
        public Guid RecordingId => inner.RecordingId;
        public long SampleCount => inner.SampleCount;
        public TelemetrySample Read(long sequenceNumber)
        {
            var sample = inner.Read(sequenceNumber);
            cancellation.Cancel();
            return sample;
        }
    }

    private static ChannelStatistics Profile(params double?[] values) => ChannelStatisticsProfiler.Profile(Reader(values), Channel);

    private static InMemoryTelemetryReader Reader(double?[] values, long[]? timestamps = null) => new(
        RecordingId,
        values.Select((value, index) => new TelemetrySample(index, new TelemetryTimestamp(timestamps?[index] ?? index),
            new Dictionary<Guid, double?> { [Channel.Id] = value })));
}
