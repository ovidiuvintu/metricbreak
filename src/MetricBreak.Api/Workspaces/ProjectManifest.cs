namespace MetricBreak.Api.Workspaces;

public sealed record ProjectManifest(
    int SchemaVersion,
    Guid ProjectId,
    string ProjectName,
    DateTimeOffset CreatedAtUtc,
    DateTimeOffset UpdatedAtUtc,
    IReadOnlyList<ProjectInvestigationIndexItem> Investigations,
    IReadOnlyList<ProjectRecordingIndexItem> Recordings,
    string? WellApiUwi = null);

public sealed record ProjectRecordingIndexItem(
    Guid RecordingId,
    string RelativePath,
    string SourceName,
    string SourceContentHash,
    long SourceSizeInBytes,
    DateTimeOffset ArchivedAtUtc,
    MetricBreak.Api.Investigations.RecordingExportSnapshot? Recording = null,
    TreatmentMetadataRecord? TreatmentMetadata = null);

public sealed record TreatmentMetadataRecord(
    string TreatmentName,
    string? StageNumber,
    string? WellName,
    string? ApiUwi,
    string DetectionSource,
    bool WellConflictConfirmed,
    string SourceContentHash,
    long SourceSizeInBytes,
    DateTimeOffset ConfirmedAtUtc, string? DetectedWellName = null, string? DetectedApiUwi = null, string? OverrideReason = null, string? IdentityStatus = null);

public sealed record ProjectInvestigationIndexItem(
    Guid InvestigationId,
    string RelativePath,
    string RecordingName,
    string SourceContentHash,
    long SourceSizeInBytes,
    DateTimeOffset ExportedAtUtc,
    Guid? RecordingId = null);
