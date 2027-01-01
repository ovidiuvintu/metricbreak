using System.Globalization;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Ingestion.Csv;

public sealed class CalendarTimestampTests
{
    [Theory]
    [InlineData(TimestampFormat.CalendarMonthFirst, "5/14/2026 2:22:05.123456789 PM", "2026-05-14T14:22:05.123456789Z")]
    [InlineData(TimestampFormat.CalendarMonthFirst, "05-14-2026 9:05:02.1", "2026-05-14T09:05:02.1Z")]
    [InlineData(TimestampFormat.CalendarDayFirst, "14/5/2026 9:05:02", "2026-05-14T09:05:02Z")]
    [InlineData(TimestampFormat.CalendarDayFirst, "14.05.2026 09:05", "2026-05-14T09:05:00Z")]
    [InlineData(TimestampFormat.CalendarNamedMonth, "14-May-2026 14:22:05.500", "2026-05-14T14:22:05.5Z")]
    [InlineData(TimestampFormat.CalendarYearFirst, "2026/05/14 09:05:02.1234567", "2026-05-14T09:05:02.1234567Z")]
    [InlineData(TimestampFormat.CalendarYearFirst, "2026-05-14 09:05", "2026-05-14T09:05:00Z")]
    [InlineData(TimestampFormat.CalendarYearFirst, "2026-05-14T09:05:02 -05:00", "2026-05-14T14:05:02Z")]
    [InlineData(TimestampFormat.CalendarMonthFirst, "5/14/2026 12:00 AM", "2026-05-14T00:00:00Z")]
    [InlineData(TimestampFormat.CalendarMonthFirst, "5/14/2026 12:00 PM", "2026-05-14T12:00:00Z")]
    [InlineData(TimestampFormat.CalendarMonthFirst, "5/14/29 9:05", "2029-05-14T09:05:00Z")]
    [InlineData(TimestampFormat.CalendarMonthFirst, "5/14/30 9:05", "1930-05-14T09:05:00Z")]
    [InlineData(TimestampFormat.CalendarDayFirst, "14/5/2026 9:05:02.5+05:30", "2026-05-14T03:35:02.5Z")]
    public void CalendarFormats_NormalizeDeterministically(TimestampFormat format, string raw, string normalized)
    {
        var originalCulture = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("fr-FR");
            var timestamp = TimestampParser.Parse(raw, format, 2);
            Assert.Equal(normalized, TimestampFormatter.Format(timestamp, format));
        }
        finally { CultureInfo.CurrentCulture = originalCulture; }
    }

    [Theory]
    [InlineData(TimestampFormat.CalendarMonthFirst, "14/5/2026 09:05")]
    [InlineData(TimestampFormat.CalendarDayFirst, "5/14/2026 09:05")]
    [InlineData(TimestampFormat.CalendarMonthFirst, "2/29/2026 09:05")]
    [InlineData(TimestampFormat.CalendarMonthFirst, "5/14/2026 13:00 PM")]
    [InlineData(TimestampFormat.CalendarYearFirst, "2026/05/14")]
    [InlineData(TimestampFormat.CalendarYearFirst, "2026/05/14 08:00:00.1234567890")]
    [InlineData(TimestampFormat.CalendarYearFirst, "2026/05/14 08:00:00+14:01")]
    [InlineData(TimestampFormat.Iso8601, "2026-05-14T08:00:00+14:01")]
    public void InvalidCalendarValues_AreRejected(TimestampFormat format, string raw)
    {
        Assert.False(TimestampParser.TryParse(raw, format, out _, out _));
    }

    [Theory]
    [InlineData(TimestampFormat.ExcelSerial1900, "25569", "1970-01-01T00:00:00Z")]
    [InlineData(TimestampFormat.ExcelSerial1900, "25569.5", "1970-01-01T12:00:00Z")]
    [InlineData(TimestampFormat.ExcelSerial1900, "25569.00000000000001", "1970-01-01T00:00:00.000000001Z")]
    [InlineData(TimestampFormat.ExcelSerial1900, "59", "1900-02-28T00:00:00Z")]
    [InlineData(TimestampFormat.ExcelSerial1900, "61", "1900-03-01T00:00:00Z")]
    [InlineData(TimestampFormat.ExcelSerial1904, "0", "1904-01-01T00:00:00Z")]
    [InlineData(TimestampFormat.ExcelSerial1904, "24107.5", "1970-01-01T12:00:00Z")]
    public void ExcelSerialDays_SupportBothDateSystemsWithoutDoubleRounding(
        TimestampFormat format, string raw, string normalized)
    {
        var timestamp = TimestampParser.Parse(raw, format, 2);
        Assert.Equal(normalized, TimestampFormatter.Format(timestamp, format));
    }

    [Theory]
    [InlineData("60")]
    [InlineData("60.5")]
    [InlineData("-1")]
    [InlineData("200000")]
    public void InvalidExcel1900Serial_IsOutOfRange(string raw)
    {
        Assert.False(TimestampParser.TryParse(raw, TimestampFormat.ExcelSerial1900, out _, out var failure));
        Assert.Equal(TimestampParseFailure.OutOfRange, failure);
    }

    [Theory]
    [InlineData("5/14/2026 9:05", TimestampFormat.CalendarMonthFirst)]
    [InlineData("14/5/2026 9:05", TimestampFormat.CalendarDayFirst)]
    [InlineData("14-May-2026 9:05", TimestampFormat.CalendarNamedMonth)]
    [InlineData("2026/05/14 9:05", TimestampFormat.CalendarYearFirst)]
    public void UnambiguousCalendarFormat_IsDetectedAndImported(string raw, TimestampFormat expected)
    {
        var csv = $"Timestamp,Pressure\n{raw},5\n{raw},6\n";
        var inspection = CsvTimestampInspector.Inspect(new StringReader(csv));
        Assert.False(inspection.Detection.Ambiguous);
        Assert.Equal(expected, inspection.Applied.Format);
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));
        Assert.Equal(TimestampOrigin.Unix, result.TimestampOrigin);
        Assert.Equal(2, result.Samples.Count);
        Assert.Equal(result.Samples[0].Timestamp, result.Samples[1].Timestamp);
        Assert.Equal("2026-05-14T09:05:00Z", TimestampFormatter.Format(result.Samples[0].Timestamp, expected));
    }

    [Fact]
    public void AmbiguousCalendarDate_MustBeSelectedWithoutGuessing()
    {
        const string csv = "Timestamp,Pressure\n05/06/2026 09:05:00,5\n05/06/2026 09:05:01,6\n";
        var preview = CsvTimestampInspector.Inspect(new StringReader(csv));
        Assert.True(preview.Detection.Ambiguous);
        Assert.True(preview.NeedsManualMapping);
        Assert.Empty(preview.Preview);
        Assert.Throws<FormatException>(() => new IndexedCsvTelemetryParser().Parse(new StringReader(csv)));
        var monthFirst = CsvTimestampInspector.Inspect(new StringReader(csv),
            new TimestampMapping(0, TimestampFormat.CalendarMonthFirst));
        var dayFirst = CsvTimestampInspector.Inspect(new StringReader(csv),
            new TimestampMapping(0, TimestampFormat.CalendarDayFirst));
        Assert.Equal("2026-05-06T09:05:00Z", monthFirst.Preview[0].Normalized);
        Assert.Equal("2026-06-05T09:05:00Z", dayFirst.Preview[0].Normalized);
    }

    [Fact]
    public void ExcelSerial_RequiresDateSystemUnlessExplicitlyNamed()
    {
        const string csv = "Timestamp,Pressure\n46156.5,5\n46156.50001,6\n";
        var preview = CsvTimestampInspector.Inspect(new StringReader(csv));
        Assert.True(preview.NeedsManualMapping);
        Assert.Empty(preview.Preview);
        Assert.Throws<FormatException>(() => new IndexedCsvTelemetryParser().Parse(new StringReader(csv)));
        var a = new IndexedCsvTelemetryParser().Parse(new StringReader(csv), new(0, TimestampFormat.ExcelSerial1900));
        var b = new IndexedCsvTelemetryParser().Parse(new StringReader(csv), new(0, TimestampFormat.ExcelSerial1904));
        Assert.Equal(1462L * 86_400_000_000_000L, b.Samples[0].Timestamp.UnixNanoseconds - a.Samples[0].Timestamp.UnixNanoseconds);
        Assert.Equal(864_000_000L, a.Samples[1].Timestamp.UnixNanoseconds - a.Samples[0].Timestamp.UnixNanoseconds);
        Assert.Equal(TimestampFormat.ExcelSerial1904,
            CsvTimestampInspector.Inspect(new StringReader(csv.Replace("Timestamp", "ExcelSerial1904"))).Applied.Format);
    }

    [Fact]
    public void ExplicitlyNamedElapsedSeconds_AreNotTreatedAsExcelSerials()
    {
        const string csv = "Elapsed Seconds,Pressure\n46156.5,5\n46156.50001,6\n";
        var preview = CsvTimestampInspector.Inspect(new StringReader(csv));
        Assert.False(preview.Detection.Ambiguous);
        Assert.Equal(TimestampFormat.RelativeElapsedSeconds, preview.Applied.Format);
    }

    [Fact]
    public void LateConflictingDateOrder_IsRejectedRatherThanSkipped()
    {
        var rows = Enumerable.Range(0, TimestampColumnDetector.SampleRowCount)
            .Select(i => $"5/14/2026 09:05:{i:00},{i}");
        var csv = "Timestamp,Pressure\n" + string.Join('\n', rows) + "\n14/5/2026 09:06:00,51\n";
        var error = Assert.Throws<FormatException>(() =>
            new IndexedCsvTelemetryParser().Parse(new StringReader(csv)));
        Assert.Contains("date order", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void CalendarTimeline_UsesTheSameSelectedClock()
    {
        const string csv = """
            Timestamp,Pressure
            14/5/2026 09:05:00,5
            14/5/2026 09:05:01,6

            Timestamp,Type,Name,Description
            14/5/2026 09:05:01,Event,Test event,Matched to second sample
            """;
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));
        Assert.Equal(1L, Assert.Single(result.Timeline.Events).SampleSequence);
    }
}
