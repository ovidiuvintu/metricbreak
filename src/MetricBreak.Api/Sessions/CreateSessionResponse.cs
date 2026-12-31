using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Sessions;

public sealed record CreateSessionResponse(
    Guid SessionId,
    Guid RecordingId,
    string RecordingName,
    long SampleCount,
    string Status,
    IReadOnlyList<string>? Warnings = null,
    IReadOnlyList<RecordingMetadataValue>? Metadata = null);
