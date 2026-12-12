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
    IReadOnlyList<ChannelDivergenceResponse> Channels,
    IReadOnlyList<IncompatibleChannelResponse> IncompatibleChannels)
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
                .ToArray(),
            comparison.IncompatibleChannels
                .Select(channel => new IncompatibleChannelResponse(
                    channel.Name,
                    channel.SubjectUnit,
                    channel.ReferenceUnit,
                    channel.SubjectValueType.ToString(),
                    channel.ReferenceValueType.ToString(),
                    channel.UnitMismatch,
                    channel.ValueTypeMismatch))
                .ToArray());
    }
}

public sealed record IncompatibleChannelResponse(
    string Name,
    string? SubjectUnit,
    string? ReferenceUnit,
    string SubjectValueType,
    string ReferenceValueType,
    bool UnitMismatch,
    bool ValueTypeMismatch);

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
