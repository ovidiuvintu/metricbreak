using System.Text.Json.Serialization;

namespace MetricBreak.Api.Investigations;

public sealed record InvestigationBookmarkSnapshot(
    Guid BookmarkId,
    long SampleSequence,
    long TimestampNanoseconds,
    string? Title,
    string? Annotation,
    DateTimeOffset CreatedAtUtc,
    DateTimeOffset ModifiedAtUtc,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    BookmarkChartSnapshot? Chart = null);

/// <summary>
/// The chart view frozen when the bookmark was created. Sample values stay
/// in the recording; this is only the window and the channel names.
/// </summary>
public sealed record BookmarkChartSnapshot(
    long WindowStart,
    int WindowCount,
    IReadOnlyList<string> ChannelNames,
    IReadOnlyList<string>? RightAxisNames = null,
    IReadOnlyList<BookmarkAxisPinSnapshot>? AxisPins = null);

public sealed record BookmarkAxisPinSnapshot(
    string ChannelName,
    string Side);