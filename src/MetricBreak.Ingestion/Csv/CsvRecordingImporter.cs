
using System.Security.Cryptography;
using MetricBreak.Domain.Recordings;

namespace MetricBreak.Ingestion.Csv;

public sealed class CsvRecordingImporter
{
    public ImportedCsvRecording Import(string filePath) =>
        Import(filePath, mapping: null);

    public ImportedCsvRecording Import(
        string filePath,
        TimestampMapping? mapping,
        Guid? recordingId = null,
        CancellationToken cancellationToken = default,
        CsvMissingValues? missingValues = null)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(filePath);
        cancellationToken.ThrowIfCancellationRequested();

        // Read the original file bytes once.
        // Preserve the exact source identity.
        var bytes = File.ReadAllBytes(filePath);

        var contentHash = Convert.ToHexString(
            SHA256.HashData(bytes));

        var source = new RecordingSource(
            Path.GetFileName(filePath),
            contentHash,
            bytes.LongLength);

        // Parse directly into indexed telemetry samples.
        // No intermediate GUID-keyed dictionaries.
        using var stream = new MemoryStream(
            bytes,
            writable: false);

        using var reader = CsvText.Open(stream);

        IndexedCsvTelemetryResult parsed;
        try
        {
            parsed = new IndexedCsvTelemetryParser(missingValues)
                .Parse(reader, mapping, cancellationToken);
        }
        catch (Exception exception)
        {
            CsvText.ThrowIfUnsupportedEncoding(exception);
            throw;
        }

        var resolvedRecordingId = recordingId is Guid stableId && stableId != Guid.Empty
            ? stableId
            : Guid.NewGuid();

        var recording = new Recording(
            resolvedRecordingId,
            Path.GetFileNameWithoutExtension(filePath),
            source,
            DateTimeOffset.UtcNow);

        var telemetryReader = new IndexedTelemetryReader(
            resolvedRecordingId,
            parsed.Samples);

        return new ImportedCsvRecording(
            recording,
            parsed.Channels,
            telemetryReader,
            parsed.TimestampOrigin,
            parsed.Timeline,
            parsed.TimestampMapping,
            parsed.ImportIssues);
    }
}
