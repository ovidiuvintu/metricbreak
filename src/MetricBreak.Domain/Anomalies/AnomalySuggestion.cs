using MetricBreak.Domain.Breakpoints;
using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Anomalies;

public enum AnomalyType
{
    Spike = 0,
    Flatline = 1,
    StepChange = 2,
    Dropout = 3,
}

public enum AnomalyScope
{
    Channel = 0,
    Recording = 1,
}

/// <summary>Confidence expresses heuristic evidence strength, not the probability of equipment failure.</summary>
public sealed class AnomalySuggestion
{
    public AnomalySuggestion(
        Guid recordingId, string algorithmVersion, AnomalySensitivity sensitivity,
        AnomalyScope scope, Guid? channelId, string? channelName, AnomalyType anomalyType,
        long startSequence, long endSequence, long triggerSequence,
        TelemetryTimestamp startTimestamp, TelemetryTimestamp endTimestamp, TelemetryTimestamp triggerTimestamp,
        double severityScore, double confidence, string summary,
        BreakpointCondition? suggestedBreakpointDefinition = null)
    {
        Id = AnomalySuggestionIdentity.Create(recordingId, algorithmVersion, sensitivity, scope,
            channelId, anomalyType, startSequence, endSequence, triggerSequence);
        if (scope == AnomalyScope.Channel && string.IsNullOrWhiteSpace(channelName))
            throw new ArgumentException("A channel name is required for a channel anomaly.", nameof(channelName));
        if (scope == AnomalyScope.Recording && channelName is not null)
            throw new ArgumentException("Recording anomalies cannot have a channel name.", nameof(channelName));
        if (!double.IsFinite(severityScore) || severityScore < 0 || severityScore > 1)
            throw new ArgumentOutOfRangeException(nameof(severityScore));
        if (!double.IsFinite(confidence) || confidence < 0 || confidence > 1)
            throw new ArgumentOutOfRangeException(nameof(confidence));
        if (string.IsNullOrWhiteSpace(summary))
            throw new ArgumentException("A summary is required.", nameof(summary));
        if (suggestedBreakpointDefinition is not null &&
            (scope != AnomalyScope.Channel || suggestedBreakpointDefinition.ChannelId != channelId))
            throw new ArgumentException("The breakpoint condition must refer to the anomaly's channel.", nameof(suggestedBreakpointDefinition));

        Scope = scope;
        ChannelId = channelId;
        ChannelName = channelName;
        AnomalyType = anomalyType;
        StartSequence = startSequence;
        EndSequence = endSequence;
        TriggerSequence = triggerSequence;
        StartTimestamp = startTimestamp;
        EndTimestamp = endTimestamp;
        TriggerTimestamp = triggerTimestamp;
        SeverityScore = severityScore;
        Confidence = confidence;
        Summary = summary;
        SuggestedBreakpointDefinition = suggestedBreakpointDefinition;
    }

    public string Id { get; }
    public AnomalyScope Scope { get; }
    public Guid? ChannelId { get; }
    public string? ChannelName { get; }
    public AnomalyType AnomalyType { get; }
    public long StartSequence { get; }
    public long EndSequence { get; }
    public long TriggerSequence { get; }
    public TelemetryTimestamp StartTimestamp { get; }
    public TelemetryTimestamp EndTimestamp { get; }
    public TelemetryTimestamp TriggerTimestamp { get; }
    public double SeverityScore { get; }
    public double Confidence { get; }
    public string Summary { get; }
    public BreakpointCondition? SuggestedBreakpointDefinition { get; }
}
