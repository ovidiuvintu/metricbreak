namespace MetricBreak.Ingestion.Csv;

/// <summary>
/// An explicit timestamp column and format chosen for one CSV import.
/// </summary>
public sealed record TimestampMapping(int ColumnIndex, TimestampFormat Format, int? TimeColumnIndex = null)
{
    /// <summary>With a second column, ColumnIndex identifies a calendar date and TimeColumnIndex its clock time.</summary>
    public static bool SupportsSeparateTime(TimestampFormat format) => TimestampParser.IsCalendarFormat(format);

    internal bool IsClockColumn(int index) => index == ColumnIndex || index == TimeColumnIndex;

    internal string Raw(IReadOnlyList<string> row)
    {
        if (ColumnIndex < 0 || ColumnIndex >= row.Count ||
            (TimeColumnIndex is int second && (second < 0 || second >= row.Count)))
            throw new FormatException("A timestamp column is outside the CSV record.");
        return TimeColumnIndex is int time ? Combine(row[ColumnIndex], row[time]) : row[ColumnIndex];
    }

    internal static string Combine(string date, string time)
    {
        date = date.Trim();
        time = time.Trim();
        // Never turn a missing half into midnight, a guessed date or a full
        // timestamp followed by an offset masquerading as the time column.
        if (date.Length == 0 || time.Length == 0 || time[0] is < '0' or > '9')
            return "";
        return string.Concat(date, " ", time);
    }

    public TimestampOrigin Origin =>
        Format == TimestampFormat.RelativeElapsedSeconds
            ? TimestampOrigin.Elapsed
            : TimestampOrigin.Unix;
}
