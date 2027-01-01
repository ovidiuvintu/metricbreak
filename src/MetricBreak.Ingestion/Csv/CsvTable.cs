using System.Globalization;
using MetricBreak.Domain.Recordings;

namespace MetricBreak.Ingestion.Csv;

internal sealed class CsvTable
{
    private const int MaxPreambleRows = 200;
    // Inspect a bounded prefix; retain it so the original reader is consumed exactly once.
    private const int MaxSniffCharacters = 256 * 1024;
    private const int SniffDataRows = 12;
    private readonly RecordCursor _cursor;
    private readonly IReadOnlyList<string>? _annotationHeader;

    private CsvTable(
        IReadOnlyList<string> headers,
        IReadOnlyList<string?> units,
        IReadOnlyList<string[]> rows,
        IReadOnlyList<int> recordNumbers,
        IReadOnlyList<string> issues, IReadOnlyList<RecordingMetadataValue> metadata,
        RecordCursor cursor, IReadOnlyList<string>? annotationHeader)
    {
        Headers = headers;
        Units = units;
        Rows = rows;
        RecordNumbers = recordNumbers;
        Issues = issues;
        Metadata = metadata;
        _cursor = cursor;
        _annotationHeader = annotationHeader;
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

        var prefix = ReadPrefix(reader, cancellationToken);
        var delimiter = DetectDelimiter(prefix, cancellationToken);
        var cursor = new RecordCursor(new PrefixTextReader(prefix, reader), delimiter);
        var metadata = new List<RecordingMetadataValue>();
        var header = FindHeader(cursor, cancellationToken, metadata);
        var issues = new List<string>();
        NormalizeHeader(header.Fields, issues);
        if (header.LiteralQuoteColumn != 0)
            issues.Add("The CSV header contains an unquoted literal double quote; it was retained in the column name.");
        if (enforceRecordingLimits && header.Fields.Count > RecordingLimits.MaximumChannels + 2)
            throw new FormatException($"{RecordingLimits.Description} This CSV has too many channels.");

        var units = new string?[header.Fields.Count];
        var first = cursor.Read(cancellationToken);
        if (first is not null)
        {
            // Unit rows may have the same harmless trailing separators as data rows.
            var unitFields = TrimExtraEmptyFields(first.Fields, header.Fields.Count);
            if (!TryReadUnits(unitFields, units))
                cursor.Unread(first);
        }

        var rows = new List<string[]>();
        var recordNumbers = new List<int>();
        var dataRowCount = 0;
        var mismatched = 0;
        var trimmed = 0;
        var padded = 0;
        var blankRows = 0;
        var pendingBlanks = 0;
        IReadOnlyList<string>? annotationHeader = null;
        BufferedRow? row;
        while ((row = cursor.Read(cancellationToken)) is not null)
        {
            if (IsBlankRow(row.Fields))
            {
                pendingBlanks++;
                continue;
            }

            if (pendingBlanks > 0 && CsvAnnotationSectionReader.IsAnnotationHeader(row.Fields))
            {
                annotationHeader = row.Fields;
                break;
            }

            // Only the recognized annotation header terminates telemetry.
            // Invalid rows after a blank are handled with the ordinary warnings
            // rather than truncating later valid samples.
            blankRows += pendingBlanks;
            pendingBlanks = 0;

            if (enforceRecordingLimits && ++dataRowCount > RecordingLimits.MaximumSamples)
                throw new FormatException($"{RecordingLimits.Description} This CSV has too many sample rows.");

            var fields = TrimExtraEmptyFields(row.Fields, header.Fields.Count);
            if (fields.Count < row.Fields.Count)
                trimmed++;
            if (fields.Count >= 2 && fields.Count < header.Fields.Count)
            {
                var values = new string[header.Fields.Count];
                Array.Fill(values, string.Empty);
                for (var column = 0; column < fields.Count; column++)
                    values[column] = fields[column];
                rows.Add(values);
                recordNumbers.Add(row.RecordNumber);
                padded++;
                continue;
            }

            if (fields.Count != header.Fields.Count)
            {
                mismatched++;
                continue;
            }

            rows.Add(fields.ToArray());
            recordNumbers.Add(row.RecordNumber);
        }

        if (mismatched > 0)
            issues.Add(CsvImportMessages.HeaderMismatch(mismatched));
        if (trimmed > 0)
            issues.Add($"{trimmed.ToString(CultureInfo.InvariantCulture)} data row(s) had extra empty trailing fields; those fields were ignored.");
        if (padded > 0)
            issues.Add($"{padded.ToString(CultureInfo.InvariantCulture)} data row(s) were missing trailing fields; those cells were left empty.");
        if (blankRows > 0)
            issues.Add($"{blankRows.ToString(CultureInfo.InvariantCulture)} blank row(s) inside the recording were ignored.");

        if (rows.Count == 0)
        {
            throw new FormatException(
                mismatched > 0
                    ? CsvImportMessages.HeaderMismatch(mismatched)
                    : CsvImportMessages.NoRowsImported());
        }

        return new CsvTable(header.Fields, units, rows, recordNumbers, issues, metadata, cursor, annotationHeader);
    }

    internal RecordingTimeline ReadTimeline(TimestampFormat format, IReadOnlyList<TelemetrySample> samples,
        CancellationToken cancellationToken) =>
        CsvAnnotationSectionReader.TryRead(_annotationHeader,
            () => _cursor.Read(cancellationToken)?.Fields, format, samples);

    private static IReadOnlyList<string> TrimExtraEmptyFields(IReadOnlyList<string> fields, int width)
    {
        var count = fields.Count;
        while (count > width && string.IsNullOrWhiteSpace(fields[count - 1]))
            count--;
        return count == fields.Count ? fields : fields.Take(count).ToArray();
    }

    private static void NormalizeHeader(List<string> header, List<string> issues)
    {
        for (var i = 0; i < header.Count; i++)
            header[i] = header[i].Trim();

        // Reserve original names so generated suffixes never steal a real name.
        // Canonical mappings already enforce case-insensitive uniqueness.
        var reserved = new HashSet<string>(header, StringComparer.OrdinalIgnoreCase);
        var used = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var renamed = 0;
        for (var i = 0; i < header.Count; i++)
        {
            var name = header[i];
            if (used.Add(name)) continue;
            var suffix = 2;
            string candidate;
            do candidate = $"{name} ({suffix++})";
            while (reserved.Contains(candidate) || !used.Add(candidate));
            header[i] = candidate;
            renamed++;
        }
        if (renamed > 0)
            issues.Add($"{renamed.ToString(CultureInfo.InvariantCulture)} duplicate column name(s) were given distinct numbered suffixes. Review the channel mapping.");
    }

    private static string ReadPrefix(TextReader reader, CancellationToken cancellationToken)
    {
        var buffer = new char[8192];
        var prefix = new System.Text.StringBuilder();
        while (prefix.Length < MaxSniffCharacters)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var read = reader.Read(buffer, 0, Math.Min(buffer.Length, MaxSniffCharacters - prefix.Length));
            if (read == 0) break;
            prefix.Append(buffer, 0, read);
        }
        return prefix.ToString();
    }

    private static char DetectDelimiter(string prefix, CancellationToken cancellationToken)
    {
        // A candidate must yield a usable header. Then prefer evidence from
        // width-compatible sample rows with a parseable timestamp, rather than
        // merely counting punctuation (which can occur in metadata or quotes).
        var best = ',';
        // Excel sometimes writes an explicit separator directive on line one.
        if (prefix.Length >= 5 && prefix.StartsWith("sep=", StringComparison.OrdinalIgnoreCase) &&
            (prefix[4] is ',' or ';' or '\t') &&
            (prefix.Length == 5 || prefix[5] is '\r' or '\n'))
            return prefix[4];

        var bestScore = -1;
        foreach (var delimiter in new[] { ',', '\t', ';' })
        {
            cancellationToken.ThrowIfCancellationRequested();
            using var probe = new StringReader(prefix);
            var cursor = new RecordCursor(probe, delimiter);
            BufferedRow header;
            try { header = FindHeader(cursor, cancellationToken, []); }
            catch (FormatException) { continue; }

            var score = HasTimestampName(header.Fields) ? 20 : 0;
            var dateIndex = header.Fields.FindIndex(TimestampColumnDetector.IsDateColumnName);
            var timeIndex = header.Fields.FindIndex(TimestampColumnDetector.IsTimeColumnName);
            var rowsWithClock = 0;
            var aligned = 0;
            try
            {
                for (var i = 0; i < SniffDataRows; i++)
                {
                    var row = cursor.Read(cancellationToken);
                    if (row is null || CsvAnnotationSectionReader.IsAnnotationHeader(row.Fields)) break;
                    if (IsBlankRow(row.Fields)) continue;
                    var fields = TrimExtraEmptyFields(row.Fields, header.Fields.Count);
                    if (fields.Count != header.Fields.Count) continue;
                    if (TryReadUnits(fields, new string?[fields.Count])) continue;
                    aligned++;
                    if (LooksLikeSample(fields) || (dateIndex >= 0 && timeIndex >= 0 &&
                        TimestampFormatList.Calendar.Any(format => TimestampParser.TryParse(
                            TimestampMapping.Combine(fields[dateIndex], fields[timeIndex]), format, out _, out _))))
                        rowsWithClock++;
                }
            }
            catch (FormatException)
            {
                // A malformed/truncated probe row cannot invalidate prior
                // delimiter evidence. The real reader reports the actual error.
            }

            score += rowsWithClock * 100 + aligned * 2;
            if (score <= bestScore) continue;
            bestScore = score;
            best = delimiter;
        }
        return best;
    }

    private static BufferedRow FindHeader(
        RecordCursor cursor,
        CancellationToken cancellationToken, List<RecordingMetadataValue> metadata)
    {
        var skipped = 0;
        var sawRow = false;
        while (true)
        {
            var row = cursor.Read(cancellationToken, allowLiteralQuotes: true);
            if (row is null)
            {
                throw new FormatException(
                    sawRow
                        ? CsvImportMessages.NeedsHeaderAndChannel
                        : CsvImportMessages.EmptyFile);
            }

            sawRow = true;
            if (RecordingMetadata.ReadRow(TrimExtraEmptyFields(row.Fields, 2)) is { } entry)
            {
                if (!string.IsNullOrWhiteSpace(entry.Value)) metadata.Add(entry);
                if (++skipped > MaxPreambleRows) throw new FormatException(CsvImportMessages.NeedsHeaderAndChannel);
                continue;
            }
            if (IsBlankRow(row.Fields) ||
                (row.RecordNumber == 1 && IsSeparatorDirective(row.Fields)) ||
                IsCommentRow(row.Fields) ||
                IsSingleFieldKeyValue(row.Fields))
            {
                if (++skipped > MaxPreambleRows)
                    throw new FormatException(CsvImportMessages.NeedsHeaderAndChannel);
                continue;
            }

            if (row.Fields.Count < 2)
                throw new FormatException(CsvImportMessages.NeedsHeaderAndChannel);

            if (row.Fields.Any(string.IsNullOrWhiteSpace))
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
            var row = cursor.Read(cancellationToken, allowLiteralQuotes: true);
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

    private static bool IsSeparatorDirective(IReadOnlyList<string> fields) =>
        fields.Count == 2 &&
        string.Equals(fields[0], "sep=", StringComparison.OrdinalIgnoreCase) &&
        fields[1].Length == 0;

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
            if (TimestampParser.TryParse(text, TimestampFormat.Iso8601, out _, out _) ||
                (text.Contains(':') && TimestampFormatList.Calendar.Any(format =>
                    TimestampParser.TryParse(text, format, out _, out _))))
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

        if (!found || LooksLikeSample(fields)) return false;
        Array.Copy(parsed, units, parsed.Length);
        return true;
    }

    private static bool TryReadUnit(string text, out string? unit)
    {
        unit = null;
        var trimmed = text.Trim();
        if (trimmed.Length == 0)
            return true;

        var wrapped = trimmed.Length >= 3 &&
            ((trimmed[0] == '[' && trimmed[^1] == ']') ||
             (trimmed[0] == '(' && trimmed[^1] == ')'));
        if (!wrapped)
        {
            if (!CsvChannelMappings.IsKnownUnitToken(trimmed)) return false;
            unit = trimmed;
            return true;
        }

        var inner = trimmed[1..^1].Trim();
        if (inner.Length == 0 || (!inner.Any(char.IsLetter) && !CsvChannelMappings.IsKnownUnitToken(inner)))
            return false;

        unit = inner;
        return true;
    }

    private static bool IsBlankRow(IReadOnlyList<string> fields) =>
        fields.All(string.IsNullOrWhiteSpace);

    private sealed record BufferedRow(int RecordNumber, List<string> Fields, int LiteralQuoteColumn);

    private sealed class PrefixTextReader(string prefix, TextReader remainder) : TextReader
    {
        private int _position;
        public override int Peek() => _position < prefix.Length ? prefix[_position] : remainder.Peek();
        public override int Read() => _position < prefix.Length ? prefix[_position++] : remainder.Read();
    }

    private sealed class RecordCursor
    {
        private readonly TextReader _reader;
        private readonly char _delimiter;
        private readonly Queue<BufferedRow> _pending = new();
        private int _nextRecordNumber = 1;

        public RecordCursor(TextReader reader, char delimiter)
        {
            _reader = reader;
            _delimiter = delimiter;
        }

        public BufferedRow? Read(CancellationToken cancellationToken, bool allowLiteralQuotes = false)
        {
            cancellationToken.ThrowIfCancellationRequested();
            BufferedRow row;
            if (_pending.Count > 0)
                row = _pending.Dequeue();
            else
            {
                var fields = CsvRecordReader.ReadRecord(_reader, _nextRecordNumber, _delimiter,
                    true, out var literalQuoteColumn);
                if (fields is null) return null;
                row = new BufferedRow(_nextRecordNumber++, fields, literalQuoteColumn);
            }
            if (!allowLiteralQuotes && row.LiteralQuoteColumn != 0)
                throw new FormatException($"Unexpected quote inside unquoted CSV field at record {row.RecordNumber}, column {row.LiteralQuoteColumn}.");
            return row;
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
