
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
        CsvMissingValues? missingValues = null,
        IReadOnlyList<CsvChannelMapping>? channelMappings = null)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(filePath);
        cancellationToken.ThrowIfCancellationRequested();

        using var stream = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.Read);
        var sourceSizeInBytes = stream.Length;

        IndexedCsvTelemetryResult parsed;
        try
        {
            using var reader = CsvText.Open(stream, leaveOpen: true);
            parsed = new IndexedCsvTelemetryParser(missingValues, enforceRecordingLimits: true)
                .Parse(reader, mapping, cancellationToken, channelMappings);
        }
        catch (Exception exception)
        {
            CsvText.ThrowIfUnsupportedEncoding(exception);
            throw;
        }

        stream.Position = 0;
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        var buffer = new byte[81_920];
        int bytesRead;
        while ((bytesRead = stream.Read(buffer, 0, buffer.Length)) > 0)
        {
            cancellationToken.ThrowIfCancellationRequested();
            hash.AppendData(buffer, 0, bytesRead);
        }

        var source = new RecordingSource(
            Path.GetFileName(filePath),
            Convert.ToHexString(hash.GetHashAndReset()),
            sourceSizeInBytes);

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
            parsed.ImportIssues, parsed.ChannelMappings);
    }
}
