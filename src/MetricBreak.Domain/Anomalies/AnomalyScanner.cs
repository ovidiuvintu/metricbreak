using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Anomalies;

/// <summary>Runs deterministic profiling and detector passes without modifying the recording.</summary>
public sealed class AnomalyScanner
{
    public const string CurrentAlgorithmVersion = "2.3.2";

    public AnomalyScanResult Scan(
        ITelemetryReader reader,
        IEnumerable<ChannelDefinition> channels,
        AnomalyScanOptions? options = null,
        IProgress<AnomalyScanProgress>? progress = null,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(reader);
        ArgumentNullException.ThrowIfNull(channels);
        options ??= new AnomalyScanOptions();
        if (reader.RecordingId == Guid.Empty)
            throw new ArgumentException("Recording ID cannot be empty.", nameof(reader));
        var sampleCount = reader.SampleCount;
        if (sampleCount < 0)
            throw new ArgumentOutOfRangeException(nameof(reader), "Sample count cannot be negative.");
        if (sampleCount > RecordingLimits.MaximumAnomalyScanSamples)
            throw new ArgumentOutOfRangeException(nameof(reader), RecordingLimits.AnomalyScanDescription);

        var channelSnapshot = channels.ToArray();
        if (Array.Exists(channelSnapshot, static channel => channel is null))
            throw new ArgumentException("Channels cannot contain null entries.", nameof(channels));
        if (channelSnapshot.Length > RecordingLimits.MaximumChannels)
            throw new ArgumentOutOfRangeException(nameof(channels), RecordingLimits.Description);
        if (channelSnapshot.Select(static channel => channel.Id).Distinct().Count() != channelSnapshot.Length)
            throw new ArgumentException("Channel IDs must be unique.", nameof(channels));
        var numericChannels = channelSnapshot.Where(static channel => channel.ValueType == ChannelValueType.Numeric).ToArray();
        if (options.ChannelId is Guid filterChannelId && !numericChannels.Any(channel => channel.Id == filterChannelId))
            throw new ArgumentException("The filter must reference a numeric channel in the recording.", nameof(options));
        if (options.ActiveStateGate is AnomalyActiveStateGate gate)
        {
            foreach (var clause in gate.Clauses)
            {
                if (!numericChannels.Any(channel => channel.Id == clause.ChannelId))
                    throw new ArgumentException("Each gate clause must reference a numeric channel in the recording.", nameof(options));
            }
        }
        var channelsToScan = numericChannels;

        cancellationToken.ThrowIfCancellationRequested();
        progress?.Report(new AnomalyScanProgress(AnomalyScanStage.ProfilingCadence, 0, channelsToScan.Length));
        var cadence = RecordingCadenceProfiler.Profile(reader, cancellationToken);

        var statistics = new Dictionary<Guid, ChannelStatistics>(channelsToScan.Length);
        for (var index = 0; index < channelsToScan.Length; index++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            progress?.Report(new AnomalyScanProgress(AnomalyScanStage.ProfilingChannels, index, channelsToScan.Length));
            var channel = channelsToScan[index];
            statistics.Add(channel.Id, ChannelStatisticsProfiler.Profile(reader, channel, cancellationToken));
        }

        var globalCapacity = options.MaximumSuggestions;
        var globalCandidates = new SortedSet<Candidate>(CandidateComparer.Instance);
        var candidatesByType = Enum.GetValues<AnomalyType>().ToDictionary(
            static type => type, static _ => new SortedSet<Candidate>(CandidateComparer.Instance));
        var candidatesByChannel = new Dictionary<Guid, SortedSet<Candidate>>();
        var recordingCandidates = new SortedSet<Candidate>(CandidateComparer.Instance);
        // This independent pool is selected before the legacy individual display limit.
        var episodeCandidates = options.IncludeEpisodes ? new SortedSet<Candidate>(CandidateComparer.Instance) : null;
        var retainedGate = new object();
        long totalCount = 0;
        long detectedCount = 0;
        long suppressedCount = 0;
        long recordingLevelCount = 0;
        AnomalyActiveStateMask? activityMask = null;
        var eligibleCountsByType = Enum.GetValues<AnomalyType>().ToDictionary(static type => type, static _ => 0L);
        var channelCountsByType = Enum.GetValues<AnomalyType>().ToDictionary(static type => type, static _ => 0L);
        double? maximumSeverity = null;

        void Add(AnomalyScope scope, Guid? channelId, string? channelName, AnomalyType type,
            long startSequence, long endSequence, long triggerSequence,
            TelemetryTimestamp startTime, TelemetryTimestamp endTime, TelemetryTimestamp triggerTime,
            IAnomalyEvidence evidence, Func<string> summary)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var matchesChannel = options.ChannelId is not Guid filterChannel || filterChannel == channelId;
            var matchesType = options.AnomalyType is not AnomalyType filterType || filterType == type;
            var suppressed = matchesChannel && matchesType &&
                AnomalyNoiseFilter.Suppresses(options, type, evidence, triggerSequence, activityMask);
            var eligible = matchesChannel && matchesType && !suppressed;
            var (severity, confidence) = eligible ? AnomalyScorer.Score(evidence, options) : default;
            var suggestionId = eligible
                ? AnomalySuggestionIdentity.Create(reader.RecordingId, CurrentAlgorithmVersion,
                    options.Sensitivity, scope, channelId, type, startSequence, endSequence, triggerSequence)
                : string.Empty;
            lock (retainedGate)
            {
                detectedCount = checked(detectedCount + 1);
                if (matchesChannel)
                    channelCountsByType[type] = checked(channelCountsByType[type] + 1);
                if (suppressed)
                    suppressedCount = checked(suppressedCount + 1);
                if (!eligible)
                    return;
                totalCount = checked(totalCount + 1);
                eligibleCountsByType[type] = checked(eligibleCountsByType[type] + 1);
                if (scope == AnomalyScope.Recording)
                    recordingLevelCount = checked(recordingLevelCount + 1);
                maximumSeverity = maximumSeverity is double maximum ? Math.Max(maximum, severity) : severity;

                candidatesByChannel.TryGetValue(channelId.GetValueOrDefault(), out var existingChannelCandidates);
                var channelCapacity = Math.Min(4, options.MaximumSuggestions);
                var worthKeeping = WouldRetain(globalCandidates, globalCapacity,
                        severity, confidence, startSequence, suggestionId) ||
                    WouldRetain(candidatesByType[type], 1, severity, confidence, startSequence, suggestionId) ||
                    (scope == AnomalyScope.Recording
                        ? WouldRetain(recordingCandidates, 1, severity, confidence, startSequence, suggestionId)
                        : existingChannelCandidates is null || WouldRetain(existingChannelCandidates,
                            channelCapacity, severity, confidence, startSequence, suggestionId));
                var worthGrouping = episodeCandidates is not null && WouldRetain(episodeCandidates,
                    AnomalyEpisodeGrouper.ProcessingLimit, severity, confidence, startSequence, suggestionId);
                if (!worthKeeping && !worthGrouping)
                    return;

                var candidate = new Candidate(suggestionId, scope, channelId, channelName, type,
                    startSequence, endSequence, triggerSequence, startTime, endTime, triggerTime,
                    severity, confidence, evidence, summary);
                if (worthGrouping)
                    AddBounded(episodeCandidates!, candidate, AnomalyEpisodeGrouper.ProcessingLimit);
                if (!worthKeeping)
                    return;
                AddBounded(globalCandidates, candidate, globalCapacity);
                AddBounded(candidatesByType[type], candidate, 1);
                if (scope == AnomalyScope.Recording)
                    AddBounded(recordingCandidates, candidate, 1);
                else
                {
                    if (existingChannelCandidates is null)
                    {
                        existingChannelCandidates = new SortedSet<Candidate>(CandidateComparer.Instance);
                        candidatesByChannel.Add(channelId!.Value, existingChannelCandidates);
                    }
                    AddBounded(existingChannelCandidates, candidate, channelCapacity);
                }
            }
        }

        if (options.ActiveStateGate is AnomalyActiveStateGate activityGate)
            activityMask = AnomalyActiveStateMask.Build(reader, activityGate, cancellationToken);

        cancellationToken.ThrowIfCancellationRequested();
        progress?.Report(new AnomalyScanProgress(AnomalyScanStage.Detecting, 0, channelsToScan.Length));
        var progressGate = new object();
        var completedChannels = 0;

        void DetectChannel(int index)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var channel = channelsToScan[index];
                SpikeDetector.DetectChannel(reader, channel, options,
                evidence => Add(AnomalyScope.Channel, channel.Id, channel.Name, AnomalyType.Spike,
                    evidence.StartSequence, evidence.EndSequence, evidence.PeakSequence,
                    evidence.StartTimestamp, evidence.EndTimestamp, evidence.PeakTimestamp,
                    evidence, () => FormattableString.Invariant($"{channel.Name}: {evidence.Direction} spike; peak {evidence.PeakValue:G6}{UnitSuffix(channel)}.")),
                cadence, cancellationToken, statistics[channel.Id]);
                FlatlineDetector.DetectChannel(reader, channel, options,
                evidence => Add(AnomalyScope.Channel, channel.Id, channel.Name, AnomalyType.Flatline,
                    evidence.StartSequence, evidence.EndSequence, evidence.TriggerSequence,
                    evidence.StartTimestamp, evidence.EndTimestamp, evidence.TriggerTimestamp,
                    evidence, () => FormattableString.Invariant($"{channel.Name}: unusually stable for {evidence.SampleCount} samples.")),
                cadence, statistics[channel.Id], cancellationToken);
                StepChangeDetector.DetectChannel(reader, channel, options,
                evidence => Add(AnomalyScope.Channel, channel.Id, channel.Name, AnomalyType.StepChange,
                    evidence.TransitionSequence, evidence.ConfirmationSequence, evidence.TransitionSequence,
                    evidence.TransitionTimestamp, evidence.ConfirmationTimestamp, evidence.TransitionTimestamp,
                    evidence, () => FormattableString.Invariant($"{channel.Name}: persistent {evidence.Direction} change from {evidence.PreviousBaseline:G6} to {evidence.NewBaseline:G6}{UnitSuffix(channel)}.")),
                cadence, cancellationToken);
                DropoutDetector.DetectChannel(reader, channel,
                evidence => Add(AnomalyScope.Channel, channel.Id, channel.Name, AnomalyType.Dropout,
                    evidence.StartSequence, evidence.EndSequence, evidence.EndSequence,
                    evidence.StartTimestamp, evidence.EndTimestamp, evidence.EndTimestamp,
                    evidence, () => FormattableString.Invariant($"{channel.Name}: {evidence.InvalidSampleCount} consecutive missing or invalid samples.")),
                cancellationToken);
            lock (progressGate)
            {
                completedChannels++;
                progress?.Report(new AnomalyScanProgress(AnomalyScanStage.Detecting, completedChannels, channelsToScan.Length));
            }
        }

        if (reader is IConcurrentTelemetryReader && channelsToScan.Length > 1)
        {
            Parallel.For(0, channelsToScan.Length, new ParallelOptions
            {
                CancellationToken = cancellationToken,
                MaxDegreeOfParallelism = Math.Min(Environment.ProcessorCount, channelsToScan.Length),
            }, DetectChannel);
        }
        else
        {
            for (var index = 0; index < channelsToScan.Length; index++)
                DetectChannel(index);
        }

        DropoutDetector.DetectRecordingGaps(reader, cadence, options,
            evidence => Add(AnomalyScope.Recording, null, null, AnomalyType.Dropout,
                evidence.PreviousSequence, evidence.NextSequence, evidence.NextSequence,
                evidence.PreviousTimestamp, evidence.NextTimestamp, evidence.NextTimestamp,
                evidence, () => FormattableString.Invariant($"Recording sampling gap: observed {Seconds(evidence.ObservedIntervalNanoseconds):G6}s; expected {Seconds(evidence.ExpectedIntervalNanoseconds):G6}s.")),
            cancellationToken);

        cancellationToken.ThrowIfCancellationRequested();
        var globallyRankedCandidates = globalCandidates.ToArray();
        var selected = new Dictionary<string, Candidate>(StringComparer.Ordinal);
        void AddSelected(Candidate? candidate)
        {
            if (candidate is not null && selected.Count < options.MaximumSuggestions)
                selected.TryAdd(candidate.Id, candidate);
        }

        var globalQuota = (options.MaximumSuggestions + 1) / 2;
        foreach (var candidate in globallyRankedCandidates.Take(globalQuota))
            AddSelected(candidate);

        foreach (var type in Enum.GetValues<AnomalyType>())
            AddSelected(candidatesByType[type].FirstOrDefault());
        AddSelected(recordingCandidates.FirstOrDefault());

        var channelRankings = candidatesByChannel.OrderBy(static pair => pair.Key)
            .Select(static pair => pair.Value.ToArray()).ToArray();
        for (var rank = 0; rank < 4 && selected.Count < options.MaximumSuggestions; rank++)
        {
            foreach (var channelRanking in channelRankings)
            {
                if (rank < channelRanking.Length)
                    AddSelected(channelRanking[rank]);
                if (selected.Count == options.MaximumSuggestions)
                    break;
            }
        }
        foreach (var candidate in globallyRankedCandidates)
        {
            if (selected.Count == options.MaximumSuggestions)
                break;
            AddSelected(candidate);
        }

        var suggestions = selected.Values.OrderBy(static candidate => candidate, CandidateComparer.Instance)
            .Select(candidate => CreateSuggestion(reader.RecordingId, options, candidate)).ToArray();
        var grouping = episodeCandidates is null ? null : AnomalyEpisodeGrouper.Group(
            episodeCandidates.Select(candidate => CreateSuggestion(reader.RecordingId, options, candidate)),
            totalCount, options.MaximumSuggestions, cancellationToken);
        var truncated = totalCount > suggestions.Length;
        cancellationToken.ThrowIfCancellationRequested();
        progress?.Report(new AnomalyScanProgress(AnomalyScanStage.Completed, channelsToScan.Length, channelsToScan.Length));
        return new AnomalyScanResult(reader.RecordingId, CurrentAlgorithmVersion, options.Sensitivity,
            sampleCount, channelsToScan.Length, suggestions, totalCount, truncated, maximumSeverity,
            eligibleCountsByType, recordingLevelCount, detectedCount, channelCountsByType, grouping, suppressedCount);
    }

    private static bool WouldRetain(SortedSet<Candidate> candidates, int capacity,
        double severity, double confidence, long startSequence, string id)
    {
        if (candidates.Count < capacity)
            return true;
        var worst = candidates.Max!;
        if (severity != worst.Severity)
            return severity > worst.Severity;
        if (confidence != worst.Confidence)
            return confidence > worst.Confidence;
        if (startSequence != worst.StartSequence)
            return startSequence < worst.StartSequence;
        return StringComparer.Ordinal.Compare(id, worst.Id) < 0;
    }

    private static void AddBounded(SortedSet<Candidate> candidates, Candidate candidate, int capacity)
    {
        candidates.Add(candidate);
        if (candidates.Count > capacity)
            candidates.Remove(candidates.Max!);
    }

    private static AnomalySuggestion CreateSuggestion(Guid recordingId, AnomalyScanOptions options, Candidate candidate)
    {
        var breakpoint = BreakpointSuggestionFactory.Create(candidate.Id, candidate.Evidence, options);
        return AnomalySuggestion.CreateWithEvidence(recordingId, CurrentAlgorithmVersion, options.Sensitivity,
            candidate.Scope, candidate.ChannelId, candidate.ChannelName, candidate.Type,
            candidate.StartSequence, candidate.EndSequence, candidate.TriggerSequence,
            candidate.StartTime, candidate.EndTime, candidate.TriggerTime, candidate.Severity,
            candidate.Confidence, candidate.Summary(), candidate.Evidence, breakpoint);
    }

    private sealed record Candidate(string Id, AnomalyScope Scope, Guid? ChannelId, string? ChannelName,
        AnomalyType Type, long StartSequence, long EndSequence, long TriggerSequence,
        TelemetryTimestamp StartTime, TelemetryTimestamp EndTime, TelemetryTimestamp TriggerTime,
        double Severity, double Confidence, IAnomalyEvidence Evidence, Func<string> Summary);

    private sealed class CandidateComparer : IComparer<Candidate>
    {
        public static CandidateComparer Instance { get; } = new();

        public int Compare(Candidate? left, Candidate? right)
        {
            if (ReferenceEquals(left, right))
                return 0;
            if (left is null)
                return 1;
            if (right is null)
                return -1;
            var comparison = right.Severity.CompareTo(left.Severity);
            if (comparison != 0)
                return comparison;
            comparison = right.Confidence.CompareTo(left.Confidence);
            if (comparison != 0)
                return comparison;
            comparison = left.StartSequence.CompareTo(right.StartSequence);
            return comparison != 0 ? comparison : StringComparer.Ordinal.Compare(left.Id, right.Id);
        }
    }

    private static string UnitSuffix(ChannelDefinition channel) =>
        string.IsNullOrWhiteSpace(channel.Unit) ? string.Empty : $" {channel.Unit}";

    private static double Seconds(decimal nanoseconds) => (double)(nanoseconds / 1_000_000_000m);

}
