namespace MetricBreak.Ingestion.Csv;

internal sealed class CsvTable
{
    private const int _issueLimit = 32;

    private CsvTable(
        IReadOnlyList<string> headers,
        IReadOnlyList<string[]> rows,
        IReadOnlyList<int> recordNumbers,
        IReadOnlyList<string> issues)
    {
        Headers = headers;
        Rows = rows;
        RecordNumbers = recordNumbers;
        Issues = issues;
    }

    public IReadOnlyList<string> Headers { get; }

    public IReadOnlyList<string[]> Rows { get; }

    public IReadOnlyList<int> RecordNumbers { get; }

    public IReadOnlyList<string> Issues { get; }

    public static CsvTable Read(
        TextReader reader,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(reader);
        cancellationToken.ThrowIfCancellationRequested();

        var header = CsvRecordReader.ReadRecord(reader, recordNumber: 1);
        if (header is null)
            throw new FormatException("CSV is empty.");

        if (header.Count < 2)
        {
            throw new FormatException(
                "CSV must contain a timestamp column and at least one telemetry channel.");
        }

        if (header.Any(string.IsNullOrWhiteSpace) ||
            header.Distinct(StringComparer.Ordinal).Count() != header.Count)
        {
            throw new FormatException(
                "Channel names must be nonempty and unique.");
        }

        var rows = new List<string[]>();
        var recordNumbers = new List<int>();
        var issues = new List<string>();
        var omittedIssues = 0;
        var recordNumber = 1;
        List<string>? fields;
        while ((fields = CsvRecordReader.ReadRecord(reader, recordNumber + 1)) is not null)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (IsBlankRow(fields))
                break;

            recordNumber++;
            if (fields.Count != header.Count)
            {
                AddIssue(
                    issues,
                    ref omittedIssues,
                    $"CSV record {recordNumber} has {fields.Count} columns; the header has {header.Count}. That record was skipped.");
                continue;
            }

            rows.Add(fields.ToArray());
            recordNumbers.Add(recordNumber);
        }

        if (omittedIssues > 0)
        {
            issues.Add($"{omittedIssues} more CSV records were skipped.");
        }

        if (rows.Count == 0)
        {
            throw new FormatException(
                issues.Count > 0
                    ? issues[0]
                    : "CSV contains no telemetry samples.");
        }

        return new CsvTable(header, rows, recordNumbers, issues);
    }

    private static void AddIssue(
        List<string> issues,
        ref int omittedIssues,
        string message)
    {
        if (issues.Count < _issueLimit)
            issues.Add(message);
        else
            omittedIssues++;
    }

    private static bool IsBlankRow(IReadOnlyList<string> fields) =>
        fields.All(string.IsNullOrWhiteSpace);
}
