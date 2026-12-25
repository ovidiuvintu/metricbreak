using MetricBreak.Domain.Anomalies;
using System.Text.Json.Serialization;

namespace MetricBreak.Api.Sessions;

public sealed record AnomalyScanResponse(
    Guid RecordingId,
    string AlgorithmVersion,
    string Sensitivity,
    long SamplesAnalyzed,
    int NumericChannelsAnalyzed,
    IReadOnlyList<AnomalySuggestionResponse> Suggestions,
    long TotalSuggestionCount,
    double? MaximumSeverity,
    bool Truncated,
    long EligibleSuggestionCount,
    long OmittedSuggestionCount,
    IReadOnlyList<AnomalyTypeCountResponse> CountsByType,
    long RecordingLevelSuggestionCount,
    long ReturnedRecordingLevelSuggestionCount,
    long DetectedSuggestionCount,
    IReadOnlyList<AnomalyChannelTypeCountResponse> ChannelCountsByType,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] AnomalyEpisodeGroupingResponse? EpisodeGrouping = null,
    long SuppressedSuggestionCount = 0);

public sealed record AnomalyEpisodeGroupingResponse(
    string PolicyVersion, int ProcessingLimit, long EligibleFindingCount, int ProcessedFindingCount,
    long ProcessingOmittedFindingCount, int TotalEpisodeCount, int ReturnedEpisodeCount,
    int DisplayOmittedEpisodeCount, int ReturnedFindingCount, int DisplayOmittedFindingCount,
    IReadOnlyList<AnomalyEpisodeResponse> Episodes);

public sealed record AnomalyEpisodeResponse(
    string Id, long StartSequence, long EndSequence, long StartTimestampNanoseconds, long EndTimestampNanoseconds,
    double MaximumSeverity, IReadOnlyList<AnomalyEpisodeChannel> Channels, bool ContainsRecordingLevelFinding,
    int FindingCount, IReadOnlyList<AnomalySuggestionResponse> Findings);

public sealed record AnomalyChannelTypeCountResponse(string Type, long Count);

public sealed record AnomalyTypeCountResponse(string Type, long EligibleCount, long ReturnedCount);

public sealed record AnomalySuggestionResponse(
    string Id,
    string Scope,
    Guid? ChannelId,
    string? ChannelName,
    string Type,
    long StartSequence,
    long EndSequence,
    long TriggerSequence,
    long StartTimestampNanoseconds,
    long EndTimestampNanoseconds,
    long TriggerTimestampNanoseconds,
    double SeverityScore,
    double Confidence,
    string Summary,
    string EvidenceType,
    object Evidence,
    string? SuggestedBreakpointType,
    object? SuggestedBreakpoint);

public static class AnomalyScanResponseMapper
{
    public static AnomalyScanResponse Map(AnomalyScanResult result)
    {
        ArgumentNullException.ThrowIfNull(result);
        return new AnomalyScanResponse(
            result.RecordingId,
            result.AlgorithmVersion,
            result.Sensitivity.ToString(),
            result.SamplesAnalyzed,
            result.NumericChannelsAnalyzed,
            result.Suggestions.Select(MapSuggestion).ToArray(),
            result.TotalSuggestionCount,
            result.MaximumSeverity,
            result.Truncated,
            result.EligibleSuggestionCount,
            result.OmittedSuggestionCount,
            Enum.GetValues<AnomalyType>().Select(type => new AnomalyTypeCountResponse(type.ToString(),
                result.EligibleCountsByType[type], result.ReturnedCountsByType[type])).ToArray(),
            result.RecordingLevelSuggestionCount,
            result.ReturnedRecordingLevelSuggestionCount,
            result.DetectedSuggestionCount,
            Enum.GetValues<AnomalyType>().Select(type => new AnomalyChannelTypeCountResponse(type.ToString(),
                result.ChannelCountsByType[type])).ToArray(), MapGrouping(result.EpisodeGrouping),
            result.SuppressedSuggestionCount);
    }
    private static AnomalySuggestionResponse MapSuggestion(AnomalySuggestion suggestion) =>
        new AnomalySuggestionResponse(
                suggestion.Id,
                suggestion.Scope.ToString(),
                suggestion.ChannelId,
                suggestion.ChannelName,
                suggestion.AnomalyType.ToString(),
                suggestion.StartSequence,
                suggestion.EndSequence,
                suggestion.TriggerSequence,
                suggestion.StartTimestamp.UnixNanoseconds,
                suggestion.EndTimestamp.UnixNanoseconds,
                suggestion.TriggerTimestamp.UnixNanoseconds,
                suggestion.SeverityScore,
                suggestion.Confidence,
                suggestion.Summary,
                suggestion.Evidence?.GetType().Name ?? throw new InvalidOperationException("Scanner suggestions must include typed evidence."),
                suggestion.Evidence,
                suggestion.SuggestedBreakpoint?.GetType().Name,
                suggestion.SuggestedBreakpoint);

    private static AnomalyEpisodeGroupingResponse? MapGrouping(AnomalyEpisodeGroupingResult? grouping) =>
        grouping is null ? null : new(
            grouping.PolicyVersion, grouping.ProcessingLimit, grouping.EligibleFindingCount,
            grouping.ProcessedFindingCount, grouping.ProcessingOmittedFindingCount, grouping.TotalEpisodeCount,
            grouping.ReturnedEpisodeCount, grouping.DisplayOmittedEpisodeCount, grouping.ReturnedFindingCount,
            grouping.DisplayOmittedFindingCount,
            grouping.Episodes.Select(episode => new AnomalyEpisodeResponse(episode.Id, episode.StartSequence,
                episode.EndSequence, episode.StartTimestamp.UnixNanoseconds, episode.EndTimestamp.UnixNanoseconds,
                episode.MaximumSeverity, episode.Channels, episode.ContainsRecordingLevelFinding, episode.FindingCount,
                episode.Findings.Select(MapSuggestion).ToArray())).ToArray());
}
