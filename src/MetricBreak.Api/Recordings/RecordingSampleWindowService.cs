using MetricBreak.Api.Sessions;
using MetricBreak.Api.Investigations;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Recordings;

public sealed record RecordingSampleChannelResponse(
    Guid ChannelId,
    string Name,
    string? Unit,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    MetricBreak.Domain.Calculations.CalculatedChannel? Calculation = null);

public sealed record RecordingSampleWindowResponse(
    Guid RecordingId,
    long Start,
    int Count,
    long TotalSamples,
    IReadOnlyList<RecordingSampleChannelResponse> Channels,
    IReadOnlyList<SampleRangeItemResponse> Samples)
{
    public IReadOnlyList<RecordingDiscontinuityResponse> Discontinuities { get; init; } = [];
}

public sealed class RecordingSampleWindowService
{
    private const int _maxCount = 5000;
    private const int _cacheLimit = 3;

    private readonly RecordingCatalogStore _catalog;
    private readonly CsvRecordingImporter _importer;
    private readonly object _gate = new();
    private readonly Dictionary<Guid, CachedRecording> _cache = new();

    public RecordingSampleWindowService(
        RecordingCatalogStore catalog,
        CsvRecordingImporter importer)
    {
        _catalog = catalog;
        _importer = importer;
    }

    internal void ClearCache()
    {
        lock (_gate)
            _cache.Clear();
    }

    public bool TryGetTimeline(
        Guid recordingId,
        out RecordingTimelineResponse? response,
        out string? error,
        out int statusCode)
    {
        response = null;
        lock (_gate)
        {
            if (!TryGetImported(recordingId, out var imported, out error, out statusCode) || imported is null)
                return false;

            var snapshot = RecordingTimelineMapping.ToSnapshot(imported.Timeline);
            response = new RecordingTimelineResponse(snapshot.Events, snapshot.Stages);
            return true;
        }
    }

    public bool TryRead(
        Guid recordingId,
        long start,
        int count,
        out RecordingSampleWindowResponse? response,
        out string? error,
        out int statusCode)
    {
        response = null;
        error = null;
        statusCode = StatusCodes.Status200OK;

        if (start < 0)
        {
            error = "Start must be non-negative.";
            statusCode = StatusCodes.Status400BadRequest;
            return false;
        }

        if (count < 1 || count > _maxCount)
        {
            error = $"Count must be between 1 and {_maxCount}.";
            statusCode = StatusCodes.Status400BadRequest;
            return false;
        }

        lock (_gate)
        {
            if (!TryGetImported(recordingId, out var imported, out error, out statusCode) ||
                imported is null)
            {
                return false;
            }

            var reader = imported.Reader;
            var totalSamples = reader.SampleCount;
            var available = start >= totalSamples
                ? 0L
                : Math.Min((long)count, totalSamples - start);
            var samples = new List<SampleRangeItemResponse>(checked((int)available));

            for (long offset = 0; offset < available; offset++)
            {
                var sample = reader.Read(start + offset);
                samples.Add(new SampleRangeItemResponse(
                    Sequence: sample.SequenceNumber,
                    TimestampNanoseconds: sample.Timestamp.UnixNanoseconds.ToString(
                        System.Globalization.CultureInfo.InvariantCulture),
                    Channels: sample.Values.ToDictionary(
                        pair => pair.Key,
                        pair => pair.Value))
                {
                    TypedChannels = TypedChannelResponseMapper.Map(sample),
                });
            }

            response = new RecordingSampleWindowResponse(
                recordingId,
                start,
                samples.Count,
                totalSamples,
                imported.Channels
                    .Select(channel => new RecordingSampleChannelResponse(
                        channel.Id,
                        channel.Name,
                        channel.Unit,
                        imported.CalculatedChannels.FirstOrDefault(c => c.Name == channel.Name)))
                    .ToArray(),
                samples)
            {
                Discontinuities = imported.Continuity.InRange(start, start + available)
                    .Select(RecordingDiscontinuityResponse.From).ToArray(),
            };
            return true;
        }
    }

    // The archive reader is immutable and supports concurrent reads. Reuse the
    // same verified interpretation as evidence windows, without allocating a
    // full recording of API response dictionaries for aggregate report metrics.
    internal bool TryGetForAudit(Guid recordingId, out ImportedCsvRecording? imported, out string? error)
    {
        lock (_gate)
            return TryGetImported(recordingId, out imported, out error, out _);
    }

    private bool TryGetImported(
        Guid recordingId,
        out ImportedCsvRecording? imported,
        out string? error,
        out int statusCode)
    {
        imported = null;
        error = null;
        statusCode = StatusCodes.Status200OK;

        if (!_catalog.TryGet(recordingId, out var entry) || entry is null)
        {
            error = "Recording was not found.";
            statusCode = StatusCodes.Status404NotFound;
            return false;
        }

        var contentHash = entry.SourceContentHash;

        if (string.IsNullOrWhiteSpace(contentHash))
        {
            error = "The archived recording does not have a valid content checksum.";
            statusCode = StatusCodes.Status409Conflict;
            return false;
        }

        if (_cache.TryGetValue(recordingId, out var cached) &&
            string.Equals(
                cached.ContentHash,
                contentHash,
                StringComparison.OrdinalIgnoreCase))
        {
            imported = cached.Imported;
            return true;
        }

        var archivePath = _catalog.GetArchiveFilePath(entry);

        if (!File.Exists(archivePath))
        {
            error = "Recording archive file is missing.";
            statusCode = StatusCodes.Status409Conflict;
            return false;
        }

        try
        {
            imported = _importer.Import(
                    archivePath,
                    entry.ReadTimestampMapping(),
                    recordingId: entry.RecordingId,
                    channelMappings: entry.ChannelMappings,
                    expectedContentHash: contentHash,
                    expectedSizeInBytes: entry.SourceSizeInBytes)
                .WithCalculatedChannels(entry.CalculatedChannels);
        }
        catch (RecordingIntegrityException exception)
        {
            error = exception.Message;
            statusCode = StatusCodes.Status409Conflict;
            return false;
        }
        catch (Exception exception) when (
            exception is ArgumentException
                or FormatException
                or InvalidDataException
                or IOException
                or UnauthorizedAccessException)
        {
            error = exception.Message;
            statusCode = StatusCodes.Status400BadRequest;
            return false;
        }

        if (!string.Equals(
                imported.Recording.Source.ContentHash,
                contentHash,
                StringComparison.OrdinalIgnoreCase)
            || imported.Recording.Source.SizeInBytes != entry.SourceSizeInBytes)
        {
            imported = null;
            error = "Archived recording content does not match catalog metadata.";
            statusCode = StatusCodes.Status409Conflict;
            return false;
        }

        _cache[recordingId] = new CachedRecording(contentHash, imported);

        while (_cache.Count > _cacheLimit)
        {
            var oldest = _cache.Keys.First(id => id != recordingId);
            _cache.Remove(oldest);
        }

        return true;
    }

    private sealed record CachedRecording(string ContentHash, ImportedCsvRecording Imported);
}
