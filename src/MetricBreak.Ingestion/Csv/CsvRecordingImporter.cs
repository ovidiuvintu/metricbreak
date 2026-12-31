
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
        IReadOnlyList<CsvChannelMapping>? channelMappings = null,
        string? expectedContentHash = null,
        long? expectedSizeInBytes = null)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(filePath);
        cancellationToken.ThrowIfCancellationRequested();

        using var stream = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.Read);
        var sourceSizeInBytes = stream.Length;

        if (expectedSizeInBytes is long expectedSize && sourceSizeInBytes != expectedSize)
            throw new RecordingIntegrityException("Archived recording size does not match the original recording.");
        if (expectedContentHash is not null)
        {
            if (expectedContentHash.Length != 64 || !expectedContentHash.All(Uri.IsHexDigit))
                throw new RecordingIntegrityException("Archived recording integrity cannot be verified: invalid or missing checksum.");
            if (!string.Equals(HashStream(stream, cancellationToken), expectedContentHash, StringComparison.OrdinalIgnoreCase))
                throw new RecordingIntegrityException("Archived recording SHA-256 checksum does not match the original recording.");
            stream.Position = 0;
        }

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
        var contentHash = HashStream(stream, cancellationToken);
        if (expectedContentHash is not null && !string.Equals(contentHash, expectedContentHash, StringComparison.OrdinalIgnoreCase))
            throw new RecordingIntegrityException("Archived recording changed during import.");
        if (stream.Length != sourceSizeInBytes)
            throw new RecordingIntegrityException("Recording size changed during import.");
        var source = new RecordingSource(Path.GetFileName(filePath), contentHash, sourceSizeInBytes);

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
            parsed.ImportIssues, parsed.ChannelMappings, parsed.Metadata);
    }
    private static string HashStream(Stream stream, CancellationToken cancellationToken)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        var buffer = new byte[81_920];
        int bytesRead;
        while ((bytesRead = stream.Read(buffer, 0, buffer.Length)) > 0)
        {
            cancellationToken.ThrowIfCancellationRequested();
            hash.AppendData(buffer, 0, bytesRead);
        }
        cancellationToken.ThrowIfCancellationRequested();
        return Convert.ToHexString(hash.GetHashAndReset());
    }
}
