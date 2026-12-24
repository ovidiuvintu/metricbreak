namespace MetricBreak.Api.Investigations;

public static class InvestigationSchema
{
    public const int CurrentVersion = 4;
    public const int UnmappedVersion = 3;

    public static bool IsSupported(ExportedInvestigation investigation) =>
        investigation.SchemaVersion == CurrentVersion ||
        (investigation.SchemaVersion == UnmappedVersion && investigation.Recording?.ChannelMappings is not { Count: > 0 });
}

public sealed record InvestigationMetadataSnapshot(
    string? Name,
    string? Description,
    Guid? ProjectId,
    DateTimeOffset LastOpenedAtUtc);

public sealed record InvestigationChartViewportSnapshot(
    long PageStart,
    double DataZoomStartPercent,
    double DataZoomEndPercent);

public sealed record InvestigationUiStateSnapshot(
    IReadOnlyList<string> SelectedChannelIds,
    IReadOnlyList<string> RightAxisChannelIds,
    InvestigationChartViewportSnapshot? ChartViewport,
    IReadOnlyList<string>? SelectedChannelNames = null,
    IReadOnlyList<string>? RightAxisChannelNames = null,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    string? Presentation = null);
