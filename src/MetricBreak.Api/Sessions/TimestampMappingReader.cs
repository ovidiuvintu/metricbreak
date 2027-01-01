using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Sessions;

internal static class TimestampMappingReader
{
    public static TimestampMapping? Read(int? columnIndex, string? format, int? timeColumnIndex = null)
    {
        var hasColumn = columnIndex is not null;
        var hasFormat = !string.IsNullOrWhiteSpace(format);

        if (!hasColumn && !hasFormat && timeColumnIndex is null)
            return null;

        if (columnIndex is not int column || string.IsNullOrWhiteSpace(format))
        {
            throw new ArgumentException(
                "Timestamp column and format must both be provided.");
        }

        if (column < 0)
        {
            throw new ArgumentException(
                "Timestamp column index cannot be negative.");
        }

        if (!Enum.TryParse<TimestampFormat>(format, ignoreCase: true, out var parsed) ||
            !Enum.IsDefined(parsed) ||
            int.TryParse(format, out _))
        {
            throw new ArgumentException(
                $"Unknown timestamp format '{format}'.");
        }

        if (timeColumnIndex is int time &&
            (time < 0 || time == column || !TimestampMapping.SupportsSeparateTime(parsed)))
            throw new ArgumentException("Separate date and time columns must be distinct and use a calendar date format.");

        return new TimestampMapping(column, parsed, timeColumnIndex);
    }
}
