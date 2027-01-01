using MetricBreak.Domain.Recordings;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Ingestion.Csv;

public sealed class FieldCsvCompatibilityTests
{
    [Theory]
    [InlineData(',')]
    [InlineData(';')]
    [InlineData('\t')]
    public void PreviewAndImportAgreeOnDelimiterMetadataUnitsAndTimeline(char delimiter)
    {
        string Row(params string[] cells) => string.Join(delimiter, cells);
        var csv = string.Join("\r\n", new[]
        {
            "# Export generated at the data van, with; separators",
            Row("Well_Name", "\"Falcon" + delimiter + " 61H\""),
            Row("Well_API", "42-999-00061"),
            "",
            Row("Timestamp", "\"Treating" + delimiter + " Pressure\"", "Slurry Rate", "Proppant"),
            Row("UTC", "psi", "bpm", "ppg"),
            Row("2026-11-08T10:00:00Z", "8500", "60", "1"),
            "",
            Row("2026-11-08T10:00:01Z", "8600", "61", "2", ""),
            Row("2026-11-08T10:00:02Z", "8700", "62"),
            "", "",
            Row("Timestamp", "Type", "Name", "Description"),
            Row("2026-11-08T10:00:01Z", "Event", "Peak", "\"Pressure" + delimiter + " then \"\"recovery\"\"\""),
            Row("2026-11-08T10:00:02Z", "Stage", "Flush", "Stage described"),
        });

        var preview = CsvTimestampInspector.Inspect(new StringReader(csv));
        var parsed = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));

        Assert.Equal(3, parsed.Samples.Count);
        Assert.Equal(3, preview.Preview.Count);
        Assert.Equal(new[] { "UTC", "psi", "bpm", "ppg" }, preview.Units);
        Assert.Equal(new[] { "psi", "bpm", "ppg" }, parsed.Channels.Select(channel => channel.Unit));
        Assert.Equal(parsed.Metadata.ToArray(), preview.Metadata.ToArray());
        Assert.Contains(parsed.Metadata, value => value.Field == "wellName" && value.Value == "Falcon" + delimiter + " 61H");
        Assert.Equal("Treating" + delimiter + " Pressure", parsed.Channels[0].Name);
        Assert.Equal(8600d, parsed.Samples[1].GetValue(parsed.Channels[0].Id));
        Assert.Equal(62d, parsed.Samples[2].GetValue(parsed.Channels[1].Id));
        Assert.Null(parsed.Samples[2].GetTypedValue(parsed.Channels[2].Id));
        Assert.Equal("Pressure" + delimiter + " then \"recovery\"", Assert.Single(parsed.Timeline.Events).Description);
        Assert.Equal(1L, Assert.Single(parsed.Timeline.Events).SampleSequence);
        Assert.Equal(2L, Assert.Single(parsed.Timeline.Stages).SampleSequence);
        Assert.Contains(parsed.ImportIssues, issue => issue.Contains("extra empty trailing fields", StringComparison.Ordinal));
        Assert.Contains(parsed.ImportIssues, issue => issue.Contains("missing trailing fields", StringComparison.Ordinal));
        Assert.Contains(parsed.ImportIssues, issue => issue.Contains("blank row(s)", StringComparison.Ordinal));
        Assert.Contains("missing trailing fields", preview.Note, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(",")]
    [InlineData(";")]
    [InlineData("\t")]
    public void ExcelSeparatorDirectiveIsNotAHeader(string delimiter)
    {
        var csv = $"sep={delimiter}\r\nTimestamp{delimiter}Pressure\r\n2026-11-08T10:00:00Z{delimiter}8500";
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));
        Assert.Equal(8500d, Assert.Single(result.Samples).GetValue(Assert.Single(result.Channels).Id));
    }

    [Fact]
    public void DistinctTrimmedNamesReserveExistingSuffixesAndLiteralInchMarks()
    {
        const string csv =
            " Timestamp , Pump Rate ,Pump Rate,pump rate,Pump Rate (2),5 1/2\" Casing\n" +
            "2026-11-08T10:00:00Z,1,2,3,4,5\n";
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));
        var preview = CsvTimestampInspector.Inspect(new StringReader(csv));
        Assert.Equal(new[] { "Pump Rate", "Pump Rate (3)", "pump rate (4)", "Pump Rate (2)", "5 1/2\" Casing" },
            result.Channels.Select(channel => channel.Name));
        Assert.Equal(result.Channels.Select(channel => channel.Name), preview.Detection.Columns.Skip(1).Select(column => column.Name));
        Assert.Equal(new double?[] { 1, 2, 3, 4, 5 }, result.Channels.Select(channel => result.Samples[0].GetValue(channel.Id)));
        Assert.Contains(result.ImportIssues, issue => issue.Contains("duplicate column name", StringComparison.Ordinal));
        Assert.Contains(result.ImportIssues, issue => issue.Contains("literal double quote", StringComparison.Ordinal));

        var mapped = new IndexedCsvTelemetryParser().Parse(new StringReader(csv), null,
            channelMappings: [new("Pump Rate (3)", null, "Backup pump rate", null)]);
        Assert.Equal("Backup pump rate", mapped.Channels[1].Name);
        Assert.Equal(2d, mapped.Samples[0].GetValue(mapped.Channels[1].Id));
    }

    [Fact]
    public void BlankBeforeMalformedRowDoesNotTruncateLaterTelemetry()
    {
        const string csv = "Timestamp;Pressure;Rate\n2026-11-08T10:00:00Z;100;10\n\n" +
            "not-a-sample\n2026-11-08T10:00:02Z;105;11\n";
        var parsed = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));
        Assert.Equal(2, parsed.Samples.Count);
        Assert.Equal(105d, parsed.Samples[1].GetValue(parsed.Channels[0].Id));
        Assert.Contains(parsed.ImportIssues, issue => issue.Contains("did not match the header", StringComparison.Ordinal));
    }

    [Fact]
    public void BareOilfieldUnitsAreRecognizedWithoutGuessingConversions()
    {
        const string csv = "Timestamp;Concentration;Dry;Discharge;Depth;Power;Speed;Level;Temperature\n" +
            ";ppa;lb/min;gpm;ft;hhp;rpm;%;degF\n" +
            "2026-11-08T10:00:00Z;1;10;30;100;400;900;50;80\n";
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));
        Assert.Equal(new[] { "ppa", "lb/min", "gpm", "ft", "hhp", "rpm", "%", "degF" },
            result.Channels.Select(channel => channel.Unit));
        Assert.Single(result.Samples);
        Assert.Empty(result.ImportIssues);
    }

    [Fact]
    public void QualityTokensAndMinus999AreMissingOnNumericChannelsButStatesSurvive()
    {
        const string csv = "Timestamp,Pressure,State,Optional\n" +
            "2026-11-08T10:00:00Z,8500,ON,\n" +
            "2026-11-08T10:00:01Z,BAD,OFFLINE,\n" +
            "2026-11-08T10:00:02Z,-999.0,error,\n" +
            "2026-11-08T10:00:03Z,comm fail,-999,\n" +
            "2026-11-08T10:00:04Z,8600,ON,\n";
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));
        Assert.Equal(ChannelValueType.Numeric, result.Channels[0].ValueType);
        Assert.Equal(ChannelValueType.Categorical, result.Channels[1].ValueType);
        Assert.Equal(ChannelValueType.Numeric, result.Channels[2].ValueType);
        for (var i = 1; i <= 3; i++)
            Assert.Null(result.Samples[i].GetTypedValue(result.Channels[0].Id));
        Assert.Equal("OFFLINE", Assert.IsType<ChannelValue.Categorical>(result.Samples[1].GetTypedValue(result.Channels[1].Id)).Value);
        Assert.Equal("error", Assert.IsType<ChannelValue.Categorical>(result.Samples[2].GetTypedValue(result.Channels[1].Id)).Value);
        Assert.Equal("-999", Assert.IsType<ChannelValue.Categorical>(result.Samples[3].GetTypedValue(result.Channels[1].Id)).Value);
        Assert.All(result.Samples, sample => Assert.Null(sample.GetTypedValue(result.Channels[2].Id)));
        Assert.Contains(result.ImportIssues, issue => issue.Contains("Optional", StringComparison.Ordinal));
    }

    [Fact]
    public void AllBadPhysicalMeasurementsStayNumericAndAllOfflineStatesStayCategorical()
    {
        const string csv = "Timestamp,Pressure,State\nUTC,psi,\n" +
            "2026-11-08T10:00:00Z,BAD,OFFLINE\n2026-11-08T10:00:01Z,timeout,OFFLINE\n";
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));
        Assert.Equal(ChannelValueType.Numeric, result.Channels[0].ValueType);
        Assert.Equal(ChannelValueType.Categorical, result.Channels[1].ValueType);
        Assert.All(result.Samples, sample => Assert.Null(sample.GetTypedValue(result.Channels[0].Id)));
        Assert.All(result.Samples, sample => Assert.Equal("OFFLINE",
            Assert.IsType<ChannelValue.Categorical>(sample.GetTypedValue(result.Channels[1].Id)).Value));
    }

    [Fact]
    public void CustomSentinelsCanPreserveARealMinus999Measurement()
    {
        const string csv = "Timestamp,Value\n2026-11-08T10:00:00Z,-999\n";
        var result = new IndexedCsvTelemetryParser(new CsvMissingValues(numericSentinels: [-9999d]))
            .Parse(new StringReader(csv));
        Assert.Equal(-999d, Assert.Single(result.Samples).GetValue(Assert.Single(result.Channels).Id));
    }

    [Fact]
    public void BoundedPrefixDoesNotLoseDataOrFooterAcrossTheBoundary()
    {
        const int count = 8000;
        var writer = new System.Text.StringBuilder("Timestamp;Pressure;Mode\r\n");
        for (var i = 0; i < count; i++)
        {
            var time = new DateTimeOffset(2026, 11, 8, 10, 0, 0, TimeSpan.Zero).AddSeconds(i);
            writer.Append(time.ToString("yyyy-MM-ddTHH:mm:ss'Z'", System.Globalization.CultureInfo.InvariantCulture))
                .Append(";8500;\"Pump state; normal,\r\ncontinued\"\r\n");
        }
        writer.Append("\r\nTimestamp;Type;Name;Description\r\n2026-11-08T10:00:01Z;Event;Start;Verified\r\n");
        Assert.True(writer.Length > 256 * 1024);
        var parsed = new IndexedCsvTelemetryParser().Parse(new StringReader(writer.ToString()));
        Assert.Equal(count, parsed.Samples.Count);
        Assert.Equal("Pump state; normal,\r\ncontinued",
            Assert.IsType<ChannelValue.Categorical>(parsed.Samples[^1].GetTypedValue(parsed.Channels[1].Id)).Value);
        Assert.Equal("Start", Assert.Single(parsed.Timeline.Events).Name);
        Assert.Empty(parsed.ImportIssues);
    }
}
