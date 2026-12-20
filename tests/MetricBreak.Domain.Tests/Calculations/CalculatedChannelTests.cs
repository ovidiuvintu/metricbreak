using MetricBreak.Domain.Calculations;
using MetricBreak.Domain.Recordings;
using MetricBreak.Ingestion;

namespace MetricBreak.Domain.Tests.Calculations;

public sealed class CalculatedChannelTests
{
    private static readonly ChannelDefinition Pressure = new(Guid.NewGuid(), "Pressure", "psi");
    private static readonly ChannelDefinition Rate = new(Guid.NewGuid(), "Rate", "bbl/min");
    private static readonly ChannelDefinition State = new(Guid.NewGuid(), "State", null, ChannelValueType.Boolean);
    private static readonly ChannelDefinition[] Channels = [Pressure, Rate, State];

    [Fact]
    public void HydraulicHorsepower_PreservesSequenceTypedValuesAndSource()
    {
        var source = Source([(0, 4080, 60), (1, 4080, 0), (1, null, 10), (2, 4080, 30)]);
        CalculatedChannel[] definitions = [new("HHP", "hp", "Multiply", "Pressure", "Rate", 1d / 40.8)];
        var a = CalculatedChannelEngine.Apply(source, Channels, definitions);
        var b = CalculatedChannelEngine.Apply(source, Channels, definitions);
        var id = a.Channels[3].Id;
        Assert.Equal(id, b.Channels[3].Id);
        Assert.Equal(6000d, a.Reader.Read(0).GetValue(id)!.Value, 8);
        Assert.Equal(0d, a.Reader.Read(1).GetValue(id));
        Assert.Null(a.Reader.Read(2).GetValue(id));
        Assert.Equal(3000d, a.Reader.Read(3).GetValue(id)!.Value, 8);
        foreach (var i in new[] {3, 0, 2, 1})
        {
            Assert.Equal(source.Read(i).Timestamp, a.Reader.Read(i).Timestamp);
            Assert.Equal((long)i, a.Reader.Read(i).SequenceNumber);
            Assert.Equal(source.Read(i).GetTypedValue(State.Id), a.Reader.Read(i).GetTypedValue(State.Id));
            Assert.False(source.Read(i).HasChannel(id));
        }
    }

    [Fact]
    public void StageIntegral_UsesRealIntervalsAndNeverBridgesGap()
    {
        var source = Source([(0, 1, 60), (1, 1, 60), (1, 1, 60), (3, 1, 120),
            (10, 1, 120), (11, 1, 120), (12, 1, 60), (13, 1, 60), (14, 1, null), (15, 1, 60)]);
        var result = CalculatedChannelEngine.Apply(source, Channels,
            [new("Stage volume", "bbl", "Integrate", "Rate", Scale: 1d / 60, MaximumIntervalSeconds: 3, ResetAtStage: true)],
            [1L, 6L]);
        var id = result.Channels[^1].Id;
        double?[] expected = [null, 0, 0, 3, null, null, 0, 1, null, null];
        for (var i = expected.Length - 1; i >= 0; i--)
            Assert.Equal(expected[i], result.Reader.Read(i).GetValue(id));
    }

    [Fact]
    public void Derivative_UsesActualTimeAndDoesNotBridgeInvalidIntervals()
    {
        var source = Source([(0, 100, 1), (1, 110, 1), (1, 200, 1), (2, 230, 1),
            (10, 300, 1), (11, 290, 1), (12, null, 1), (13, 240, 1), (14, 260, 1),
            (13, 300, 1), (14, 315, 1)]);
        var result = CalculatedChannelEngine.Apply(source, Channels,
            [new("Pressure derivative", "psi/s", "RateOfChange", "Pressure", MaximumIntervalSeconds: 2)]);
        var id = result.Channels[^1].Id;
        double?[] expected = [null, 10, null, 30, null, -10, null, null, 20, null, 15];
        for (var index = 0; index < expected.Length; index++)
        {
            Assert.Equal(expected[index], result.Reader.Read(index).GetValue(id));
            Assert.False(source.Read(index).HasChannel(id));
        }
        Assert.Throws<ArgumentException>(() => CalculatedChannelEngine.Apply(source, Channels,
            [new("Invalid", null, "RateOfChange", "Pressure")]));
        Assert.Throws<ArgumentException>(() => CalculatedChannelEngine.Apply(source, Channels,
            [new("Invalid", null, "RateOfChange", "Pressure", "Rate", MaximumIntervalSeconds: 2)]));
        Assert.Throws<ArgumentException>(() => CalculatedChannelEngine.Apply(source, Channels,
            [new("Invalid", null, "RateOfChange", "Pressure", MaximumIntervalSeconds: 2, ResetAtStage: true)], [0L]));
    }

    [Fact]
    public void Derivative_UsesIrregularPositiveIntervalsAndRejectsExplicitGap()
    {
        var source = Source([(0, 100, 1), (2, 140, 1), (5, 200, 1)]);
        var result = CalculatedChannelEngine.Apply(source, Channels,
            [new("Delta", "psi/s", "RateOfChange", "Pressure", Scale: 2, MaximumIntervalSeconds: 2)]);
        var id = result.Channels[^1].Id;
        Assert.Null(result.Reader.Read(0).GetValue(id));
        Assert.Equal(40d, result.Reader.Read(1).GetValue(id));
        Assert.Null(result.Reader.Read(2).GetValue(id));
    }

    [Fact]
    public void InvalidMath_ProducesMissingNotFalseZeroOrInfinity()
    {
        var source = Source([(0, 10, 0), (1, double.MaxValue, 2), (2, double.NaN, 5)]);
        var result = CalculatedChannelEngine.Apply(source, Channels,
            [new("Ratio", null, "Divide", "Pressure", "Rate"), new("Product", null, "Multiply", "Pressure", "Rate")]);
        Assert.Null(result.Reader.Read(0).GetValue(result.Channels[3].Id));
        Assert.Null(result.Reader.Read(1).GetValue(result.Channels[4].Id));
        Assert.Null(result.Reader.Read(2).GetValue(result.Channels[4].Id));
    }

    [Fact]
    public void InvalidDefinitions_FailBeforeCreatingDerivedRecording()
    {
        var source = Source([(0, 10, 2)]);
        Assert.Throws<ArgumentException>(() => CalculatedChannelEngine.Apply(source, Channels,
            [new("pressure", null, "Add", "Pressure", "Rate")]));
        Assert.Throws<ArgumentException>(() => CalculatedChannelEngine.Apply(source, Channels,
            [new("Invalid", null, "Add", "State", "Rate")]));
        Assert.Throws<ArgumentException>(() => CalculatedChannelEngine.Apply(source, Channels,
            [new("A", null, "Add", "Pressure", "Rate"), new("B", null, "Add", "A", "Rate")]));
        Assert.Throws<ArgumentException>(() => CalculatedChannelEngine.Apply(source, Channels,
            [new("Stage", null, "Integrate", "Rate", MaximumIntervalSeconds: 5, ResetAtStage: true)]));
    }

    [Fact]
    public void MaximumRecordingAndDefinitionCount_CompleteWithConcurrentRandomReads()
    {
        var samples = Enumerable.Range(0, RecordingLimits.MaximumSamples).Select(i => ((long)i, (double?)4080, (double?)60)).ToArray();
        var source = Source(samples);
        var definitions = Enumerable.Range(0, CalculatedChannelEngine.MaximumDefinitions)
            .Select(i => new CalculatedChannel($"HHP {i}", "hp", "Multiply", "Pressure", "Rate", 1d / 40.8)).ToArray();
        var result = CalculatedChannelEngine.Apply(source, Channels, definitions);
        var reader = Assert.IsAssignableFrom<IConcurrentTelemetryReader>(result.Reader);
        Assert.Same(reader.Read(100), reader.Read(100));
        Parallel.For(0, 2000, i =>
            Assert.Equal(6000d, reader.Read((i * 7919L) % reader.SampleCount).GetValue(result.Channels[^1].Id)!.Value, 8));
    }

    private static IndexedTelemetryReader Source((long Time, double? Pressure, double? Rate)[] rows)
    {
        return new IndexedTelemetryReader(Guid.NewGuid(), rows.Select((r, i) =>
            TelemetrySample.FromTypedValues(i, new TelemetryTimestamp(r.Time * 1_000_000_000L),
                new Dictionary<Guid, ChannelValue?>
                {
                    [Pressure.Id] = r.Pressure is double p ? new ChannelValue.Numeric(p) : null,
                    [Rate.Id] = r.Rate is double q ? new ChannelValue.Numeric(q) : null,
                    [State.Id] = new ChannelValue.Boolean(true)
                })));
    }
}
