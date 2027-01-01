using System.Text.Json;
using MetricBreak.Api.Persistence;
using MetricBreak.Domain.Calculations;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Recordings;

public sealed class RecordingCatalogStore
{
    private const int _catalogSchemaVersion = 1;

    private static readonly JsonSerializerOptions _jsonOptions =
        new() { WriteIndented = true };

    private readonly string _catalogPath;
    private readonly string _archiveDirectory;

    public RecordingCatalogStore(
        string? catalogPath = null,
        string? archiveDirectory = null)
    {
        var root = LocalDataDirectory.Root();

        _catalogPath = Path.GetFullPath(
            catalogPath ?? Path.Combine(root, "recordings-catalog.json"));

        _archiveDirectory = Path.GetFullPath(
            archiveDirectory ?? Path.Combine(root, "recordings"));
    }

    public IReadOnlyList<RecordingCatalogItemResponse> List() => ListCore(verified: false);

    // Assignment reviews must not confuse a corrupt catalog with an empty one.
    internal IReadOnlyList<RecordingCatalogItemResponse> ListVerified() => ListCore(verified: true);

    private IReadOnlyList<RecordingCatalogItemResponse> ListCore(bool verified)
    {
        var document = LoadCatalog(verified);
        return document.Recordings
            .OrderByDescending(item => item.ImportedAtUtc)
            .Select(ToResponse)
            .ToArray();
    }

    public bool TryGet(
        Guid recordingId,
        out RecordingCatalogEntry? entry) => TryGetCore(recordingId, out entry, verified: false);

    internal bool TryGetVerified(Guid recordingId, out RecordingCatalogEntry? entry) =>
        TryGetCore(recordingId, out entry, verified: true);

    private bool TryGetCore(Guid recordingId, out RecordingCatalogEntry? entry, bool verified)
    {
        entry = null;
        if (recordingId == Guid.Empty)
            return false;

        var document = LoadCatalog(verified);
        entry = document.Recordings.FirstOrDefault(
            item => item.RecordingId == recordingId);

        return entry is not null;
    }

    public bool TryFindBySource(
        string contentHash,
        long sizeInBytes,
        out RecordingCatalogEntry? entry,
        Func<RecordingCatalogEntry, bool>? predicate = null)
    {
        entry = null;

        if (string.IsNullOrWhiteSpace(contentHash))
            return false;

        var document = LoadCatalog();
        entry = document.Recordings.FirstOrDefault(item =>
            string.Equals(
                item.SourceContentHash,
                contentHash,
                StringComparison.OrdinalIgnoreCase) &&
            item.SourceSizeInBytes == sizeInBytes && (predicate is null || predicate(item)));

        return entry is not null;
    }

    public void RegisterImportedRecording(
        ImportedCsvRecording imported,
        string sourceFilePath)
    {
        ArgumentNullException.ThrowIfNull(imported);
        ArgumentException.ThrowIfNullOrWhiteSpace(sourceFilePath);

        Directory.CreateDirectory(_archiveDirectory);

        var recording = imported.Recording;
        var archiveFileName = $"{recording.Id:N}.csv";
        var archivePath = Path.Combine(_archiveDirectory, archiveFileName);

        if (!File.Exists(archivePath))
        {
            File.Copy(sourceFilePath, archivePath, overwrite: false);
        }

        var document = LoadCatalog();
        var entries = document.Recordings
            .Where(item => item.RecordingId != recording.Id)
            .ToList();

        var timestampMapping = imported.TimestampMapping;
        entries.Add(new RecordingCatalogEntry(
            recording.Id,
            recording.Name,
            recording.Source.Name,
            recording.Source.ContentHash,
            recording.Source.SizeInBytes,
            imported.Reader.SampleCount,
            archiveFileName.Replace('\\', '/'),
            DateTimeOffset.UtcNow,
            timestampMapping?.ColumnIndex,
            timestampMapping?.Format.ToString(),
            imported.CalculatedChannels.Count == 0 ? null : imported.CalculatedChannels,
            imported.ChannelMappings.Count == 0 ? null : imported.ChannelMappings,
            imported.Metadata, timestampMapping?.TimeColumnIndex));

        SaveCatalog(new RecordingCatalogDocument(_catalogSchemaVersion, entries));
    }

    internal void DeleteAll()
    {
        foreach (var path in Workspaces.ManagedWorkspaceFiles.List(
            _archiveDirectory, "*.csv", Workspaces.ManagedWorkspaceFiles.IsId))
            Workspaces.ManagedWorkspaceFiles.Delete(path);

        Workspaces.ManagedWorkspaceFiles.Delete(_catalogPath);
    }

    public string GetArchiveFilePath(RecordingCatalogEntry entry)
    {
        return Path.Combine(_archiveDirectory, entry.ArchiveFileName);
    }

    private RecordingCatalogItemResponse ToResponse(RecordingCatalogEntry entry) =>
        new(
            entry.RecordingId,
            entry.Name,
            entry.SourceName,
            entry.SourceContentHash,
            entry.SourceSizeInBytes,
            entry.SampleCount,
            entry.ImportedAtUtc, Metadata: entry.Metadata);

    private RecordingCatalogDocument LoadCatalog(bool verified = false)
    {
        if (!verified && !File.Exists(_catalogPath))
            return new RecordingCatalogDocument(_catalogSchemaVersion, []);

        try
        {
            var json = File.ReadAllText(_catalogPath);
            var document = JsonSerializer.Deserialize<RecordingCatalogDocument>(
                json,
                _jsonOptions);

            if (verified && (document is null || document.SchemaVersion != _catalogSchemaVersion ||
                document.Recordings is null || document.Recordings.Any(item => item is null || item.RecordingId == Guid.Empty) ||
                document.Recordings.Select(item => item.RecordingId).Distinct().Count() != document.Recordings.Count))
                throw new InvalidDataException("Recording catalog could not be verified.");

            if (document is null)
                return new RecordingCatalogDocument(_catalogSchemaVersion, []);

            return document with
            {
                Recordings = document.Recordings ?? []
            };
        }
        catch (Exception exception) when (verified && (exception is FileNotFoundException or DirectoryNotFoundException))
        {
            return new RecordingCatalogDocument(_catalogSchemaVersion, []);
        }
        catch when (!verified)
        {
            return new RecordingCatalogDocument(_catalogSchemaVersion, []);
        }
    }

    private void SaveCatalog(RecordingCatalogDocument document)
    {
        var json = JsonSerializer.Serialize(document, _jsonOptions);
        AtomicJsonFile.Write(_catalogPath, json);
    }

    private sealed record RecordingCatalogDocument(
        int SchemaVersion,
        IReadOnlyList<RecordingCatalogEntry> Recordings);

    public sealed record RecordingCatalogEntry(
        Guid RecordingId,
        string Name,
        string SourceName,
        string SourceContentHash,
        long SourceSizeInBytes,
        long SampleCount,
        string ArchiveFileName,
        DateTimeOffset ImportedAtUtc,
        int? TimestampColumnIndex = null,
        string? TimestampFormat = null,
        IReadOnlyList<CalculatedChannel>? CalculatedChannels = null,
        IReadOnlyList<CsvChannelMapping>? ChannelMappings = null,
        IReadOnlyList<RecordingMetadataValue>? Metadata = null,
        int? TimestampTimeColumnIndex = null)
    {
        public TimestampMapping? ReadTimestampMapping()
        {
            if (TimestampColumnIndex is not int column || column < 0 ||
                string.IsNullOrWhiteSpace(TimestampFormat))
            {
                return null;
            }

            if (!Enum.TryParse<TimestampFormat>(TimestampFormat, ignoreCase: true, out var format) ||
                !Enum.IsDefined(format))
            {
                return null;
            }

            return new TimestampMapping(column, format, TimestampTimeColumnIndex);
        }
    }
}
