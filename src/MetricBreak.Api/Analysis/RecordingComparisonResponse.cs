using MetricBreak.Domain.Analysis;

namespace MetricBreak.Api.Analysis;

public sealed record RecordingComparisonResponse(
    Guid ReferenceRecordingId,
    string ReferenceName,
    long SubjectSampleCount,
    long ReferenceSampleCount,
    long ComparedSampleCount,
    long UnmatchedSubjectSampleCount,
    long UnmatchedReferenceSampleCount,
    string? MaximumTimeDifferenceNanoseconds,
    string Alignment,
    long? SubjectAnchorSequence,
    long? ReferenceAnchorSequence,
    IReadOnlyList<string> OnlyInSubject,
    IReadOnlyList<string> OnlyInReference,
    IReadOnlyList<ChannelDivergenceResponse> Channels)
{
    public static RecordingComparisonResponse From(
        Guid referenceRecordingId,
        string referenceName,
        RecordingComparison comparison)
    {
        return new RecordingComparisonResponse(
            referenceRecordingId,
            referenceName,
            comparison.SubjectSampleCount,
            comparison.ReferenceSampleCount,
            comparison.ComparedSampleCount,
            comparison.UnmatchedSubjectSampleCount,
            comparison.UnmatchedReferenceSampleCount,
            comparison.MaximumTimeDifferenceNanoseconds?.ToString(System.Globalization.CultureInfo.InvariantCulture),
            comparison.Alignment.ToString().ToLowerInvariant(),
            comparison.SubjectAnchorSequence,
            comparison.ReferenceAnchorSequence,
            comparison.OnlyInSubject,
            comparison.OnlyInReference,
            comparison.Channels
                .Select(channel => new ChannelDivergenceResponse(
                    channel.ChannelId,
                    channel.Name,
                    channel.Unit,
                    channel.ValueType,
                    channel.ComparedCount,
                    channel.MismatchCount,
                    channel.FirstMismatchSequence,
                    channel.MaxAbsoluteDelta,
                    channel.MaxAbsoluteDeltaSequence))
                .ToArray());
    }
}

public sealed record ChannelDivergenceResponse(
    Guid ChannelId,
    string Name,
    string? Unit,
    string ValueType,
    long ComparedCount,
    long MismatchCount,
    long? FirstMismatchSequence,
    double? MaxAbsoluteDelta,
    long? MaxAbsoluteDeltaSequence);
