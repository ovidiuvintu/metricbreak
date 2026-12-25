using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Breakpoints;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class AnomalyNoiseFilterTests
{
    private static readonly Guid RecordingId = Guid.Parse("0f6a2d11-4c8e-4b77-9a31-2d5c8e7f1a90");
    private static readonly ChannelDefinition Pressure = new(Guid.Parse("11111111-1111-4111-8111-111111111111"), "Pressure", "psi");
    private static readonly ChannelDefinition Rate = new(Guid.Parse("22222222-2222-4222-8222-222222222222"), "Rate", "bpm");

    [Fact]
    public void DefaultOptionsPreserveExistingScanResults()
    {
        var reader = PressureReader(SpikeAndIdleFlatline());
        var scanner = new AnomalyScanner();
        var baseline = scanner.Scan(reader, [Pressure]);
        var defaults = scanner.Scan(reader, [Pressure], new AnomalyScanOptions());
        Assert.Equal(baseline.Suggestions.Select(static item => item.Id), defaults.Suggestions.Select(static item => item.Id));
        Assert.Equal(0, defaults.SuppressedSuggestionCount);
        Assert.Equal(baseline.TotalSuggestionCount, defaults.TotalSuggestionCount);
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(minimumSpikeDelta: -1));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(minimumStepDelta: double.NaN));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(minimumFlatlineDurationNanoseconds: -1));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyScanOptions(idleFlatlineMagnitude: -0.1));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyActiveStateGate([], 0));
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnomalyGateClause(Pressure.Id, ComparisonOperator.RisingEdge, 1).Validate());
    }

    [Fact]
    public void OptionalFloorsHideSmallSpikesShortAndIdleFlatlinesWithoutChangingDropoutVisibility()
    {
        var values = SpikeAndIdleFlatline();
        values[40] = null;
        values[41] = null;
        var reader = PressureReader(values);
        var scanner = new AnomalyScanner();
        var unfiltered = scanner.Scan(reader, [Pressure], new AnomalyScanOptions(maximumSuggestions: 100));
        Assert.Contains(unfiltered.Suggestions, static item => item.AnomalyType == AnomalyType.Spike);
        Assert.Contains(unfiltered.Suggestions, static item => item.AnomalyType == AnomalyType.Flatline);
        Assert.Contains(unfiltered.Suggestions, static item => item.AnomalyType == AnomalyType.Dropout);

        var spikeFloor = scanner.Scan(reader, [Pressure], new AnomalyScanOptions(maximumSuggestions: 100, minimumSpikeDelta: 10_000));
        Assert.DoesNotContain(spikeFloor.Suggestions, static item => item.AnomalyType == AnomalyType.Spike);
        Assert.True(spikeFloor.SuppressedSuggestionCount > 0);
        Assert.Equal(unfiltered.DetectedSuggestionCount, spikeFloor.DetectedSuggestionCount);

        var idle = scanner.Scan(reader, [Pressure], new AnomalyScanOptions(maximumSuggestions: 100, suppressIdleFlatlines: true));
        Assert.DoesNotContain(idle.Suggestions, static item => item.AnomalyType == AnomalyType.Flatline);
        Assert.Contains(idle.Suggestions, static item => item.AnomalyType == AnomalyType.Dropout);

        var duration = scanner.Scan(reader, [Pressure], new AnomalyScanOptions(maximumSuggestions: 100,
            minimumFlatlineDurationNanoseconds: 1_000_000_000_000L));
        Assert.DoesNotContain(duration.Suggestions, static item => item.AnomalyType == AnomalyType.Flatline);
    }

    [Fact]
    public void ActiveStateGateHidesProcessFindingsOutsideTheGateAndLeavesDropouts()
    {
        var samples = Enumerable.Range(0, 80).Select(sequence =>
        {
            double? pressure = 100 + sequence % 3;
            if (sequence == 20) pressure = 400;
            if (sequence is >= 50 and <= 51) pressure = null;
            var rate = sequence < 30 ? 0d : 8d;
            return new TelemetrySample(sequence, new TelemetryTimestamp(sequence * 1_000_000_000L),
                new Dictionary<Guid, double?> { [Pressure.Id] = pressure, [Rate.Id] = rate });
        }).ToArray();
        var reader = new InMemoryTelemetryReader(RecordingId, samples);
        var scanner = new AnomalyScanner();
        var ungated = scanner.Scan(reader, [Pressure, Rate], new AnomalyScanOptions(maximumSuggestions: 100, channelId: Pressure.Id));
        Assert.Contains(ungated.Suggestions, static item => item.AnomalyType == AnomalyType.Spike);

        var gated = scanner.Scan(reader, [Pressure, Rate], new AnomalyScanOptions(maximumSuggestions: 100, channelId: Pressure.Id,
            activeStateGate: new AnomalyActiveStateGate([new AnomalyGateClause(Rate.Id, ComparisonOperator.GreaterThan, 1)])));
        Assert.DoesNotContain(gated.Suggestions, static item => item.AnomalyType == AnomalyType.Spike);
        Assert.Contains(gated.Suggestions, static item => item.AnomalyType == AnomalyType.Dropout);
        Assert.True(gated.SuppressedSuggestionCount > 0);

        var remaining = gated.Suggestions.Where(static item => item.AnomalyType != AnomalyType.Dropout).Select(static item => item.Id);
        var ungatedIds = ungated.Suggestions.Where(static item => item.AnomalyType != AnomalyType.Dropout).Select(static item => item.Id);
        Assert.All(remaining, id => Assert.Contains(id, ungatedIds));

        Assert.Throws<ArgumentException>(() => scanner.Scan(reader, [Pressure], new AnomalyScanOptions(
            activeStateGate: new AnomalyActiveStateGate([new AnomalyGateClause(Rate.Id, ComparisonOperator.GreaterThan, 1)]))));
    }

    private static double?[] SpikeAndIdleFlatline()
    {
        var values = Enumerable.Range(0, 90).Select(index => (double?)(100 + index % 3)).ToArray();
        values[24] = 180;
        for (var index = 55; index < 80; index++)
            values[index] = 0;
        return values;
    }

    private static InMemoryTelemetryReader PressureReader(double?[] values) => new(RecordingId,
        values.Select((value, index) => new TelemetrySample(index, new TelemetryTimestamp(index * 1_000_000_000L),
            new Dictionary<Guid, double?> { [Pressure.Id] = value })));
}
