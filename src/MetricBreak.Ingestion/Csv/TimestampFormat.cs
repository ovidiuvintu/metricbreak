namespace MetricBreak.Ingestion.Csv;

/// <summary>
/// A timestamp representation that can be normalized into the replay clock.
/// </summary>
public enum TimestampFormat
{
    Iso8601,
    UnixEpochSeconds,
    UnixEpochMilliseconds,
    UnixEpochMicroseconds,
    UnixEpochNanoseconds,
    RelativeElapsedSeconds,
    // Append new values; persisted enum values of existing formats stay stable.
    CalendarYearFirst,
    CalendarMonthFirst,
    CalendarDayFirst,
    CalendarNamedMonth,
    ExcelSerial1900,
    ExcelSerial1904
}
