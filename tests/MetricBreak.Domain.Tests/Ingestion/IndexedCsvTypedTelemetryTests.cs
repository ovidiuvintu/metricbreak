using MetricBreak.Domain.Recordings;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Ingestion;

public sealed class IndexedCsvTypedTelemetryTests
{
    [Fact]
    public void MixedColumns_AreInferredAndValuesPreserved()
    {
        const string csv = "Timestamp,Pressure,ValveState,PumpRunning\n" +
            "2026-11-15T10:00:00Z,4200,OFF,true\n" +
            "2026-11-15T10:00:01Z,4500,ON,false\n";

        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));

        Assert.Equal(ChannelValueType.Numeric, result.Channels[0].ValueType);
        Assert.Equal(ChannelValueType.Categorical, result.Channels[1].ValueType);
        Assert.Equal(ChannelValueType.Boolean, result.Channels[2].ValueType);
        Assert.Equal(4200d, result.Samples[0].GetValue(result.Channels[0].Id));
        Assert.Equal("OFF", Assert.IsType<ChannelValue.Categorical>(
            result.Samples[0].GetTypedValue(result.Channels[1].Id)).Value);
        Assert.True(Assert.IsType<ChannelValue.Boolean>(
            result.Samples[0].GetTypedValue(result.Channels[2].Id)).Value);
        Assert.False(Assert.IsType<ChannelValue.Boolean>(
            result.Samples[1].GetTypedValue(result.Channels[2].Id)).Value);
        Assert.False(result.Samples[0].Values.ContainsKey(result.Channels[1].Id));
    }

    [Fact]
    public void TypeInference_UsesAllRows_NotFirstRow()
    {
        const string csv = "Timestamp,State\n" +
            "2026-11-15T10:00:00Z,1\n" +
            "2026-11-15T10:00:01Z,ON\n";
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));
        Assert.Equal(ChannelValueType.Categorical, result.Channels[0].ValueType);
        Assert.Equal("1", Assert.IsType<ChannelValue.Categorical>(
            result.Samples[0].GetTypedValue(result.Channels[0].Id)).Value);
    }

    [Fact]
    public void MissingMeasurements_AreDistinctFromFalseAndZero()
    {
        const string csv = "Timestamp,Pressure,Enabled,Mode\n" +
            "2026-11-15T10:00:00Z,0,false,OFF\n" +
            "2026-11-15T10:00:01Z,,,\n";
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));
        foreach (var channel in result.Channels)
        {
            Assert.True(result.Samples[1].HasChannel(channel.Id));
            Assert.Null(result.Samples[1].GetTypedValue(channel.Id));
        }
        Assert.Equal(0d, result.Samples[0].GetValue(result.Channels[0].Id));
    }

    [Fact]
    public void QuotedCategoricalFields_PreserveCommasAndQuotes()
    {
        const string csv = "Timestamp,Mode\n" +
            "2026-11-15T10:00:00Z,\"AUTO, \"\"SAFE\"\"\"\n";
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));
        Assert.Equal("AUTO, \"SAFE\"", Assert.IsType<ChannelValue.Categorical>(
            result.Samples[0].GetTypedValue(result.Channels[0].Id)).Value);
    }

    [Theory]
    [InlineData("NaN")]
    [InlineData("Infinity")]
    [InlineData("-Infinity")]
    public void NonFiniteTokens_AreMissingMeasurements(string token)
    {
        var csv = $"Timestamp,Pressure\n2026-11-15T10:00:00Z,12\n2026-11-15T10:00:01Z,{token}\n";
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));

        Assert.Equal(ChannelValueType.Numeric, result.Channels[0].ValueType);
        Assert.Equal(12d, result.Samples[0].GetValue(result.Channels[0].Id));
        Assert.Null(result.Samples[1].GetTypedValue(result.Channels[0].Id));
        Assert.Contains(
            result.ImportIssues,
            issue => issue.Contains(token, StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public void EntirelyEmptyChannel_IsRetainedWithWarning()
    {
        const string csv = "Timestamp,Pressure\n2026-11-15T10:00:00Z,\n";
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));
        var channel = Assert.Single(result.Channels);
        Assert.Equal(ChannelValueType.Numeric, channel.ValueType);
        Assert.Null(Assert.Single(result.Samples).GetTypedValue(channel.Id));
        Assert.Contains(result.ImportIssues, issue => issue.Contains("empty numeric channel", StringComparison.Ordinal));
    }

    [Fact]
    public void NumericSentinels_AreMissingAndKeepTheChannelNumeric()
    {
        const string csv = """
            Timestamp,Pressure,Mode
            2026-11-15T10:00:00Z,12,OFF
            2026-11-15T10:00:01Z,-999.25,-9999
            2026-11-15T10:00:02Z,-9999,ON
            2026-11-15T10:00:03Z,,null
            2026-11-15T10:00:04Z,n/a,ON
            2026-11-15T10:00:05Z,nan,ON
            2026-11-15T10:00:06Z,15,ON
            """;

        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));

        Assert.Equal(ChannelValueType.Numeric, result.Channels[0].ValueType);
        Assert.Equal(ChannelValueType.Categorical, result.Channels[1].ValueType);
        Assert.Equal(12d, result.Samples[0].GetValue(result.Channels[0].Id));
        Assert.Null(result.Samples[1].GetTypedValue(result.Channels[0].Id));
        Assert.Null(result.Samples[2].GetTypedValue(result.Channels[0].Id));
        Assert.Null(result.Samples[3].GetTypedValue(result.Channels[0].Id));
        Assert.Null(result.Samples[4].GetTypedValue(result.Channels[0].Id));
        Assert.Null(result.Samples[5].GetTypedValue(result.Channels[0].Id));
        Assert.Equal(15d, result.Samples[6].GetValue(result.Channels[0].Id));
        Assert.Equal("-9999", Assert.IsType<ChannelValue.Categorical>(
            result.Samples[1].GetTypedValue(result.Channels[1].Id)).Value);
        Assert.Contains(
            result.ImportIssues,
            issue => issue.Contains("-999.25", StringComparison.Ordinal));
    }

    [Fact]
    public void CustomNumericSentinels_ReplaceTheDefaultSentinels()
    {
        const string csv = """
            Timestamp,Pressure
            2026-11-15T10:00:00Z,12
            2026-11-15T10:00:01Z,-1
            2026-11-15T10:00:02Z,-9999
            """;

        var parser = new IndexedCsvTelemetryParser(
            new CsvMissingValues(numericSentinels: [-1d]));
        var result = parser.Parse(new StringReader(csv));

        Assert.Equal(ChannelValueType.Numeric, result.Channels[0].ValueType);
        Assert.Null(result.Samples[1].GetTypedValue(result.Channels[0].Id));
        Assert.Equal(-9999d, result.Samples[2].GetValue(result.Channels[0].Id));
    }

    [Fact]
    public void MissingDataTokens_KeepANumericChannelNumeric()
    {
        const string csv = """
            Timestamp,Pressure,Enabled
            2026-11-15T10:00:00Z,12,true
            2026-11-15T10:00:01Z,N/A,N/A
            2026-11-15T10:00:02Z,15,false
            """;

        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));

        Assert.Equal(ChannelValueType.Numeric, result.Channels[0].ValueType);
        Assert.Equal(ChannelValueType.Boolean, result.Channels[1].ValueType);
        Assert.Null(result.Samples[1].GetTypedValue(result.Channels[0].Id));
        Assert.Null(result.Samples[1].GetTypedValue(result.Channels[1].Id));
        Assert.False(Assert.IsType<ChannelValue.Boolean>(
            result.Samples[2].GetTypedValue(result.Channels[1].Id)).Value);
        Assert.Contains(result.ImportIssues, issue => issue.Contains("Pressure", StringComparison.Ordinal));
    }

    [Fact]
    public void ShortRecord_PreservesTimestampAndPadsTrailingCell()
    {
        const string csv = """
            Timestamp,Pressure,Rate
            2026-11-15T10:00:00Z,12,1
            2026-11-15T10:00:01Z,13
            2026-11-15T10:00:02Z,14,2
            """;

        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));

        Assert.Equal(3, result.Samples.Count);
        Assert.Equal(13d, result.Samples[1].GetValue(result.Channels[0].Id));
        Assert.Null(result.Samples[1].GetTypedValue(result.Channels[1].Id));
        Assert.Equal(14d, result.Samples[2].GetValue(result.Channels[0].Id));
        Assert.Contains(
            result.ImportIssues,
            issue => issue.Contains("missing trailing fields", StringComparison.Ordinal));
    }

    [Fact]
    public void UnterminatedQuote_NamesTheRecord()
    {
        const string csv = "Timestamp,Pressure\n2026-11-15T10:00:00Z,\"12\n";
        var error = Assert.Throws<FormatException>(() =>
            new IndexedCsvTelemetryParser().Parse(new StringReader(csv)));

        Assert.Contains("record 2", error.Message, StringComparison.Ordinal);
        Assert.Contains("column 2", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void CancelledImport_Stops()
    {
        const string csv = "Timestamp,Pressure\n2026-11-15T10:00:00Z,12\n";
        using var cancelled = new CancellationTokenSource();
        cancelled.Cancel();

        Assert.Throws<OperationCanceledException>(() =>
            new IndexedCsvTelemetryParser().Parse(
                new StringReader(csv),
                mapping: null,
                cancelled.Token));
    }
}
