namespace MetricBreak.Ingestion.Csv;

internal sealed class CsvTable
{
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
            throw new FormatException(CsvImportMessages.EmptyFile);

        if (header.Count < 2)
            throw new FormatException(CsvImportMessages.NeedsHeaderAndChannel);

        if (header.Any(string.IsNullOrWhiteSpace) ||
            header.Distinct(StringComparer.Ordinal).Count() != header.Count)
        {
            throw new FormatException(CsvImportMessages.BlankHeaderNames);
        }

        var rows = new List<string[]>();
        var recordNumbers = new List<int>();
        var issues = new List<string>();
        var mismatched = 0;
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
                mismatched++;
                continue;
            }

            rows.Add(fields.ToArray());
            recordNumbers.Add(recordNumber);
        }

        if (mismatched > 0)
            issues.Add(CsvImportMessages.HeaderMismatch(mismatched));

        if (rows.Count == 0)
        {
            throw new FormatException(
                issues.Count > 0
                    ? issues[0]
                    : CsvImportMessages.NoRowsImported());
        }

        return new CsvTable(header, rows, recordNumbers, issues);
    }

    private static bool IsBlankRow(IReadOnlyList<string> fields) =>
        fields.All(string.IsNullOrWhiteSpace);
}
