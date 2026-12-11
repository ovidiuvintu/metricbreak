using System.Collections.ObjectModel;

namespace MetricBreak.Domain.Anomalies;

/// <summary>Deterministic scan output; execution timing belongs to the caller.</summary>
public sealed class AnomalyScanResult
{
    public AnomalyScanResult(Guid recordingId, string algorithmVersion, AnomalySensitivity sensitivity,
        long samplesAnalyzed, int numericChannelsAnalyzed, IEnumerable<AnomalySuggestion> suggestions,
        long totalSuggestionCount, bool truncated, double? maximumSeverity = null)
    {
        if (recordingId == Guid.Empty)
            throw new ArgumentException("Recording ID cannot be empty.", nameof(recordingId));
        if (string.IsNullOrWhiteSpace(algorithmVersion))
            throw new ArgumentException("Algorithm version is required.", nameof(algorithmVersion));
        if (!Enum.IsDefined(sensitivity))
            throw new ArgumentOutOfRangeException(nameof(sensitivity));
        ArgumentOutOfRangeException.ThrowIfNegative(samplesAnalyzed);
        ArgumentOutOfRangeException.ThrowIfNegative(numericChannelsAnalyzed);
        ArgumentNullException.ThrowIfNull(suggestions);
        var snapshot = suggestions.ToArray();
        if (Array.Exists(snapshot, static suggestion => suggestion is null))
            throw new ArgumentException("Suggestions cannot contain null entries.", nameof(suggestions));
        if (totalSuggestionCount < snapshot.LongLength || truncated != (totalSuggestionCount > snapshot.LongLength))
            throw new ArgumentException("The total count and truncation flag must agree with the returned suggestions.", nameof(totalSuggestionCount));
        foreach (var suggestion in snapshot)
        {
            var expectedId = AnomalySuggestionIdentity.Create(recordingId, algorithmVersion, sensitivity,
                suggestion.Scope, suggestion.ChannelId, suggestion.AnomalyType,
                suggestion.StartSequence, suggestion.EndSequence, suggestion.TriggerSequence);
            if (!string.Equals(suggestion.Id, expectedId, StringComparison.Ordinal))
                throw new ArgumentException("A suggestion does not belong to this scan.", nameof(suggestions));
        }
        var returnedMaximum = snapshot.Length == 0 ? (double?)null : snapshot.Max(static suggestion => suggestion.SeverityScore);
        if (truncated && maximumSeverity is null)
            throw new ArgumentException("The overall maximum severity is required when results are truncated.", nameof(maximumSeverity));
        if (maximumSeverity is double maximum &&
            (!double.IsFinite(maximum) || maximum < 0 || maximum > 1 ||
             totalSuggestionCount == 0 || (returnedMaximum is double returned && maximum < returned) ||
             (!truncated && maximum != returnedMaximum)))
            throw new ArgumentOutOfRangeException(nameof(maximumSeverity));

        RecordingId = recordingId;
        AlgorithmVersion = algorithmVersion;
        Sensitivity = sensitivity;
        SamplesAnalyzed = samplesAnalyzed;
        NumericChannelsAnalyzed = numericChannelsAnalyzed;
        Suggestions = Array.AsReadOnly(snapshot);
        TotalSuggestionCount = totalSuggestionCount;
        MaximumSeverity = maximumSeverity ?? returnedMaximum;
        Truncated = truncated;
    }

    public Guid RecordingId { get; }
    public string AlgorithmVersion { get; }
    public AnomalySensitivity Sensitivity { get; }
    public long SamplesAnalyzed { get; }
    public int NumericChannelsAnalyzed { get; }
    public ReadOnlyCollection<AnomalySuggestion> Suggestions { get; }
    public long TotalSuggestionCount { get; }
    /// <summary>Maximum across all suggestions, including any omitted by truncation.</summary>
    public double? MaximumSeverity { get; }
    public bool Truncated { get; }
}
