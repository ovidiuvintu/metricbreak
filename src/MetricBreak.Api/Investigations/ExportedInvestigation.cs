using System.Text.Json.Serialization;

namespace MetricBreak.Api.Investigations;

public sealed record ExportedInvestigation(
    int SchemaVersion,
    Guid InvestigationId,
    DateTimeOffset ExportedAtUtc,
    RecordingExportSnapshot Recording,
    SessionExportSnapshot Session,
    IReadOnlyList<BreakpointExportSnapshot> Breakpoints,
    IReadOnlyList<InvestigationBookmarkSnapshot>? Bookmarks = null,
    InvestigationMetadataSnapshot? Metadata = null,
    InvestigationUiStateSnapshot? UiState = null,
    RecordingTimelineSnapshot? Timeline = null);

public sealed record RecordingExportSnapshot(
    string SourceName,
    string SourceContentHash,
    long SourceSizeInBytes,
    string RecordingName,
    long SampleCount,
    [property: JsonRequired] Guid RecordingId,
    TimestampMappingSnapshot? TimestampMapping = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    IReadOnlyList<MetricBreak.Domain.Calculations.CalculatedChannel>? CalculatedChannels = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    IReadOnlyList<MetricBreak.Ingestion.Csv.CsvChannelMapping>? ChannelMappings = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    IReadOnlyList<MetricBreak.Ingestion.Csv.RecordingMetadataValue>? Metadata = null);

/// <summary>
/// The timestamp column and format used when this recording was imported.
/// Reopening replays that choice instead of detecting it again.
/// </summary>
public sealed record TimestampMappingSnapshot(
    int ColumnIndex,
    string Format,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    int? TimeColumnIndex = null);

public sealed record SessionExportSnapshot(
    long SequenceNumber,
    string ExecutionState,
    string PauseReason,
    InvestigationHitSnapshot? BreakpointHit = null);

/// <summary>
/// The breakpoint stop this investigation is about. The replay cursor may
/// have moved backward from this sample while the finding was inspected.
/// </summary>
public sealed record InvestigationHitSnapshot(
    long SequenceNumber,
    Guid? BreakpointId,
    string? Label);

public sealed record BreakpointExportSnapshot(
    Guid BreakpointId,
    string ChannelName,
    string Operator,
    double Threshold,
    bool IsEnabled,
    MetricBreak.Domain.Breakpoints.StatefulBreakpointOptions? Stateful = null,
    string? Value = null,
    IReadOnlyList<BreakpointConditionExportSnapshot>? Conditions = null);

public sealed record BreakpointConditionExportSnapshot(
    string ChannelName,
    string Operator,
    double Threshold,
    string? Value = null,
    MetricBreak.Domain.Breakpoints.StatefulBreakpointOptions? Stateful = null);
