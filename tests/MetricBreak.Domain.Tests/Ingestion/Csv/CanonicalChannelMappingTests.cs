using MetricBreak.Domain.Recordings;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Ingestion.Csv;

public sealed class CanonicalChannelMappingTests
{
    private const string Csv = "Timestamp,TR_PRESS,TEMP,Mode,Rate\n,[psi],[degF],,\n" +
        "2026-11-08T10:00:00Z,100,32,run,10\n" +
        "2026-11-08T10:00:01Z,,212,stop,20\n";

    private static IndexedCsvTelemetryResult Parse(params CsvChannelMapping[] mappings) =>
        new IndexedCsvTelemetryParser().Parse(new StringReader(Csv),
            new TimestampMapping(0, TimestampFormat.Iso8601), channelMappings: mappings);

    [Fact]
    public void ConvertsValuesAndPreservesMissingMeasurementsAndSampleIdentity()
    {
        var original = Parse();
        CsvChannelMapping[] mappings = [
            new("TR_PRESS", "psi", "Treating pressure", "kPa"),
            new("TEMP", "degF", "Temperature", "degC"),
            new("Mode", null, "Operating state", null),
            new("Rate", null, "Slurry rate", "L/min", "bbl/min"),
        ];
        var mapped = Parse(mappings);
        Assert.Equal(2, mapped.Samples.Count);
        Assert.Equal(original.Samples.Select(s => (s.SequenceNumber, s.Timestamp)),
            mapped.Samples.Select(s => (s.SequenceNumber, s.Timestamp)));
        Assert.Equal(mappings, mapped.ChannelMappings);
        var pressure = mapped.Channels[0];
        Assert.Equal("Treating pressure", pressure.Name);
        Assert.Equal("kPa", pressure.Unit);
        Assert.Equal(689.4757293168, mapped.Samples[0].Values[pressure.Id]!.Value, 8);
        Assert.Null(mapped.Samples[1].GetValue(pressure.Id));
        Assert.True(mapped.Samples[1].TypedValues.TryGetValue(pressure.Id, out var missingPressure));
        Assert.Null(missingPressure);
        Assert.Equal(0d, mapped.Samples[0].Values[mapped.Channels[1].Id]!.Value, 8);
        Assert.Equal(100d, mapped.Samples[1].Values[mapped.Channels[1].Id]!.Value, 8);
        Assert.Equal(ChannelValueType.Categorical, mapped.Channels[2].ValueType);
        Assert.Equal(1589.87294928, mapped.Samples[0].Values[mapped.Channels[3].Id]!.Value, 8);
        Assert.Equal("TR_PRESS", original.Channels[0].Name);
        Assert.Equal(100d, original.Samples[0].Values[original.Channels[0].Id]);
    }

    [Fact]
    public void FirstDataRowCannotPartiallyDeclareSourceUnits()
    {
        const string csv = "State,Timestamp,Value\n[run],2026-11-08T10:00:00Z,10\n[stop],2026-11-08T10:00:01Z,20\n";
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv),
            new TimestampMapping(1, TimestampFormat.Iso8601),
            channelMappings: [new("State", null, "Operating state", null)]);
        Assert.Null(result.Channels[0].Unit);
        Assert.Equal(2, result.Samples.Count);
    }

    [Theory]
    [InlineData("TR_PRESS", "psi", "temp", "psi", null)] // conflict with untouched TEMP
    [InlineData("TR_PRESS", "bar", "Pressure", "kPa", null)] // changed source unit
    [InlineData("TR_PRESS", "psi", "Pressure", "L/min", null)] // incompatible dimensions
    [InlineData("TR_PRESS", "psi", "Pressure", "kPa", "bar")] // cannot override declared unit
    [InlineData("Rate", null, "Flow", "bbl/min", null)] // unknown actual unit
    [InlineData("Rate", null, "Flow", "L/min", "bpm")] // ambiguous unit
    [InlineData("Mode", null, "State", "psi", "psi")] // not numeric
    [InlineData("Timestamp", null, "Clock", null, null)] // timestamp column
    [InlineData("Missing", null, "Pressure", null, null)] // nonexistent source
    public void RejectsInvalidMappings(string source, string? sourceUnit, string name, string? unit, string? assumed)
    {
        Assert.Throws<ArgumentException>(() => Parse(new CsvChannelMapping(source, sourceUnit, name, unit, assumed)));
    }
}
