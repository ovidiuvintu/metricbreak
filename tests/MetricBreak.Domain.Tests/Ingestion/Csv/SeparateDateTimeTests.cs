using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Ingestion.Csv;

public sealed class SeparateDateTimeTests
{
    [Theory]
    [InlineData(",")]
    [InlineData(";")]
    [InlineData("\t")]
    public void AutoDetectsCalendarAndClock_AcrossMidnightAndPreservesDuplicateSamples(string separator)
    {
        var csv = string.Join('\n', new[]
        {
            $"Date{separator}Time{separator}Pressure",
            $"5/14/2026{separator}23:59:59.123456789{separator}8500",
            $"5/15/2026{separator}00:00:00.123456789{separator}8501",
            $"5/15/2026{separator}00:00:00.123456789{separator}8502",
            $"5/15/2026{separator}00:00:00.123456790{separator}8503"
        });
        var inspection = CsvTimestampInspector.Inspect(new StringReader(csv));
        Assert.False(inspection.Detection.Ambiguous);
        Assert.Equal(new TimestampMapping(0, TimestampFormat.CalendarMonthFirst, 1), inspection.Applied);
        Assert.Equal("2026-05-15T00:00:00.123456789Z", inspection.Preview[1].Normalized);
        var parsed = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));
        Assert.Equal("Pressure", Assert.Single(parsed.Channels).Name);
        Assert.Equal(4, parsed.Samples.Count);
        Assert.Equal(TimestampOrigin.Unix, parsed.TimestampOrigin);
        Assert.Equal(1_000_000_000L, parsed.Samples[1].Timestamp.UnixNanoseconds - parsed.Samples[0].Timestamp.UnixNanoseconds);
        Assert.Equal(parsed.Samples[1].Timestamp, parsed.Samples[2].Timestamp);
        Assert.Equal(1L, parsed.Samples[3].Timestamp.UnixNanoseconds - parsed.Samples[2].Timestamp.UnixNanoseconds);
    }

    [Fact]
    public void AmbiguousDateOrder_RequiresConfirmationOfBothColumns()
    {
        const string csv = "Date,Time,Pressure\n05/06/2026,2:22:05.5 PM,8500\n05/06/2026,2:22:06.5 PM,8501\n";
        var unresolved = CsvTimestampInspector.Inspect(new StringReader(csv));
        Assert.True(unresolved.NeedsManualMapping);
        Assert.Equal(1, unresolved.Applied.TimeColumnIndex);
        Assert.Empty(unresolved.Preview);
        Assert.Throws<FormatException>(() => new IndexedCsvTelemetryParser().Parse(new StringReader(csv)));
        var us = CsvTimestampInspector.Inspect(new StringReader(csv),
            new TimestampMapping(0, TimestampFormat.CalendarMonthFirst, 1));
        var international = CsvTimestampInspector.Inspect(new StringReader(csv),
            new TimestampMapping(0, TimestampFormat.CalendarDayFirst, 1));
        Assert.Equal("2026-05-06T14:22:05.5Z", us.Preview[0].Normalized);
        Assert.Equal("2026-06-05T14:22:05.5Z", international.Preview[0].Normalized);
    }

    [Fact]
    public void ManualColumnsMayBeNonAdjacent_AndOffsetsAreNormalized()
    {
        const string csv = "Clock,Pressure,LoggedDay\n2:22:05.1234567 PM -05:00,8500,14-May-2026\n";
        var mapping = new TimestampMapping(2, TimestampFormat.CalendarNamedMonth, 0);
        var preview = CsvTimestampInspector.Inspect(new StringReader(csv), mapping);
        Assert.Equal("2026-05-14T19:22:05.1234567Z", preview.Preview[0].Normalized);
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv), mapping);
        Assert.Equal("Pressure", Assert.Single(result.Channels).Name);
        Assert.Equal(mapping, result.TimestampMapping);
    }

    [Fact]
    public void MalformedOrMissingClockHalf_IsSkippedWithWarning_NeverGuessed()
    {
        const string csv = """
            Date,Time,Pressure
            2026-05-14,23:59:59,8500
            ,00:00:00,8501
            2026-05-15,,8502
            2026-05-15,invalid,8503
            2026-05-15,00:00:01,8504
            """;
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));
        Assert.Equal(2, result.Samples.Count);
        Assert.Contains(result.ImportIssues, issue => issue.Contains("3 rows skipped due to unparseable timestamps", StringComparison.Ordinal));
        Assert.Equal(2_000_000_000L, result.Samples[1].Timestamp.UnixNanoseconds - result.Samples[0].Timestamp.UnixNanoseconds);
    }

    [Fact]
    public void DateDoesNotAdvance_ClockRegressionIsNotSilentlyCorrected()
    {
        const string csv = "Date,Time,Pressure\n2026-05-14,23:59:59,8500\n2026-05-14,00:00:00,8501\n";
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));
        Assert.True(result.Samples[1].Timestamp.UnixNanoseconds < result.Samples[0].Timestamp.UnixNanoseconds);
    }

    [Fact]
    public void DateOrderConflictAfterDetectionWindow_RejectsMapping()
    {
        var csv = "Date,Time,Pressure\n" + string.Join('\n',
            Enumerable.Range(0, 50).Select(i => $"5/14/2026,09:00:{i:00},8500")) + "\n14/5/2026,09:01:00,8501\n";
        var error = Assert.Throws<FormatException>(() => new IndexedCsvTelemetryParser().Parse(new StringReader(csv)));
        Assert.Contains("date order", error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(0, TimestampFormat.CalendarYearFirst)]
    [InlineData(3, TimestampFormat.CalendarYearFirst)]
    [InlineData(-1, TimestampFormat.CalendarYearFirst)]
    [InlineData(1, TimestampFormat.UnixEpochSeconds)]
    public void InvalidSecondColumnMapping_IsRejected(int timeColumn, TimestampFormat format)
    {
        const string csv = "Date,Time,Pressure\n2026-05-14,09:00:00,8500\n";
        Assert.Throws<FormatException>(() => new IndexedCsvTelemetryParser().Parse(
            new StringReader(csv), new TimestampMapping(0, format, timeColumn)));
    }

    [Fact]
    public void ClockColumnCannotBeMappedAsTelemetry()
    {
        const string csv = "Date,Time,Pressure\n2026-05-14,09:00:00,8500\n";
        Assert.Throws<ArgumentException>(() => new IndexedCsvTelemetryParser().Parse(
            new StringReader(csv), new TimestampMapping(0, TimestampFormat.CalendarYearFirst, 1),
            channelMappings: [new CsvChannelMapping("Time", null, "Clock", null)]));
    }

    [Theory]
    [InlineData("Date,Time,Type,Name", "2026-05-15,00:00:00")]
    [InlineData("Timestamp,Type,Name", "2026-05-15 00:00:00")]
    public void AnnotationClock_MatchesTheConfirmedDateOrder(string header, string timestamp)
    {
        var csv = $"Date,Time,Pressure\n2026-05-14,23:59:59,8500\n2026-05-15,00:00:00,8501\n\n\n{header}\n{timestamp},Event,Midnight\n";
        var result = new IndexedCsvTelemetryParser().Parse(new StringReader(csv));
        Assert.Equal(1L, Assert.Single(result.Timeline.Events).SampleSequence);
    }

    [Fact]
    public void NamedPairAndCompleteClock_RequireExplicitChoice()
    {
        const string csv = "Timestamp,Date,Time,Pressure\n2026-05-14T09:00:00Z,2026-05-14,09:00:00,8500\n";
        var preview = CsvTimestampInspector.Inspect(new StringReader(csv));
        Assert.True(preview.NeedsManualMapping);
        Assert.Empty(preview.Preview);
    }
}
