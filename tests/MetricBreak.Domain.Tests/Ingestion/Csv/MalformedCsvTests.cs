using System.Text;
using MetricBreak.Domain.Recordings;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Ingestion.Csv;

public sealed class MalformedCsvTests
{
    [Fact]
    public void ShortRowInsideTheFile_KeepsLaterValuesAligned()
    {
        const string csv = """
            Timestamp,Pressure,Rate
            2026-11-15T10:00:00Z,10,1
            2026-11-15T10:00:01Z,11,2,9
            2026-11-15T10:00:02Z,12,3
            """;

        var parsed = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));

        Assert.Equal(2, parsed.Samples.Count);
        Assert.Equal(12d, parsed.Samples[1].GetValue(parsed.Channels[0].Id));
        Assert.Equal(3d, parsed.Samples[1].GetValue(parsed.Channels[1].Id));
        Assert.Contains(
            parsed.ImportIssues,
            issue => issue.Contains("record 3", StringComparison.Ordinal)
                && issue.Contains("4 columns", StringComparison.Ordinal));
    }

    [Fact]
    public void BadTimestampInsideTheSample_IsSkipped()
    {
        const string csv = """
            Timestamp,Pressure
            2026-11-15T10:00:00Z,10
            not-a-time,11
            2026-11-15T10:00:02Z,12
            """;

        var parsed = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));

        Assert.Equal([10d, 12d], parsed.Samples.Select(sample =>
            sample.GetValue(parsed.Channels[0].Id)));
        Assert.Contains(
            parsed.ImportIssues,
            issue => issue.Contains("record 3", StringComparison.Ordinal)
                && issue.Contains("skipped", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public void FileWithNoUsableRows_NamesTheFirstRecord()
    {
        const string csv = """
            Timestamp,Pressure
            1
            2
            """;

        var error = Assert.Throws<FormatException>(() =>
            new IndexedCsvTelemetryParser().Parse(new StringReader(csv)));

        Assert.Contains("record 2", error.Message, StringComparison.Ordinal);
        Assert.Contains("columns", error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void ExplicitMapping_RejectsAFileWhoseTimestampsAllFail()
    {
        const string csv = """
            time,Pressure
            nope,1
            also,2
            """;

        var error = Assert.Throws<FormatException>(() =>
            new IndexedCsvTelemetryParser().Parse(
                new StringReader(csv),
                new TimestampMapping(0, TimestampFormat.RelativeElapsedSeconds)));

        Assert.Contains("record 2", error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("2026-11-15T10:00:00Z,1\"2\n", "Unexpected quote")]
    [InlineData("2026-11-15T10:00:00Z,\"12\"x\n", "Unexpected character after closing CSV quote")]
    public void BrokenQuote_NamesTheCell(string row, string expected)
    {
        var csv = "Timestamp,Pressure\n" + row;
        var error = Assert.Throws<FormatException>(() =>
            new IndexedCsvTelemetryParser().Parse(new StringReader(csv)));

        Assert.Contains(expected, error.Message, StringComparison.Ordinal);
        Assert.Contains("record 2", error.Message, StringComparison.Ordinal);
        Assert.Contains("column 2", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void NumbersAndText_StayCategorical()
    {
        const string csv = """
            Timestamp,Mode
            2026-11-15T10:00:00Z,12
            2026-11-15T10:00:01Z,ON
            """;

        var parsed = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));

        Assert.Equal(ChannelValueType.Categorical, parsed.Channels[0].ValueType);
        Assert.Equal("ON", Assert.IsType<ChannelValue.Categorical>(
            parsed.Samples[1].GetTypedValue(parsed.Channels[0].Id)).Value);
        Assert.DoesNotContain(
            parsed.ImportIssues,
            issue => issue.Contains("missing-data", StringComparison.Ordinal));
    }

    [Fact]
    public void SkippedDataRow_LeavesTheFollowingAnnotationSection()
    {
        const string csv = """
            Timestamp,Pressure
            2026-11-15T10:00:00Z,10
            2026-11-15T10:00:01Z
            2026-11-15T10:00:02Z,12

            timestamp,type,name,description
            2026-11-15T10:00:02Z,event,Peak,After the short row
            """;

        var parsed = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));

        Assert.Equal(2, parsed.Samples.Count);
        var peak = Assert.Single(parsed.Timeline.Events);
        Assert.Equal("Peak", peak.Name);
        Assert.Equal("After the short row", peak.Description);
    }

    [Fact]
    public void Preview_ReportsTheSkippedTimestampAndKeepsGoodRows()
    {
        const string csv = """
            Timestamp,Pressure
            2026-11-15T10:00:00Z,10
            not-a-time,11
            2026-11-15T10:00:02Z,12
            """;

        var inspection = CsvTimestampInspector.Inspect(new StringReader(csv));

        Assert.Equal(2, inspection.Preview.Count);
        Assert.Contains("record 3", inspection.Note, StringComparison.Ordinal);
        Assert.Contains("skipped", inspection.Note, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void CleanFile_HasNoImportIssues()
    {
        const string csv = """
            Timestamp,Pressure
            2026-11-15T10:00:00Z,10
            """;

        var parsed = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));

        Assert.Empty(parsed.ImportIssues);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void ByteOrderMark_ImportsTheRecording(bool bigEndian)
    {
        const string csv = "Timestamp,Pressure\n2026-11-15T10:00:00Z,12\n";
        var path = Path.Combine(Path.GetTempPath(), $"{Guid.NewGuid():N}.csv");
        try
        {
            Encoding encoding = bigEndian
                ? new UnicodeEncoding(bigEndian: true, byteOrderMark: true)
                : new UTF8Encoding(encoderShouldEmitUTF8Identifier: true);
            var payload = encoding.GetBytes(csv);
            var preamble = encoding.GetPreamble();
            var bytes = new byte[preamble.Length + payload.Length];
            preamble.CopyTo(bytes, 0);
            payload.CopyTo(bytes, preamble.Length);
            File.WriteAllBytes(path, bytes);

            var imported = new CsvRecordingImporter().Import(path);

            Assert.Equal(1, imported.Reader.SampleCount);
            Assert.Empty(imported.ImportIssues);
        }
        finally
        {
            File.Delete(path);
        }
    }
}
