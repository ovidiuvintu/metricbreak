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
        : this(recordingId, algorithmVersion, sensitivity, scope, channelId, channelName, anomalyType,
            startSequence, endSequence, triggerSequence, startTimestamp, endTimestamp, triggerTimestamp,
            severityScore, confidence, summary, suggestedBreakpointDefinition, null, null)
    {
    }

    public static AnomalySuggestion CreateWithEvidence(
        Guid recordingId, string algorithmVersion, AnomalySensitivity sensitivity,
        AnomalyScope scope, Guid? channelId, string? channelName, AnomalyType anomalyType,
        long startSequence, long endSequence, long triggerSequence,
        TelemetryTimestamp startTimestamp, TelemetryTimestamp endTimestamp, TelemetryTimestamp triggerTimestamp,
        double severityScore, double confidence, string summary, IAnomalyEvidence evidence,
        IBreakpoint? suggestedBreakpoint = null)
    {
        ArgumentNullException.ThrowIfNull(evidence);
        return new AnomalySuggestion(recordingId, algorithmVersion, sensitivity, scope, channelId, channelName,
            anomalyType, startSequence, endSequence, triggerSequence, startTimestamp, endTimestamp, triggerTimestamp,
            severityScore, confidence, summary, null, suggestedBreakpoint, evidence);
    }

    private AnomalySuggestion(
        Guid recordingId, string algorithmVersion, AnomalySensitivity sensitivity,
        AnomalyScope scope, Guid? channelId, string? channelName, AnomalyType anomalyType,
        long startSequence, long endSequence, long triggerSequence,
        TelemetryTimestamp startTimestamp, TelemetryTimestamp endTimestamp, TelemetryTimestamp triggerTimestamp,
        double severityScore, double confidence, string summary,
        BreakpointCondition? suggestedBreakpointDefinition, IBreakpoint? suggestedBreakpoint, IAnomalyEvidence? evidence)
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
        if (evidence is not null && !EvidenceMatches(evidence, scope, channelId, anomalyType,
                startSequence, endSequence, triggerSequence, startTimestamp, endTimestamp, triggerTimestamp))
            throw new ArgumentException("Structured evidence must match the suggestion type, scope, and boundaries.", nameof(evidence));
        if (suggestedBreakpointDefinition is not null &&
            (scope != AnomalyScope.Channel || suggestedBreakpointDefinition.ChannelId != channelId))
            throw new ArgumentException("The breakpoint condition must refer to the anomaly's channel.", nameof(suggestedBreakpointDefinition));
        if (suggestedBreakpoint is ConditionalBreakpoint conditional &&
            (scope != AnomalyScope.Channel || conditional.ChannelId != channelId))
            throw new ArgumentException("The breakpoint condition must refer to the anomaly's channel.", nameof(suggestedBreakpoint));
        if (suggestedBreakpoint is MissingDataBreakpoint missing &&
            (scope == AnomalyScope.Channel && missing.ChannelId != channelId ||
             scope == AnomalyScope.Recording && missing.ChannelId is not null))
            throw new ArgumentException("The missing-data breakpoint scope must match the anomaly.", nameof(suggestedBreakpoint));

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
        SuggestedBreakpoint = suggestedBreakpoint;
        Evidence = evidence;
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
    public IBreakpoint? SuggestedBreakpoint { get; }
    public IAnomalyEvidence? Evidence { get; }

    private static bool EvidenceMatches(IAnomalyEvidence evidence, AnomalyScope scope, Guid? channelId,
        AnomalyType anomalyType, long startSequence, long endSequence, long triggerSequence,
        TelemetryTimestamp startTimestamp, TelemetryTimestamp endTimestamp, TelemetryTimestamp triggerTimestamp) =>
        evidence switch
        {
            SpikeEvidence spike => anomalyType == AnomalyType.Spike && scope == AnomalyScope.Channel &&
                channelId == spike.ChannelId && startSequence == spike.StartSequence && endSequence == spike.EndSequence &&
                triggerSequence == spike.PeakSequence && startTimestamp == spike.StartTimestamp &&
                endTimestamp == spike.EndTimestamp && triggerTimestamp == spike.PeakTimestamp,
            FlatlineEvidence flatline => anomalyType == AnomalyType.Flatline && scope == AnomalyScope.Channel &&
                channelId == flatline.ChannelId && startSequence == flatline.StartSequence && endSequence == flatline.EndSequence &&
                triggerSequence == flatline.TriggerSequence && startTimestamp == flatline.StartTimestamp &&
                endTimestamp == flatline.EndTimestamp && triggerTimestamp == flatline.TriggerTimestamp,
            StepChangeEvidence step => anomalyType == AnomalyType.StepChange && scope == AnomalyScope.Channel &&
                channelId == step.ChannelId && startSequence == step.TransitionSequence && endSequence == step.ConfirmationSequence &&
                triggerSequence == step.TransitionSequence && startTimestamp == step.TransitionTimestamp &&
                endTimestamp == step.ConfirmationTimestamp && triggerTimestamp == step.TransitionTimestamp,
            ChannelDropoutEvidence dropout => anomalyType == AnomalyType.Dropout && scope == AnomalyScope.Channel &&
                channelId == dropout.ChannelId && startSequence == dropout.StartSequence && endSequence == dropout.EndSequence &&
                triggerSequence == dropout.EndSequence && startTimestamp == dropout.StartTimestamp &&
                endTimestamp == dropout.EndTimestamp && triggerTimestamp == dropout.EndTimestamp,
            RecordingGapEvidence gap => anomalyType == AnomalyType.Dropout && scope == AnomalyScope.Recording &&
                channelId is null && startSequence == gap.PreviousSequence && endSequence == gap.NextSequence &&
                triggerSequence == gap.NextSequence && startTimestamp == gap.PreviousTimestamp &&
                endTimestamp == gap.NextTimestamp && triggerTimestamp == gap.NextTimestamp,
            _ => false,
        };
}
