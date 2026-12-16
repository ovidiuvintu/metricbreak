using System.Collections.ObjectModel;
using System.Security.Cryptography;
using System.Text;
using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Anomalies;

public sealed record AnomalyEpisodeChannel(Guid ChannelId, string ChannelName);

/// <summary>A temporal group of unchanged detector findings, not a diagnosis.</summary>
public sealed class AnomalyEpisode
{
    internal AnomalyEpisode(AnomalySuggestion[] findings)
    {
        Findings = Array.AsReadOnly(findings);
        var first = findings[0];
        var last = findings.OrderByDescending(finding => finding.EndSequence)
            .ThenBy(finding => finding.Id, StringComparer.Ordinal).First();
        StartSequence = first.StartSequence;
        EndSequence = last.EndSequence;
        StartTimestamp = first.StartTimestamp;
        EndTimestamp = last.EndTimestamp;
        MaximumSeverity = findings.Max(finding => finding.SeverityScore);
        Channels = Array.AsReadOnly(findings.Where(finding => finding.ChannelId.HasValue)
            .Select(finding => new AnomalyEpisodeChannel(finding.ChannelId!.Value, finding.ChannelName!))
            .DistinctBy(channel => channel.ChannelId)
            .OrderBy(channel => channel.ChannelName, StringComparer.Ordinal)
            .ThenBy(channel => channel.ChannelId).ToArray());
        ContainsRecordingLevelFinding = findings.Any(finding => finding.Scope == AnomalyScope.Recording);
        var canonicalIds = string.Join("\n", findings.Select(finding => finding.Id).Order(StringComparer.Ordinal));
        Id = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(
            AnomalyEpisodeGrouper.PolicyVersion + "\n" + canonicalIds))).ToLowerInvariant();
    }

    public string Id { get; }
    public long StartSequence { get; }
    public long EndSequence { get; }
    public TelemetryTimestamp StartTimestamp { get; }
    public TelemetryTimestamp EndTimestamp { get; }
    public double MaximumSeverity { get; }
    public ReadOnlyCollection<AnomalyEpisodeChannel> Channels { get; }
    public bool ContainsRecordingLevelFinding { get; }
    public ReadOnlyCollection<AnomalySuggestion> Findings { get; }
    public int FindingCount => Findings.Count;
}

public sealed class AnomalyEpisodeGroupingResult
{
    internal AnomalyEpisodeGroupingResult(long eligible, int processed, int totalEpisodes, AnomalyEpisode[] episodes)
    {
        EligibleFindingCount = eligible;
        ProcessedFindingCount = processed;
        TotalEpisodeCount = totalEpisodes;
        Episodes = Array.AsReadOnly(episodes);
        ReturnedFindingCount = episodes.Sum(episode => episode.FindingCount);
    }

    public string PolicyVersion => AnomalyEpisodeGrouper.PolicyVersion;
    public int ProcessingLimit => AnomalyEpisodeGrouper.ProcessingLimit;
    public long EligibleFindingCount { get; }
    public int ProcessedFindingCount { get; }
    public long ProcessingOmittedFindingCount => EligibleFindingCount - ProcessedFindingCount;
    /// <summary>Number of episodes formed from the processed findings, not an estimate of omitted findings.</summary>
    public int TotalEpisodeCount { get; }
    public ReadOnlyCollection<AnomalyEpisode> Episodes { get; }
    public int ReturnedEpisodeCount => Episodes.Count;
    public int DisplayOmittedEpisodeCount => TotalEpisodeCount - ReturnedEpisodeCount;
    public int ReturnedFindingCount { get; }
    public int DisplayOmittedFindingCount => ProcessedFindingCount - ReturnedFindingCount;
}

/// <summary>Deterministic, bounded temporal grouping. Anchoring each group's start prevents chain merging.</summary>
public static class AnomalyEpisodeGrouper
{
    public const string PolicyVersion = "1";
    public const int ProcessingLimit = 10_000;
    public const int MaximumEpisodeDisplayCount = 100;
    public const long MaximumStartDistanceSamples = 30;
    public const long MaximumStartDistanceNanoseconds = 30_000_000_000;
    public const long MaximumGapSamples = 3;
    public const long MaximumGapNanoseconds = 5_000_000_000;

    public static AnomalyEpisodeGroupingResult Group(IEnumerable<AnomalySuggestion> findings,
        long eligibleFindingCount, int maximumEpisodes, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(findings);
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(maximumEpisodes);
        cancellationToken.ThrowIfCancellationRequested();
        var bounded = findings.Take(ProcessingLimit + 1).ToArray();
        if (bounded.Length > ProcessingLimit)
            throw new ArgumentOutOfRangeException(nameof(findings), "Grouping requires a bounded eligible finding set.");
        var ordered = AnomalyCoalescer.Coalesce(bounded)
            .OrderBy(finding => finding.StartSequence)
            .ThenByDescending(finding => finding.EndSequence)
            .ThenBy(finding => finding.Id, StringComparer.Ordinal).ToArray();
        if (eligibleFindingCount < ordered.Length)
            throw new ArgumentOutOfRangeException(nameof(findings), "Grouping requires a bounded eligible finding set.");

        var groups = new List<AnomalyEpisode>();
        var current = new List<AnomalySuggestion>();
        AnomalySuggestion? furthest = null;
        foreach (var finding in ordered)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (current.Count > 0 && !CanJoin(current[0], furthest!, finding))
            {
                groups.Add(new AnomalyEpisode(current.ToArray()));
                current.Clear();
                furthest = null;
            }
            current.Add(finding);
            if (furthest is null || finding.EndSequence > furthest.EndSequence)
                furthest = finding;
        }
        if (current.Count > 0)
            groups.Add(new AnomalyEpisode(current.ToArray()));
        cancellationToken.ThrowIfCancellationRequested();
        var selected = groups.OrderByDescending(group => group.MaximumSeverity)
            .ThenByDescending(group => group.Findings.Max(finding => finding.Confidence))
            .ThenBy(group => group.StartSequence)
            .ThenBy(group => group.Id, StringComparer.Ordinal)
            .Take(Math.Min(maximumEpisodes, MaximumEpisodeDisplayCount)).ToArray();
        return new AnomalyEpisodeGroupingResult(eligibleFindingCount, ordered.Length, groups.Count, selected);
    }

    private static bool CanJoin(AnomalySuggestion anchor, AnomalySuggestion furthest, AnomalySuggestion next)
    {
        var startDistance = (decimal)next.StartSequence - anchor.StartSequence;
        var elapsed = (decimal)next.StartTimestamp.UnixNanoseconds - anchor.StartTimestamp.UnixNanoseconds;
        if (startDistance > MaximumStartDistanceSamples || elapsed < 0 || elapsed > MaximumStartDistanceNanoseconds)
            return false;

        // Sequence identity distinguishes duplicate timestamps. An overlapping interval already has coverage;
        // a non-overlapping interval must satisfy BOTH sample and elapsed-time proximity.
        if (next.StartSequence <= furthest.EndSequence)
            return true;
        var gap = (decimal)next.StartTimestamp.UnixNanoseconds - furthest.EndTimestamp.UnixNanoseconds;
        return (decimal)next.StartSequence - furthest.EndSequence <= MaximumGapSamples &&
            gap >= 0 && gap <= MaximumGapNanoseconds;
    }
}
