using System.Globalization;
using MetricBreak.Domain.Recordings;

namespace MetricBreak.Ingestion.Csv;

internal sealed class CsvTable
{
    private const int MaxPreambleRows = 200;

    private CsvTable(
        IReadOnlyList<string> headers,
        IReadOnlyList<string?> units,
        IReadOnlyList<string[]> rows,
        IReadOnlyList<int> recordNumbers,
        IReadOnlyList<string> issues, IReadOnlyList<RecordingMetadataValue> metadata)
    {
        Headers = headers;
        Units = units;
        Rows = rows;
        RecordNumbers = recordNumbers;
        Issues = issues;
        Metadata = metadata;
    }

    public IReadOnlyList<string> Headers { get; }

    public IReadOnlyList<string?> Units { get; }

    public IReadOnlyList<string[]> Rows { get; }

    public IReadOnlyList<int> RecordNumbers { get; }

    public IReadOnlyList<string> Issues { get; }
    public IReadOnlyList<RecordingMetadataValue> Metadata { get; }

    public static CsvTable Read(
        TextReader reader,
        CancellationToken cancellationToken = default,
        bool enforceRecordingLimits = false)
    {
        ArgumentNullException.ThrowIfNull(reader);
        cancellationToken.ThrowIfCancellationRequested();

        var cursor = new RecordCursor(reader);
        var metadata = new List<RecordingMetadataValue>();
        var header = FindHeader(cursor, cancellationToken, metadata);
        if (enforceRecordingLimits && header.Fields.Count > RecordingLimits.MaximumChannels + 1)
            throw new FormatException($"{RecordingLimits.Description} This CSV has too many channels.");

        var units = new string?[header.Fields.Count];
        var first = cursor.Read(cancellationToken);
        if (first is not null && !TryReadUnits(first.Fields, units))
            cursor.Unread(first);

        var rows = new List<string[]>();
        var recordNumbers = new List<int>();
        var dataRowCount = 0;
        var mismatched = 0;
        BufferedRow? row;
        while ((row = cursor.Read(cancellationToken)) is not null)
        {
            if (IsBlankRow(row.Fields))
                break;

            if (enforceRecordingLimits && ++dataRowCount > RecordingLimits.MaximumSamples)
                throw new FormatException($"{RecordingLimits.Description} This CSV has too many sample rows.");

            if (row.Fields.Count != header.Fields.Count)
            {
                mismatched++;
                continue;
            }

            rows.Add(row.Fields.ToArray());
            recordNumbers.Add(row.RecordNumber);
        }

        var issues = new List<string>();
        if (mismatched > 0)
            issues.Add(CsvImportMessages.HeaderMismatch(mismatched));

        if (rows.Count == 0)
        {
            throw new FormatException(
                issues.Count > 0
                    ? issues[0]
                    : CsvImportMessages.NoRowsImported());
        }

        return new CsvTable(header.Fields, units, rows, recordNumbers, issues, metadata);
    }

    private static BufferedRow FindHeader(
        RecordCursor cursor,
        CancellationToken cancellationToken, List<RecordingMetadataValue> metadata)
    {
        var skipped = 0;
        var sawRow = false;
        while (true)
        {
            var row = cursor.Read(cancellationToken);
            if (row is null)
            {
                throw new FormatException(
                    sawRow
                        ? CsvImportMessages.NeedsHeaderAndChannel
                        : CsvImportMessages.EmptyFile);
            }

            sawRow = true;
            if (RecordingMetadata.ReadRow(row.Fields) is { } entry)
            {
                if (!string.IsNullOrWhiteSpace(entry.Value)) metadata.Add(entry);
                if (++skipped > MaxPreambleRows) throw new FormatException(CsvImportMessages.NeedsHeaderAndChannel);
                continue;
            }
            if (IsBlankRow(row.Fields) ||
                IsCommentRow(row.Fields) ||
                IsSingleFieldKeyValue(row.Fields))
            {
                if (++skipped > MaxPreambleRows)
                    throw new FormatException(CsvImportMessages.NeedsHeaderAndChannel);
                continue;
            }

            if (row.Fields.Count < 2)
                throw new FormatException(CsvImportMessages.NeedsHeaderAndChannel);

            if (row.Fields.Any(string.IsNullOrWhiteSpace) ||
                row.Fields.Distinct(StringComparer.Ordinal).Count() != row.Fields.Count)
            {
                throw new FormatException(CsvImportMessages.BlankHeaderNames);
            }

            if (HasTimestampName(row.Fields) ||
                row.Fields.Count >= 3 ||
                !IsKeyValuePair(row.Fields) ||
                !StrongerHeaderFollows(cursor, cancellationToken))
            {
                return row;
            }

            if (++skipped > MaxPreambleRows)
                throw new FormatException(CsvImportMessages.NeedsHeaderAndChannel);
        }
    }

    private static bool StrongerHeaderFollows(
        RecordCursor cursor,
        CancellationToken cancellationToken)
    {
        var looked = new List<BufferedRow>();
        var found = false;
        for (var index = 0; index < MaxPreambleRows; index++)
        {
            var row = cursor.Read(cancellationToken);
            if (row is null)
                break;

            looked.Add(row);
            if (IsBlankRow(row.Fields))
                break;

            if (IsCommentRow(row.Fields) || IsSingleFieldKeyValue(row.Fields))
                continue;

            if (TryReadUnits(row.Fields, new string?[row.Fields.Count]) ||
                LooksLikeSample(row.Fields))
            {
                break;
            }

            if (IsKeyValuePair(row.Fields) && !HasTimestampName(row.Fields))
                continue;

            if (row.Fields.Count >= 2 &&
                row.Fields.All(field => !string.IsNullOrWhiteSpace(field)) &&
                row.Fields.Distinct(StringComparer.Ordinal).Count() == row.Fields.Count &&
                (HasTimestampName(row.Fields) || row.Fields.Count >= 3))
            {
                found = true;
            }

            break;
        }

        cursor.Unread(looked);
        return found;
    }

    private static bool HasTimestampName(IReadOnlyList<string> fields) =>
        fields.Any(TimestampColumnDetector.NamesATimestamp);

    private static bool IsCommentRow(IReadOnlyList<string> fields)
    {
        var first = fields.FirstOrDefault(field => !string.IsNullOrWhiteSpace(field));
        if (first is null)
            return false;

        var text = first.Trim();
        return text.StartsWith('#') || text.StartsWith("//", StringComparison.Ordinal);
    }

    private static bool IsSingleFieldKeyValue(IReadOnlyList<string> fields)
    {
        string? text = null;
        foreach (var field in fields)
        {
            if (string.IsNullOrWhiteSpace(field))
                continue;

            if (text is not null)
                return false;

            text = field.Trim();
        }

        if (text is null)
            return false;

        return SplitKeyValue(text);
    }

    private static bool SplitKeyValue(string text)
    {
        var colon = text.IndexOf(':');
        var equals = text.IndexOf('=');
        var split = colon >= 0 && (equals < 0 || colon < equals) ? colon : equals;
        return split > 0 && split < text.Length - 1;
    }

    private static bool IsKeyValuePair(IReadOnlyList<string> fields) =>
        fields.Count == 2 &&
        !string.IsNullOrWhiteSpace(fields[0]) &&
        !string.IsNullOrWhiteSpace(fields[1]) &&
        !LooksLikeSample(fields);

    private static bool LooksLikeSample(IReadOnlyList<string> fields)
    {
        var populated = 0;
        var numeric = 0;
        foreach (var field in fields)
        {
            var text = field.Trim();
            if (text.Length == 0)
                continue;

            populated++;
            if (TimestampParser.TryParse(text, TimestampFormat.Iso8601, out _, out _))
                return true;

            if (double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var value) &&
                double.IsFinite(value))
            {
                numeric++;
            }
        }

        return populated >= 2 && numeric == populated;
    }

    private static bool TryReadUnits(IReadOnlyList<string> fields, string?[] units)
    {
        if (fields.Count != units.Length)
            return false;

        var parsed = new string?[fields.Count];
        var found = false;
        for (var index = 0; index < fields.Count; index++)
        {
            if (!TryReadUnit(fields[index], out var unit))
                return false;

            parsed[index] = unit;
            if (unit is not null)
                found = true;
        }

        if (found) Array.Copy(parsed, units, parsed.Length);
        return found;
    }

    private static bool TryReadUnit(string text, out string? unit)
    {
        unit = null;
        var trimmed = text.Trim();
        if (trimmed.Length == 0)
            return true;

        if (trimmed.Length < 3)
            return false;

        var wrapped =
            (trimmed[0] == '[' && trimmed[^1] == ']') ||
            (trimmed[0] == '(' && trimmed[^1] == ')');
        if (!wrapped)
            return false;

        var inner = trimmed[1..^1].Trim();
        if (inner.Length == 0 || !inner.Any(char.IsLetter))
            return false;

        unit = inner;
        return true;
    }

    private static bool IsBlankRow(IReadOnlyList<string> fields) =>
        fields.All(string.IsNullOrWhiteSpace);

    private sealed record BufferedRow(int RecordNumber, List<string> Fields);

    private sealed class RecordCursor
    {
        private readonly TextReader _reader;
        private readonly Queue<BufferedRow> _pending = new();
        private int _nextRecordNumber = 1;

        public RecordCursor(TextReader reader)
        {
            _reader = reader;
        }

        public BufferedRow? Read(CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (_pending.Count > 0)
                return _pending.Dequeue();

            var fields = CsvRecordReader.ReadRecord(_reader, _nextRecordNumber);
            if (fields is null)
                return null;

            return new BufferedRow(_nextRecordNumber++, fields);
        }

        public void Unread(BufferedRow row)
        {
            var existing = _pending.ToArray();
            _pending.Clear();
            _pending.Enqueue(row);
            foreach (var pending in existing)
                _pending.Enqueue(pending);
        }

        public void Unread(IReadOnlyList<BufferedRow> rows)
        {
            var existing = _pending.ToArray();
            _pending.Clear();
            foreach (var row in rows)
                _pending.Enqueue(row);
            foreach (var pending in existing)
                _pending.Enqueue(pending);
        }
    }
}
