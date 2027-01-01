namespace MetricBreak.Ingestion.Csv;

/// <summary>
/// Reads a CSV and reports the timestamp mapping that import would use.
/// </summary>
public static class CsvTimestampInspector
{
    public static TimestampInspection Inspect(
        TextReader reader,
        TimestampMapping? mapping = null,
        CancellationToken cancellationToken = default,
        Func<IReadOnlyList<string>, IReadOnlyList<string?>, TimestampMapping?>? suggestMapping = null,
        bool allowManualSelection = false)
    {
        ArgumentNullException.ThrowIfNull(reader);

        var table = CsvTable.Read(reader, cancellationToken);
        // Read the signature using the same CSV parser as import, never a split on commas.
        var suggested = suggestMapping?.Invoke(table.Headers, table.Units);
        if (mapping is not null)
            return Inspect(table, mapping);

        var rejected = false;
        if (suggested is not null)
        {
            try { return Inspect(table, suggested); }
            catch (FormatException)
            {
                // A vendor can change timestamp representation without changing its headers.
                rejected = true;
            }
        }

        try
        {
            var detected = Inspect(table, null);
            detected.SavedMappingRejected = rejected;
            return detected;
        }
        catch (FormatException exception) when (allowManualSelection)
        {
            // The header is usable even if no clock can be inferred. Leave the
            // actual format unselected in the response; do not invent timestamps.
            var placeholder = new TimestampMapping(0, TimestampFormat.Iso8601);
            return new TimestampInspection(SyntheticDetection(table, placeholder, exception.Message),
                placeholder, [], string.Join(" ", new[] { "Choose the timestamp column and format. " + exception.Message }
                    .Concat(table.Issues)))
            {
                Units = table.Units,
                Metadata = table.Metadata,
                SavedMappingRejected = rejected,
                NeedsManualMapping = true
            };
        }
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

        if (applied.TimeColumnIndex is int time &&
            (time < 0 || time >= table.Headers.Count || time == applied.ColumnIndex ||
             table.Headers.Count < 3 || !TimestampMapping.SupportsSeparateTime(applied.Format)))
        {
            throw new FormatException("Separate date and time columns must be distinct, valid columns with a calendar date format and at least one telemetry channel.");
        }

        if (mapping is null && detection.Ambiguous &&
            (TimestampParser.IsCalendarFormat(detection.Format) ||
             TimestampParser.IsExcelFormat(detection.Format)))
        {
            return new TimestampInspection(detection, applied, [],
                string.Join(" ", new[] { detection.Note ?? "Choose the timestamp column and format." }
                    .Concat(table.Issues)))
            {
                Units = table.Units,
                Metadata = table.Metadata,
                NeedsManualMapping = true
            };
        }

        TimestampColumnDetector.Validate(table.Rows, applied);

        return new TimestampInspection(
            detection,
            applied,
            TimestampColumnDetector.BuildPreview(
                table.Rows,
                applied,
                recordNumbers: table.RecordNumbers),
            RecoveryNote(table, applied, mapping is not null && detection.Ambiguous &&
                (TimestampParser.IsCalendarFormat(detection.Format) || TimestampParser.IsExcelFormat(detection.Format))
                ? "Using the selected timestamp format; review the normalized preview."
                : detection.Note)) { Units = table.Units, Metadata = table.Metadata };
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
            note, mapping.TimeColumnIndex);
    }

    private static string? RecoveryNote(
        CsvTable table,
        TimestampMapping applied,
        string? detectionNote)
    {
        var notes = new List<string>();
        if (!string.IsNullOrWhiteSpace(detectionNote))
            notes.Add(detectionNote);

        notes.AddRange(table.Issues);
        var skipped = 0;
        for (var row = 0; row < table.Rows.Count; row++)
        {
            var raw = applied.Raw(table.Rows[row]);
            if (TimestampParser.TryParse(raw, applied.Format, out _, out _))
                continue;

            skipped++;
        }

        if (skipped > 0)
            notes.Add(CsvImportMessages.UnparseableTimestamps(skipped));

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

    public IReadOnlyList<string?> Units { get; init; } = [];
    public IReadOnlyList<RecordingMetadataValue> Metadata { get; init; } = [];
    public bool SavedMappingRejected { get; internal set; }
    public bool NeedsManualMapping { get; init; }
}
