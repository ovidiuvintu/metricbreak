using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Analysis;

public enum RecordingComparisonAlignment
{
    Sequence,
    Time,
    Event,
}

/// <summary>
/// Sample-by-sample comparison of two recordings, paired by channel name.
/// </summary>
public sealed class RecordingComparison
{
    public RecordingComparison(
        long subjectSampleCount,
        long referenceSampleCount,
        long comparedSampleCount,
        long unmatchedSubjectSampleCount,
        long unmatchedReferenceSampleCount,
        long? maximumTimeDifferenceNanoseconds,
        IReadOnlyList<string> onlyInSubject,
        IReadOnlyList<string> onlyInReference,
        IReadOnlyList<ChannelDivergence> channels,
        IReadOnlyList<IncompatibleChannel> incompatibleChannels,
        RecordingComparisonAlignment alignment,
        long? subjectAnchorSequence,
        long? referenceAnchorSequence)
    {
        SubjectSampleCount = subjectSampleCount;
        ReferenceSampleCount = referenceSampleCount;
        ComparedSampleCount = comparedSampleCount;
        UnmatchedSubjectSampleCount = unmatchedSubjectSampleCount;
        UnmatchedReferenceSampleCount = unmatchedReferenceSampleCount;
        MaximumTimeDifferenceNanoseconds = maximumTimeDifferenceNanoseconds;
        OnlyInSubject = onlyInSubject;
        OnlyInReference = onlyInReference;
        Channels = channels;
        IncompatibleChannels = incompatibleChannels;
        Alignment = alignment;
        SubjectAnchorSequence = subjectAnchorSequence;
        ReferenceAnchorSequence = referenceAnchorSequence;
    }

    public long SubjectSampleCount { get; }

    public long ReferenceSampleCount { get; }

    public long ComparedSampleCount { get; }

    public long UnmatchedSubjectSampleCount { get; }

    public long UnmatchedReferenceSampleCount { get; }

    public long? MaximumTimeDifferenceNanoseconds { get; }

    public RecordingComparisonAlignment Alignment { get; }

    public long? SubjectAnchorSequence { get; }

    public long? ReferenceAnchorSequence { get; }

    public IReadOnlyList<string> OnlyInSubject { get; }

    public IReadOnlyList<string> OnlyInReference { get; }

    public IReadOnlyList<ChannelDivergence> Channels { get; }

    public IReadOnlyList<IncompatibleChannel> IncompatibleChannels { get; }
}

public sealed record IncompatibleChannel(
    string Name,
    string? SubjectUnit,
    string? ReferenceUnit,
    ChannelValueType SubjectValueType,
    ChannelValueType ReferenceValueType,
    bool UnitMismatch,
    bool ValueTypeMismatch);

public sealed class ChannelDivergence
{
    public ChannelDivergence(
        Guid channelId,
        string name,
        string? unit,
        string valueType,
        long comparedCount,
        long mismatchCount,
        long? firstMismatchSequence,
        double? maxAbsoluteDelta,
        long? maxAbsoluteDeltaSequence)
    {
        ChannelId = channelId;
        Name = name;
        Unit = unit;
        ValueType = valueType;
        ComparedCount = comparedCount;
        MismatchCount = mismatchCount;
        FirstMismatchSequence = firstMismatchSequence;
        MaxAbsoluteDelta = maxAbsoluteDelta;
        MaxAbsoluteDeltaSequence = maxAbsoluteDeltaSequence;
    }

    public Guid ChannelId { get; }

    public string Name { get; }

    public string? Unit { get; }

    public string ValueType { get; }

    public long ComparedCount { get; }

    public long MismatchCount { get; }

    public long? FirstMismatchSequence { get; }

    public double? MaxAbsoluteDelta { get; }

    public long? MaxAbsoluteDeltaSequence { get; }
}

public static class RecordingComparer
{
    public static RecordingComparison Compare(
        ITelemetryReader subject,
        IReadOnlyList<ChannelDefinition> subjectChannels,
        ITelemetryReader reference,
        IReadOnlyList<ChannelDefinition> referenceChannels,
        RecordingComparisonAlignment alignment = RecordingComparisonAlignment.Sequence,
        long? subjectAnchorSequence = null,
        long? referenceAnchorSequence = null,
        long? maximumTimeDifferenceNanoseconds = null)
    {
        ArgumentNullException.ThrowIfNull(subject);
        ArgumentNullException.ThrowIfNull(subjectChannels);
        ArgumentNullException.ThrowIfNull(reference);
        ArgumentNullException.ThrowIfNull(referenceChannels);

        if (subject.SampleCount == 0)
            throw new ArgumentOutOfRangeException(nameof(subject), "Recording contains no samples.");

        if (reference.SampleCount == 0)
            throw new ArgumentOutOfRangeException(nameof(reference), "Known-good recording contains no samples.");

        var subjectByName = Index(subjectChannels);
        var referenceByName = Index(referenceChannels);
        var onlyInSubject = subjectByName.Keys
            .Where(name => !referenceByName.ContainsKey(name))
            .OrderBy(name => name, StringComparer.Ordinal)
            .ToArray();
        var onlyInReference = referenceByName.Keys
            .Where(name => !subjectByName.ContainsKey(name))
            .OrderBy(name => name, StringComparer.Ordinal)
            .ToArray();

        var sharedNames = subjectByName.Keys
            .Where(referenceByName.ContainsKey)
            .OrderBy(name => name, StringComparer.Ordinal)
            .ToArray();
        var shared = new List<Accumulator>();
        var incompatibleChannels = new List<IncompatibleChannel>();
        foreach (var name in sharedNames)
        {
            var subjectChannel = subjectByName[name];
            var referenceChannel = referenceByName[name];
            var unitMismatch = !string.Equals(NormalizeUnit(subjectChannel.Unit), NormalizeUnit(referenceChannel.Unit), StringComparison.Ordinal);
            var valueTypeMismatch = subjectChannel.ValueType != referenceChannel.ValueType;
            if (unitMismatch || valueTypeMismatch)
            {
                incompatibleChannels.Add(new IncompatibleChannel(
                    name, subjectChannel.Unit, referenceChannel.Unit,
                    subjectChannel.ValueType, referenceChannel.ValueType, unitMismatch, valueTypeMismatch));
                continue;
            }

            shared.Add(new Accumulator(subjectChannel, referenceChannel));
        }

        ValidateAlignment(subject, reference, alignment, subjectAnchorSequence, referenceAnchorSequence, maximumTimeDifferenceNanoseconds);

        var compared = 0L;
        var matchedReferenceCount = 0L;
        switch (alignment)
        {
            case RecordingComparisonAlignment.Sequence:
                compared = Math.Min(subject.SampleCount, reference.SampleCount);
                for (var sequence = 0L; sequence < compared; sequence++)
                    Observe(subject, reference, shared, sequence, sequence);
                matchedReferenceCount = compared;
                break;
            case RecordingComparisonAlignment.Time:
                var subjectStartTime = subject.Read(0).Timestamp.UnixNanoseconds;
                var referenceStartTime = reference.Read(0).Timestamp.UnixNanoseconds;
                var referenceByTime = Enumerable.Range(0, checked((int)reference.SampleCount))
                    .Select(index => reference.Read(index))
                    .OrderBy(sample => sample.Timestamp.UnixNanoseconds)
                    .ThenBy(sample => sample.SequenceNumber)
                    .ToArray();
                var matchedReferenceSequences = new HashSet<long>();
                for (var sequence = 0L; sequence < subject.SampleCount; sequence++)
                {
                    var sample = subject.Read(sequence);
                    var elapsed = (decimal)sample.Timestamp.UnixNanoseconds - subjectStartTime;
                    var targetTime = (decimal)referenceStartTime + elapsed;
                    if (targetTime < referenceByTime[0].Timestamp.UnixNanoseconds ||
                        targetTime > referenceByTime[^1].Timestamp.UnixNanoseconds)
                        continue;

                    var nearest = FindNearest(referenceByTime, targetTime);
                    if (maximumTimeDifferenceNanoseconds is not null &&
                        Math.Abs(targetTime - nearest.Timestamp.UnixNanoseconds) > maximumTimeDifferenceNanoseconds.Value)
                        continue;

                    compared++;
                    matchedReferenceSequences.Add(nearest.SequenceNumber);
                    foreach (var accumulator in shared)
                        accumulator.Observe(sample.SequenceNumber, sample, nearest);
                }
                matchedReferenceCount = matchedReferenceSequences.Count;
                break;
            case RecordingComparisonAlignment.Event:
                for (var sequence = 0L; sequence < subject.SampleCount; sequence++)
                {
                    var referenceSequence = referenceAnchorSequence!.Value + sequence - subjectAnchorSequence!.Value;
                    if (referenceSequence < 0 || referenceSequence >= reference.SampleCount)
                        continue;
                    compared++;
                    Observe(subject, reference, shared, sequence, referenceSequence);
                }
                matchedReferenceCount = compared;
                break;
            default:
                throw new ArgumentOutOfRangeException(nameof(alignment));
        }

        var channels = shared
            .Select(accumulator => accumulator.ToDivergence(compared))
            .OrderByDescending(channel => channel.MismatchCount)
            .ThenBy(channel => channel.Name, StringComparer.Ordinal)
            .ToArray();

        return new RecordingComparison(
            subject.SampleCount,
            reference.SampleCount,
            compared,
            subject.SampleCount - compared,
            reference.SampleCount - matchedReferenceCount,
            maximumTimeDifferenceNanoseconds,
            onlyInSubject,
            onlyInReference,
            channels,
            incompatibleChannels.ToArray(),
            alignment,
            subjectAnchorSequence,
            referenceAnchorSequence);
    }

    private static void ValidateAlignment(
        ITelemetryReader subject,
        ITelemetryReader reference,
        RecordingComparisonAlignment alignment,
        long? subjectAnchorSequence,
        long? referenceAnchorSequence,
        long? maximumTimeDifferenceNanoseconds)
    {
        if (!Enum.IsDefined(alignment))
            throw new ArgumentOutOfRangeException(nameof(alignment));
        if (maximumTimeDifferenceNanoseconds < 0)
            throw new ArgumentOutOfRangeException(nameof(maximumTimeDifferenceNanoseconds), "Time tolerance must be non-negative.");
        if (alignment != RecordingComparisonAlignment.Time && maximumTimeDifferenceNanoseconds is not null)
            throw new ArgumentException("Time tolerance can only be used with time alignment.");

        if (alignment != RecordingComparisonAlignment.Event)
        {
            if (subjectAnchorSequence is not null || referenceAnchorSequence is not null)
                throw new ArgumentException("Event anchors can only be used with event alignment.");
            return;
        }

        if (subjectAnchorSequence is null || subjectAnchorSequence < 0 || subjectAnchorSequence >= subject.SampleCount)
            throw new ArgumentOutOfRangeException(nameof(subjectAnchorSequence), "Subject event anchor is outside the recording.");
        if (referenceAnchorSequence is null || referenceAnchorSequence < 0 || referenceAnchorSequence >= reference.SampleCount)
            throw new ArgumentOutOfRangeException(nameof(referenceAnchorSequence), "Reference event anchor is outside the recording.");
    }

    private static void Observe(
        ITelemetryReader subject,
        ITelemetryReader reference,
        IReadOnlyList<Accumulator> accumulators,
        long subjectSequence,
        long referenceSequence)
    {
        var left = subject.Read(subjectSequence);
        var right = reference.Read(referenceSequence);
        foreach (var accumulator in accumulators)
            accumulator.Observe(subjectSequence, left, right);
    }

    private static TelemetrySample FindNearest(TelemetrySample[] samples, decimal timestamp)
    {
        var low = 0;
        var high = samples.Length;
        while (low < high)
        {
            var middle = low + (high - low) / 2;
            if (samples[middle].Timestamp.UnixNanoseconds < timestamp)
                low = middle + 1;
            else
                high = middle;
        }

        if (low == 0)
            return samples[0];
        if (low == samples.Length)
            return samples[^1];

        var before = samples[low - 1];
        var after = samples[low];
        var beforeDistance = Math.Abs((decimal)timestamp - before.Timestamp.UnixNanoseconds);
        var afterDistance = Math.Abs((decimal)after.Timestamp.UnixNanoseconds - timestamp);
        return beforeDistance <= afterDistance ? before : after;
    }

    private static string? NormalizeUnit(string? unit) =>
        string.IsNullOrWhiteSpace(unit) ? null : unit.Trim();

    private static Dictionary<string, ChannelDefinition> Index(
        IReadOnlyList<ChannelDefinition> channels)
    {
        var map = new Dictionary<string, ChannelDefinition>(StringComparer.Ordinal);
        foreach (var channel in channels)
        {
            if (!map.ContainsKey(channel.Name))
                map.Add(channel.Name, channel);
        }

        return map;
    }

    private sealed class Accumulator
    {
        private readonly ChannelDefinition _subject;
        private readonly ChannelDefinition _reference;
        private long _mismatches;
        private long? _firstMismatch;
        private double? _maxDelta;
        private long? _maxDeltaSequence;

        public Accumulator(ChannelDefinition subject, ChannelDefinition reference)
        {
            _subject = subject;
            _reference = reference;
        }

        public void Observe(long sequence, TelemetrySample subject, TelemetrySample reference)
        {
            var left = subject.GetTypedValue(_subject.Id);
            var right = reference.GetTypedValue(_reference.Id);
            if (Same(left, right))
                return;

            _mismatches++;
            _firstMismatch ??= sequence;

            if (left is ChannelValue.Numeric subjectValue &&
                right is ChannelValue.Numeric referenceValue &&
                double.IsFinite(subjectValue.Value) &&
                double.IsFinite(referenceValue.Value))
            {
                var delta = Math.Abs(subjectValue.Value - referenceValue.Value);
                if (_maxDelta is null || delta > _maxDelta)
                {
                    _maxDelta = delta;
                    _maxDeltaSequence = sequence;
                }
            }
        }

        public ChannelDivergence ToDivergence(long comparedCount) =>
            new(
                _subject.Id,
                _subject.Name,
                _subject.Unit,
                _subject.ValueType.ToString(),
                comparedCount,
                _mismatches,
                _firstMismatch,
                _maxDelta,
                _maxDeltaSequence);

        private static bool Same(ChannelValue? left, ChannelValue? right)
        {
            if (left is null || right is null)
                return left is null && right is null;

            return (left, right) switch
            {
                (ChannelValue.Numeric a, ChannelValue.Numeric b) =>
                    a.Value.Equals(b.Value) || (double.IsNaN(a.Value) && double.IsNaN(b.Value)),
                (ChannelValue.Boolean a, ChannelValue.Boolean b) => a.Value == b.Value,
                (ChannelValue.Categorical a, ChannelValue.Categorical b) =>
                    string.Equals(a.Value, b.Value, StringComparison.Ordinal),
                _ => false,
            };
        }
    }
}
