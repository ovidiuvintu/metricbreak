using System.Globalization;
using MetricBreak.Domain.Recordings;

namespace MetricBreak.Ingestion.Csv;

public sealed class IndexedCsvTelemetryParser
{
    private readonly CsvMissingValues _missing;
    private readonly bool _enforceRecordingLimits;

    public IndexedCsvTelemetryParser(CsvMissingValues? missingValues = null)
        : this(missingValues, enforceRecordingLimits: false)
    {
    }

    internal IndexedCsvTelemetryParser(CsvMissingValues? missingValues, bool enforceRecordingLimits)
    {
        _missing = missingValues ?? CsvMissingValues.Default;
        _enforceRecordingLimits = enforceRecordingLimits;
    }

    public IndexedCsvTelemetryResult Parse(TextReader reader) =>
        Parse(reader, mapping: null);

    public IndexedCsvTelemetryResult Parse(
        TextReader reader,
        TimestampMapping? mapping,
        CancellationToken cancellationToken = default,
        IReadOnlyList<CsvChannelMapping>? channelMappings = null)
    {
        ArgumentNullException.ThrowIfNull(reader);

        var table = CsvTable.Read(reader, cancellationToken, _enforceRecordingLimits);
        var inspection = CsvTimestampInspector.Inspect(table, mapping);
        if (mapping is null && inspection.Detection.Ambiguous)
        {
            throw new FormatException(
                "Timestamp mapping is ambiguous. Choose a timestamp column and format.");
        }

        var applied = inspection.Applied;
        if (TimestampParser.TryParse(
                applied.Raw(table.Headers),
                applied.Format,
                out _,
                out _))
        {
            throw new FormatException(CsvImportMessages.MissingHeader);
        }

        var channelIndexes = Enumerable.Range(0, table.Headers.Count)
            .Where(index => !applied.IsClockColumn(index))
            .ToArray();

        if (channelIndexes.Length == 0)
        {
            throw new FormatException(
                "CSV must contain a timestamp column and at least one telemetry channel.");
        }

        if (_enforceRecordingLimits && channelIndexes.Length > RecordingLimits.MaximumChannels)
            throw new FormatException($"{RecordingLimits.Description} This CSV has too many channels.");

        CsvChannelMappings.Validate(table.Headers, table.Units, applied.ColumnIndex, channelMappings, applied.TimeColumnIndex);
        var mappingsBySource = (channelMappings ?? []).ToDictionary(item => item.SourceName, StringComparer.Ordinal);
        var mappings = channelIndexes.Select(index => mappingsBySource.GetValueOrDefault(table.Headers[index])).ToArray();
        var conversions = mappings.Select(item => item is null ? (Scale: 1d, Offset: 0d) : CsvChannelMappings.ConversionFor(item)).ToArray();
        var names = channelIndexes
            .Select((index, i) => mappings[i]?.Name ?? table.Headers[index])
            .ToArray();

        var issues = new List<string>(table.Issues);
        var omittedIssues = 0;
        var stamped = new List<(TelemetryTimestamp Timestamp, string[] Values)>(table.Rows.Count);
        var timestampSkips = 0;
        TimestampParseFailure? onlyFailure = null;
        var mixedFailures = false;
        for (var rowIndex = 0; rowIndex < table.Rows.Count; rowIndex++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var row = table.Rows[rowIndex];
            if (!TimestampParser.TryParse(
                    applied.Raw(row),
                    applied.Format,
                    out var timestamp,
                    out var failure))
            {
                timestampSkips++;
                if (onlyFailure is null)
                    onlyFailure = failure;
                else if (onlyFailure != failure)
                    mixedFailures = true;
                continue;
            }

            var values = new string[channelIndexes.Length];
            for (var i = 0; i < channelIndexes.Length; i++)
                values[i] = row[channelIndexes[i]];

            stamped.Add((timestamp, values));
        }

        if (timestampSkips > 0)
            issues.Add(CsvImportMessages.UnparseableTimestamps(timestampSkips));

        if (stamped.Count == 0)
        {
            throw new FormatException(
                timestampSkips > 0
                    ? CsvImportMessages.RejectedTimestamps(
                        timestampSkips,
                        mixedFailures ? null : onlyFailure,
                        applied.Format) + " No rows were imported."
                    : issues.FirstOrDefault() ?? CsvImportMessages.NoRowsImported());
        }

        var types = new ChannelValueType[names.Length];
        for (var column = 0; column < names.Length; column++)
        {
            var measured = stamped
                .Select(row => row.Values[column])
                .Where(value => !_missing.IsTextMissing(value))
                .ToArray();

            if (measured.Length == 0)
            {
                // A disconnected/optional channel must not prevent inspection of
                // the other channels. Keep its index and its missing values.
                types[column] = ChannelValueType.Numeric;
                AddIssue(issues, ref omittedIssues,
                    $"Channel '{names[column]}' has no measurements. It was retained as an empty numeric channel.");
            }
            else if ((measured.Any(IsFiniteNumeric) ||
                      CsvChannelMappings.IsMeasurementUnit(UnitFor(table, channelIndexes[column]))) &&
                measured.All(value => IsFiniteNumeric(value) || _missing.IsNumericQualityToken(value)))
                types[column] = ChannelValueType.Numeric;
            else if (measured.All(IsBoolean))
                types[column] = ChannelValueType.Boolean;
            else
                types[column] = ChannelValueType.Categorical;

            var numericChannel = types[column] == ChannelValueType.Numeric;
            if (!numericChannel && mappings[column] is { } mapped && CsvChannelMappings.ChangesUnit(mapped))
                throw new ArgumentException($"Unit mapping requires a numeric channel: '{mapped.SourceName}'.");
            var example = stamped
                .Select(row => row.Values[column])
                .FirstOrDefault(value => _missing.IsReportedMissing(value, numericChannel));
            if (example is not null)
            {
                AddIssue(
                    issues,
                    ref omittedIssues,
                    $"Channel '{names[column]}' contains missing-data tokens such as '{example.Trim()}'. Those cells were left empty.");
            }
        }

        var channels = names.Select((name, i) =>
            new ChannelDefinition(
                Guid.NewGuid(),
                name,
                mappings[i] is { } mapped ? mapped.Unit : UnitFor(table, channelIndexes[i]),
                types[i])).ToArray();
        var channelIndex = new ChannelIndex(channels.Select(channel => channel.Id));
        var samples = new List<TelemetrySample>(stamped.Count);

        foreach (var row in stamped)
        {
            var values = new ChannelValue?[channels.Length];
            for (var column = 0; column < channels.Length; column++)
            {
                var raw = row.Values[column];
                if (_missing.IsTextMissing(raw))
                    continue;

                if (types[column] == ChannelValueType.Numeric &&
                    (_missing.IsNumericSentinel(raw) || _missing.IsNumericQualityToken(raw)))
                {
                    continue;
                }

                values[column] = types[column] switch
                {
                    ChannelValueType.Numeric => new ChannelValue.Numeric(
                        ConvertNumeric(raw, conversions[column], names[column])),
                    ChannelValueType.Boolean => new ChannelValue.Boolean(
                        bool.Parse(raw)),
                    ChannelValueType.Categorical => new ChannelValue.Categorical(raw),
                    _ => throw new InvalidOperationException("Unsupported channel type.")
                };
            }

            samples.Add(TelemetrySample.FromIndexedTypedValues(
                samples.Count, row.Timestamp, channelIndex, values));
        }

        var timeline = table.ReadTimeline(applied.Format, samples, cancellationToken);

        if (omittedIssues > 0)
            issues.Add($"{omittedIssues} more CSV problems were found.");

        return new IndexedCsvTelemetryResult(
            channels,
            samples,
            applied.Origin,
            timeline,
            applied,
            issues,
            channelMappings,
            table.Metadata);
    }

    private static double ConvertNumeric(string raw, (double Scale, double Offset) conversion, string name)
    {
        var value = double.Parse(raw, NumberStyles.Float, CultureInfo.InvariantCulture);
        if (conversion == (1d, 0d)) return value;
        var converted = value * conversion.Scale + conversion.Offset;
        if (!double.IsFinite(converted))
            throw new FormatException($"Unit conversion produced a non-finite value for '{name}'.");
        return converted;
    }

    private static string? UnitFor(CsvTable table, int headerIndex)
    {
        if (headerIndex < 0 || headerIndex >= table.Units.Count)
            return null;

        var unit = table.Units[headerIndex];
        return string.IsNullOrWhiteSpace(unit) ? null : unit;
    }

    private static void AddIssue(
        List<string> issues,
        ref int omittedIssues,
        string message)
    {
        if (issues.Count < 32)
            issues.Add(message);
        else
            omittedIssues++;
    }

    private static bool IsFiniteNumeric(string value) =>
        double.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture,
            out var number) && double.IsFinite(number);

    private static bool IsBoolean(string value) =>
        bool.TryParse(value, out _);

}
