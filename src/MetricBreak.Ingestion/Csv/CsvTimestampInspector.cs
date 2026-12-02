namespace MetricBreak.Ingestion.Csv;

/// <summary>
/// Reads a CSV and reports the timestamp mapping that import would use.
/// </summary>
public static class CsvTimestampInspector
{
    public static TimestampInspection Inspect(
        TextReader reader,
        TimestampMapping? mapping = null,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(reader);

        var table = CsvTable.Read(reader, cancellationToken);
        return Inspect(table, mapping);
    }

    internal static TimestampInspection Inspect(
        CsvTable table,
        TimestampMapping? mapping)
    {
        TimestampDetection detection;
        try
        {
            detection = TimestampColumnDetector.Detect(table.Headers, table.Rows);
        }
        catch (FormatException exception) when (mapping is not null)
        {
            detection = SyntheticDetection(table, mapping, exception.Message);
        }

        var applied = mapping ?? detection.Mapping;

        if (applied.ColumnIndex < 0 || applied.ColumnIndex >= table.Headers.Count)
        {
            throw new FormatException(
                $"Timestamp column index {applied.ColumnIndex} is outside the CSV header.");
        }

        TimestampColumnDetector.Validate(
            table.Rows,
            applied,
            table.RecordNumbers);

        return new TimestampInspection(
            detection,
            applied,
            TimestampColumnDetector.BuildPreview(
                table.Rows,
                applied,
                recordNumbers: table.RecordNumbers),
            RecoveryNote(table, applied, detection.Note));
    }

    private static TimestampDetection SyntheticDetection(
        CsvTable table,
        TimestampMapping mapping,
        string note)
    {
        if (mapping.ColumnIndex < 0 || mapping.ColumnIndex >= table.Headers.Count)
        {
            throw new FormatException(
                $"Timestamp column index {mapping.ColumnIndex} is outside the CSV header.");
        }

        var columns = table.Headers
            .Select((name, index) => new TimestampColumnCandidate(
                index,
                name,
                index == mapping.ColumnIndex ? [mapping.Format] : []))
            .ToArray();

        return new TimestampDetection(
            mapping.ColumnIndex,
            table.Headers[mapping.ColumnIndex],
            mapping.Format,
            ambiguous: true,
            columns,
            note);
    }

    private static string? RecoveryNote(
        CsvTable table,
        TimestampMapping applied,
        string? detectionNote)
    {
        var notes = new List<string>();
        if (!string.IsNullOrWhiteSpace(detectionNote))
            notes.Add(detectionNote);

        notes.AddRange(table.Issues.Take(8));
        var skipped = 0;
        string? firstTimestamp = null;
        for (var row = 0; row < table.Rows.Count; row++)
        {
            var raw = table.Rows[row][applied.ColumnIndex];
            if (TimestampParser.TryParse(raw, applied.Format, out _, out var failure))
                continue;

            skipped++;
            firstTimestamp ??= TimestampParser.Describe(
                failure,
                applied.Format,
                table.RecordNumbers[row]) + " That record was skipped.";
        }

        if (firstTimestamp is not null)
        {
            notes.Add(skipped == 1
                ? firstTimestamp
                : $"{firstTimestamp} {skipped - 1} more records were skipped.");
        }

        return notes.Count == 0 ? null : string.Join(" ", notes);
    }
}

public sealed class TimestampInspection
{
    public TimestampInspection(
        TimestampDetection detection,
        TimestampMapping applied,
        IReadOnlyList<TimestampPreviewRow> preview,
        string? note = null)
    {
        ArgumentNullException.ThrowIfNull(detection);
        ArgumentNullException.ThrowIfNull(applied);
        ArgumentNullException.ThrowIfNull(preview);

        Detection = detection;
        Applied = applied;
        Preview = preview;
        Note = note ?? detection.Note;
    }

    public TimestampDetection Detection { get; }

    public TimestampMapping Applied { get; }

    public IReadOnlyList<TimestampPreviewRow> Preview { get; }

    public string? Note { get; }
}
