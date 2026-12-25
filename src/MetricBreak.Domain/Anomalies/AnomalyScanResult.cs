using System.Collections.ObjectModel;

namespace MetricBreak.Domain.Anomalies;

/// <summary>Deterministic scan output; execution timing belongs to the caller.</summary>
public sealed class AnomalyScanResult
{
    public AnomalyScanResult(Guid recordingId, string algorithmVersion, AnomalySensitivity sensitivity,
        long samplesAnalyzed, int numericChannelsAnalyzed, IEnumerable<AnomalySuggestion> suggestions,
        long totalSuggestionCount, bool truncated, double? maximumSeverity = null,
        IReadOnlyDictionary<AnomalyType, long>? eligibleCountsByType = null,
        long recordingLevelSuggestionCount = 0,
        long? detectedSuggestionCount = null,
        IReadOnlyDictionary<AnomalyType, long>? channelCountsByType = null,
        AnomalyEpisodeGroupingResult? episodeGrouping = null,
        long suppressedSuggestionCount = 0)
    {
        if (recordingId == Guid.Empty)
            throw new ArgumentException("Recording ID cannot be empty.", nameof(recordingId));
        if (string.IsNullOrWhiteSpace(algorithmVersion))
            throw new ArgumentException("Algorithm version is required.", nameof(algorithmVersion));
        if (!Enum.IsDefined(sensitivity))
            throw new ArgumentOutOfRangeException(nameof(sensitivity));
        ArgumentOutOfRangeException.ThrowIfNegative(samplesAnalyzed);
        ArgumentOutOfRangeException.ThrowIfNegative(numericChannelsAnalyzed);
        ArgumentOutOfRangeException.ThrowIfNegative(recordingLevelSuggestionCount);
        ArgumentNullException.ThrowIfNull(suggestions);
        var snapshot = suggestions.ToArray();
        if (Array.Exists(snapshot, static suggestion => suggestion is null))
            throw new ArgumentException("Suggestions cannot contain null entries.", nameof(suggestions));
        if (snapshot.Select(static suggestion => suggestion.Id).Distinct(StringComparer.Ordinal).Count() != snapshot.Length)
            throw new ArgumentException("Returned suggestions must have distinct finding identities.", nameof(suggestions));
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

        var eligibleCounts = Enum.GetValues<AnomalyType>().ToDictionary(static type => type, static _ => 0L);
        if (eligibleCountsByType is not null)
        {
            foreach (var (type, count) in eligibleCountsByType)
            {
                if (!Enum.IsDefined(type) || count < 0)
                    throw new ArgumentOutOfRangeException(nameof(eligibleCountsByType));
                eligibleCounts[type] = count;
            }
        }
        var returnedCounts = Enum.GetValues<AnomalyType>().ToDictionary(
            static type => type, type => snapshot.LongCount(suggestion => suggestion.AnomalyType == type));
        if (eligibleCountsByType is not null && (eligibleCounts.Values.Sum() != totalSuggestionCount ||
            returnedCounts.Any(pair => pair.Value > eligibleCounts[pair.Key])))
            throw new ArgumentException("Per-type eligible counts must include returned findings and sum to the total suggestion count.", nameof(eligibleCountsByType));
        if (recordingLevelSuggestionCount > totalSuggestionCount)
            throw new ArgumentOutOfRangeException(nameof(recordingLevelSuggestionCount));
        var detectedCount = detectedSuggestionCount ?? totalSuggestionCount;
        if (detectedCount < totalSuggestionCount)
            throw new ArgumentOutOfRangeException(nameof(detectedSuggestionCount));
        if (suppressedSuggestionCount < 0 || suppressedSuggestionCount > detectedCount - totalSuggestionCount)
            throw new ArgumentOutOfRangeException(nameof(suppressedSuggestionCount));
        var channelCounts = Enum.GetValues<AnomalyType>().ToDictionary(
            static type => type, type => channelCountsByType is null ? eligibleCounts[type] : channelCountsByType.GetValueOrDefault(type));
        if (channelCounts.Values.Any(count => count < 0) || channelCounts.Values.Sum() > detectedCount ||
            eligibleCounts.Any(pair => pair.Value > channelCounts[pair.Key]))
            throw new ArgumentException("Channel counts must include eligible counts and not exceed detected findings.", nameof(channelCountsByType));

        if (episodeGrouping is not null && episodeGrouping.EligibleFindingCount != totalSuggestionCount)
            throw new ArgumentException("Grouping must describe the same eligible findings.", nameof(episodeGrouping));
        EpisodeGrouping = episodeGrouping;
        RecordingId = recordingId;
        AlgorithmVersion = algorithmVersion;
        Sensitivity = sensitivity;
        SamplesAnalyzed = samplesAnalyzed;
        NumericChannelsAnalyzed = numericChannelsAnalyzed;
        Suggestions = Array.AsReadOnly(snapshot);
        TotalSuggestionCount = totalSuggestionCount;
        MaximumSeverity = maximumSeverity ?? returnedMaximum;
        Truncated = truncated;
        EligibleCountsByType = new ReadOnlyDictionary<AnomalyType, long>(eligibleCounts);
        ReturnedCountsByType = new ReadOnlyDictionary<AnomalyType, long>(returnedCounts);
        DetectedSuggestionCount = detectedCount;
        ChannelCountsByType = new ReadOnlyDictionary<AnomalyType, long>(channelCounts);
        RecordingLevelSuggestionCount = recordingLevelSuggestionCount;
        ReturnedRecordingLevelSuggestionCount = snapshot.LongCount(static suggestion => suggestion.Scope == AnomalyScope.Recording);
        SuppressedSuggestionCount = suppressedSuggestionCount;
    }

    public AnomalyEpisodeGroupingResult? EpisodeGrouping { get; }
    public Guid RecordingId { get; }
    public string AlgorithmVersion { get; }
    public AnomalySensitivity Sensitivity { get; }
    public long SamplesAnalyzed { get; }
    public int NumericChannelsAnalyzed { get; }
    public ReadOnlyCollection<AnomalySuggestion> Suggestions { get; }
    /// <summary>Distinct finalized detector findings matching all filters, before result selection.</summary>
    public long TotalSuggestionCount { get; }
    /// <summary>Maximum across all eligible findings, including omitted findings.</summary>
    public double? MaximumSeverity { get; }
    public bool Truncated { get; }
    /// <summary>Number of eligible finalized detector findings before result selection.</summary>
    public long EligibleSuggestionCount => TotalSuggestionCount;
    /// <summary>Eligible detector findings not represented in the returned selection.</summary>
    public long OmittedSuggestionCount => TotalSuggestionCount - Suggestions.Count;
    public IReadOnlyDictionary<AnomalyType, long> EligibleCountsByType { get; }
    public IReadOnlyDictionary<AnomalyType, long> ReturnedCountsByType { get; }
    /// <summary>Distinct finalized detector findings across the recording before type or channel filtering.</summary>
    public long DetectedSuggestionCount { get; }
    /// <summary>Distinct finalized detector findings by type after channel filtering but before type filtering.</summary>
    public IReadOnlyDictionary<AnomalyType, long> ChannelCountsByType { get; }
    public long RecordingLevelSuggestionCount { get; }
    public long ReturnedRecordingLevelSuggestionCount { get; }
    /// <summary>Findings matching type and channel filters that were omitted by optional noise filters.</summary>
    public long SuppressedSuggestionCount { get; }
}
