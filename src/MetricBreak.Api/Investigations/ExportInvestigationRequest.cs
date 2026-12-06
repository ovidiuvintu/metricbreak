namespace MetricBreak.Api.Investigations;

public sealed record ExportBookmarkSnapshot(
    Guid BookmarkId,
    long SampleSequence,
    long TimestampNanoseconds,
    string? Title,
    string? Annotation,
    BookmarkChartSnapshot? Chart = null);

public sealed record ExportInvestigationRequest(
    Guid? InvestigationId = null,
    string? Name = null,
    string? Description = null,
    Guid? ProjectId = null,
    InvestigationUiStateSnapshot? UiState = null,
    InvestigationHitSnapshot? BreakpointHit = null,
    IReadOnlyList<ExportBookmarkSnapshot>? Bookmarks = null,
    IReadOnlyList<Guid>? DeletedBookmarkIds = null);