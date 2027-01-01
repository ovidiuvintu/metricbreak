using MetricBreak.Api.CsvMappings;
using MetricBreak.Api.Workspaces;

namespace MetricBreak.Api.Sessions;

public sealed record TimestampPreviewResponse(
    IReadOnlyList<TimestampColumnResponse> Columns,
    int SuggestedColumnIndex,
    string SuggestedColumnName,
    string SuggestedFormat,
    bool Ambiguous,
    int AppliedColumnIndex,
    string AppliedFormat,
    string? TimestampOrigin,
    IReadOnlyList<TimestampPreviewRowResponse> Preview,
    string? Note,
    CsvMappingProfile? SavedMapping = null,
    bool SavedMappingRejected = false,
    string? MappingWarning = null,
    IReadOnlyList<MetricBreak.Ingestion.Csv.RecordingMetadataValue>? Metadata = null,
    WellMatchResult? WellMatch = null,
    int? SuggestedTimeColumnIndex = null,
    int? AppliedTimeColumnIndex = null);

public sealed record TimestampColumnResponse(
    int Index,
    string Name,
    string? Unit = null);

public sealed record TimestampPreviewRowResponse(
    long SampleIndex,
    string Raw,
    string Normalized);
