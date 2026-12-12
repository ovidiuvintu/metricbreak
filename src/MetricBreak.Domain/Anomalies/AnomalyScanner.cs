using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Anomalies;

/// <summary>Runs deterministic profiling and detector passes without modifying the recording.</summary>
public sealed class AnomalyScanner
{
    public const string CurrentAlgorithmVersion = "2.1.0";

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
        if (sampleCount > RecordingLimits.MaximumSamples)
            throw new ArgumentOutOfRangeException(nameof(reader), RecordingLimits.Description);

        var channelSnapshot = channels.ToArray();
        if (Array.Exists(channelSnapshot, static channel => channel is null))
            throw new ArgumentException("Channels cannot contain null entries.", nameof(channels));
        if (channelSnapshot.Length > RecordingLimits.MaximumChannels)
            throw new ArgumentOutOfRangeException(nameof(channels), RecordingLimits.Description);
        if (channelSnapshot.Select(static channel => channel.Id).Distinct().Count() != channelSnapshot.Length)
            throw new ArgumentException("Channel IDs must be unique.", nameof(channels));
        var numericChannels = channelSnapshot.Where(static channel => channel.ValueType == ChannelValueType.Numeric).ToArray();

        cancellationToken.ThrowIfCancellationRequested();
        progress?.Report(new AnomalyScanProgress(AnomalyScanStage.ProfilingCadence, 0, numericChannels.Length));
        var cadence = RecordingCadenceProfiler.Profile(reader, cancellationToken);

        var statistics = new Dictionary<Guid, ChannelStatistics>(numericChannels.Length);
        for (var index = 0; index < numericChannels.Length; index++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            progress?.Report(new AnomalyScanProgress(AnomalyScanStage.ProfilingChannels, index, numericChannels.Length));
            var channel = numericChannels[index];
            statistics.Add(channel.Id, ChannelStatisticsProfiler.Profile(reader, channel, cancellationToken));
        }

        var retained = new SortedSet<AnomalySuggestion>(SuggestionComparer.Instance);
        long totalCount = 0;
        double? maximumSeverity = null;

        void Add(AnomalyScope scope, Guid? channelId, string? channelName, AnomalyType type,
            long startSequence, long endSequence, long triggerSequence,
            TelemetryTimestamp startTime, TelemetryTimestamp endTime, TelemetryTimestamp triggerTime,
            IAnomalyEvidence evidence, string summary)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var (severity, confidence) = AnomalyScorer.Score(evidence, options);
            var suggestionId = AnomalySuggestionIdentity.Create(reader.RecordingId, CurrentAlgorithmVersion,
                options.Sensitivity, scope, channelId, type, startSequence, endSequence, triggerSequence);
            var breakpoint = BreakpointSuggestionFactory.Create(suggestionId, evidence, options);
            var suggestion = AnomalySuggestion.CreateWithEvidence(reader.RecordingId, CurrentAlgorithmVersion, options.Sensitivity,
                scope, channelId, channelName, type, startSequence, endSequence, triggerSequence,
                startTime, endTime, triggerTime, severity, confidence, summary, evidence, breakpoint);
            totalCount = checked(totalCount + 1);
            maximumSeverity = maximumSeverity is double maximum ? Math.Max(maximum, severity) : severity;
            if (retained.Count < options.MaximumSuggestions)
                retained.Add(suggestion);
            else if (SuggestionComparer.Instance.Compare(suggestion, retained.Max!) < 0)
            {
                retained.Remove(retained.Max!);
                retained.Add(suggestion);
            }
        }

        cancellationToken.ThrowIfCancellationRequested();
        progress?.Report(new AnomalyScanProgress(AnomalyScanStage.Detecting, 0, numericChannels.Length));
        for (var index = 0; index < numericChannels.Length; index++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var channel = numericChannels[index];
            SpikeDetector.DetectChannel(reader, channel, options,
                evidence => Add(AnomalyScope.Channel, channel.Id, channel.Name, AnomalyType.Spike,
                    evidence.StartSequence, evidence.EndSequence, evidence.PeakSequence,
                    evidence.StartTimestamp, evidence.EndTimestamp, evidence.PeakTimestamp,
                    evidence, FormattableString.Invariant($"{channel.Name}: {evidence.Direction} spike; peak {evidence.PeakValue:G6}{UnitSuffix(channel)}.")),
                cadence, cancellationToken);
            FlatlineDetector.DetectChannel(reader, channel, options,
                evidence => Add(AnomalyScope.Channel, channel.Id, channel.Name, AnomalyType.Flatline,
                    evidence.StartSequence, evidence.EndSequence, evidence.TriggerSequence,
                    evidence.StartTimestamp, evidence.EndTimestamp, evidence.TriggerTimestamp,
                    evidence, FormattableString.Invariant($"{channel.Name}: unusually stable for {evidence.SampleCount} samples.")),
                cadence, statistics[channel.Id], cancellationToken);
            StepChangeDetector.DetectChannel(reader, channel, options,
                evidence => Add(AnomalyScope.Channel, channel.Id, channel.Name, AnomalyType.StepChange,
                    evidence.TransitionSequence, evidence.ConfirmationSequence, evidence.TransitionSequence,
                    evidence.TransitionTimestamp, evidence.ConfirmationTimestamp, evidence.TransitionTimestamp,
                    evidence, FormattableString.Invariant($"{channel.Name}: persistent {evidence.Direction} change from {evidence.PreviousBaseline:G6} to {evidence.NewBaseline:G6}{UnitSuffix(channel)}.")),
                cadence, cancellationToken);
            DropoutDetector.DetectChannel(reader, channel,
                evidence => Add(AnomalyScope.Channel, channel.Id, channel.Name, AnomalyType.Dropout,
                    evidence.StartSequence, evidence.EndSequence, evidence.EndSequence,
                    evidence.StartTimestamp, evidence.EndTimestamp, evidence.EndTimestamp,
                    evidence, FormattableString.Invariant($"{channel.Name}: {evidence.InvalidSampleCount} consecutive missing or invalid samples.")),
                cancellationToken);
            progress?.Report(new AnomalyScanProgress(AnomalyScanStage.Detecting, index + 1, numericChannels.Length));
        }

        DropoutDetector.DetectRecordingGaps(reader, cadence, options,
            evidence => Add(AnomalyScope.Recording, null, null, AnomalyType.Dropout,
                evidence.PreviousSequence, evidence.NextSequence, evidence.NextSequence,
                evidence.PreviousTimestamp, evidence.NextTimestamp, evidence.NextTimestamp,
                evidence, FormattableString.Invariant($"Recording sampling gap: observed {Seconds(evidence.ObservedIntervalNanoseconds):G6}s; expected {Seconds(evidence.ExpectedIntervalNanoseconds):G6}s.")),
            cancellationToken);

        cancellationToken.ThrowIfCancellationRequested();
        var coalesced = AnomalyCoalescer.Coalesce(retained);
        var truncated = totalCount > coalesced.Count;
        var suggestions = coalesced.OrderBy(static suggestion => suggestion, SuggestionComparer.Instance).ToArray();
        cancellationToken.ThrowIfCancellationRequested();
        progress?.Report(new AnomalyScanProgress(AnomalyScanStage.Completed, numericChannels.Length, numericChannels.Length));
        return new AnomalyScanResult(reader.RecordingId, CurrentAlgorithmVersion, options.Sensitivity,
            sampleCount, numericChannels.Length, suggestions, totalCount, truncated, maximumSeverity);
    }

    private static string UnitSuffix(ChannelDefinition channel) =>
        string.IsNullOrWhiteSpace(channel.Unit) ? string.Empty : $" {channel.Unit}";

    private static double Seconds(decimal nanoseconds) => (double)(nanoseconds / 1_000_000_000m);

    private sealed class SuggestionComparer : IComparer<AnomalySuggestion>
    {
        public static SuggestionComparer Instance { get; } = new();

        public int Compare(AnomalySuggestion? left, AnomalySuggestion? right)
        {
            if (ReferenceEquals(left, right))
                return 0;
            if (left is null)
                return 1;
            if (right is null)
                return -1;
            var comparison = right.SeverityScore.CompareTo(left.SeverityScore);
            if (comparison != 0)
                return comparison;
            comparison = right.Confidence.CompareTo(left.Confidence);
            if (comparison != 0)
                return comparison;
            comparison = left.StartSequence.CompareTo(right.StartSequence);
            return comparison != 0 ? comparison : StringComparer.Ordinal.Compare(left.Id, right.Id);
        }
    }
}
