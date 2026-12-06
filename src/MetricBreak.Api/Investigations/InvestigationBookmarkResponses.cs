using System.Text.Json.Serialization;

namespace MetricBreak.Api.Investigations;

public sealed record InvestigationBookmarksResponse(
    IReadOnlyList<InvestigationBookmarkItemResponse> Bookmarks);

public sealed record InvestigationBookmarkItemResponse(
    Guid BookmarkId,
    Guid InvestigationId,
    long SampleSequence,
    long TimestampNanoseconds,
    string? Title,
    string? Annotation,
    DateTimeOffset CreatedAtUtc,
    DateTimeOffset ModifiedAtUtc,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    BookmarkChartSnapshot? Chart = null);

public sealed record CreateInvestigationBookmarkRequest(
    long SampleSequence,
    long TimestampNanoseconds,
    string? Title,
    string? Annotation,
    BookmarkChartSnapshot? Chart = null);

public sealed record UpdateInvestigationBookmarkRequest(
    string? Title,
    string? Annotation);