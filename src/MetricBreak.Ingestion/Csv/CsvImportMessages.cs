using System.Globalization;

namespace MetricBreak.Ingestion.Csv;

public static class CsvImportMessages
{
    public const string EmptyFile = "This CSV is empty.";

    public const string NeedsHeaderAndChannel =
        "This CSV needs a header row with a timestamp and at least one channel.";

    public const string BlankHeaderNames =
        "Column names must be filled in and unique. The first row should name the timestamp and each channel.";

    public const string MissingHeader =
        "This CSV has no header row. The first row should name the timestamp and each channel.";

    public static string UnparseableTimestamps(int count)
    {
        if (count == 1)
            return "1 row skipped due to an unparseable timestamp.";

        return $"{count.ToString(CultureInfo.InvariantCulture)} rows skipped due to unparseable timestamps.";
    }

    public static string RejectedTimestamps(
        int count,
        TimestampParseFailure? failure,
        TimestampFormat format)
    {
        if (failure == TimestampParseFailure.OutOfRange)
        {
            var label = TimestampParser.FormatLabel(format);
            return count == 1
                ? $"1 row skipped because its timestamp is out of range for {label}."
                : $"{count.ToString(CultureInfo.InvariantCulture)} rows skipped because their timestamps are out of range for {label}.";
        }

        return UnparseableTimestamps(count);
    }

    public static string HeaderMismatch(int count)
    {
        if (count == 1)
            return "1 row skipped because it did not match the header.";

        return $"{count.ToString(CultureInfo.InvariantCulture)} rows skipped because they did not match the header.";
    }

    public static string NoRowsImported() =>
        "No rows could be read from this CSV.";
}
