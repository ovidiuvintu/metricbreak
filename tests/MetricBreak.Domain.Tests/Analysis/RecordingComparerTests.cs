using MetricBreak.Domain.Analysis;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Domain.Tests.Analysis;

public sealed class RecordingComparerTests
{
    [Fact]
    public void Compare_ReportsTheFirstMismatchAndChannelsMissingFromEitherSide()
    {
        var subjectPressure = new ChannelDefinition(Guid.NewGuid(), "Pressure", "psi");
        var subjectOnly = new ChannelDefinition(Guid.NewGuid(), "Rate", null);
        var referencePressure = new ChannelDefinition(Guid.NewGuid(), "Pressure", "psi");
        var referenceOnly = new ChannelDefinition(Guid.NewGuid(), "Stage", null, ChannelValueType.Categorical);

        var subject = new InMemoryTelemetryReader(Guid.NewGuid(),
        [
            Numeric(0, subjectPressure.Id, 1d, subjectOnly.Id, 10d),
            Numeric(1, subjectPressure.Id, 2d, subjectOnly.Id, 10d),
            Numeric(2, subjectPressure.Id, 3d, subjectOnly.Id, 10d),
        ]);
        var reference = new InMemoryTelemetryReader(Guid.NewGuid(),
        [
            Mixed(0, referencePressure.Id, 1, referenceOnly.Id, "Pad"),
            Mixed(1, referencePressure.Id, 9, referenceOnly.Id, "Pad"),
        ]);

        var comparison = RecordingComparer.Compare(
            subject,
            [subjectPressure, subjectOnly],
            reference,
            [referencePressure, referenceOnly]);

        Assert.Equal(3, comparison.SubjectSampleCount);
        Assert.Equal(2, comparison.ReferenceSampleCount);
        Assert.Equal(2, comparison.ComparedSampleCount);
        Assert.Equal(["Rate"], comparison.OnlyInSubject);
        Assert.Equal(["Stage"], comparison.OnlyInReference);

        var pressure = Assert.Single(comparison.Channels);
        Assert.Equal(subjectPressure.Id, pressure.ChannelId);
        Assert.Equal(1, pressure.MismatchCount);
        Assert.Equal(1, pressure.FirstMismatchSequence);
        Assert.Equal(7, pressure.MaxAbsoluteDelta);
        Assert.Equal(1, pressure.MaxAbsoluteDeltaSequence);
    }

    [Fact]
    public void Compare_MatchingRecordingsHaveNoMismatches()
    {
        var left = new ChannelDefinition(Guid.NewGuid(), "Pressure", null);
        var right = new ChannelDefinition(Guid.NewGuid(), "Pressure", null);
        var subject = new InMemoryTelemetryReader(Guid.NewGuid(),
        [
            Numeric(0, left.Id, 4d),
            Numeric(1, left.Id, 5d),
        ]);
        var reference = new InMemoryTelemetryReader(Guid.NewGuid(),
        [
            Numeric(0, right.Id, 4d),
            Numeric(1, right.Id, 5d),
        ]);

        var comparison = RecordingComparer.Compare(subject, [left], reference, [right]);
        var channel = Assert.Single(comparison.Channels);

        Assert.Equal(0, channel.MismatchCount);
        Assert.Null(channel.FirstMismatchSequence);
        Assert.Empty(comparison.OnlyInSubject);
        Assert.Empty(comparison.OnlyInReference);
    }

    [Fact]
    public void Compare_ExcludesIncompatibleUnitsAndValueTypes()
    {
        var subjectChannels = new[]
        {
            new ChannelDefinition(Guid.NewGuid(), "Good", " psi "),
            new ChannelDefinition(Guid.NewGuid(), "Units", "psi"),
            new ChannelDefinition(Guid.NewGuid(), "Missing", null),
            new ChannelDefinition(Guid.NewGuid(), "Type", null, ChannelValueType.Boolean),
            new ChannelDefinition(Guid.NewGuid(), "Both", "bar", ChannelValueType.Boolean),
            new ChannelDefinition(Guid.NewGuid(), "Unknown", null),
        };
        var referenceChannels = new[]
        {
            new ChannelDefinition(Guid.NewGuid(), "Good", "psi"),
            new ChannelDefinition(Guid.NewGuid(), "Units", "bar"),
            new ChannelDefinition(Guid.NewGuid(), "Missing", "psi"),
            new ChannelDefinition(Guid.NewGuid(), "Type", null, ChannelValueType.Categorical),
            new ChannelDefinition(Guid.NewGuid(), "Both", "psi", ChannelValueType.Numeric),
            new ChannelDefinition(Guid.NewGuid(), "Unknown", "  "),
        };
        var subject = new InMemoryTelemetryReader(Guid.NewGuid(),
            [Numeric(0, subjectChannels[0].Id, 5d, subjectChannels[5].Id, 2d)]);
        var reference = new InMemoryTelemetryReader(Guid.NewGuid(),
            [Numeric(0, referenceChannels[0].Id, 7d, referenceChannels[5].Id, 2d)]);

        foreach (var alignment in new[] { RecordingComparisonAlignment.Sequence, RecordingComparisonAlignment.Time, RecordingComparisonAlignment.Event })
        {
            var comparison = RecordingComparer.Compare(subject, subjectChannels, reference, referenceChannels, alignment,
                alignment == RecordingComparisonAlignment.Event ? 0 : null,
                alignment == RecordingComparisonAlignment.Event ? 0 : null);
            Assert.Equal(2, comparison.Channels.Count);
            var good = Assert.Single(comparison.Channels, channel => channel.Name == "Good");
            Assert.Equal(1, good.MismatchCount);
            Assert.Equal(2, good.MaxAbsoluteDelta);
            Assert.Equal(0, Assert.Single(comparison.Channels, channel => channel.Name == "Unknown").MismatchCount);
            Assert.Equal(4, comparison.IncompatibleChannels.Count);
            var units = Assert.Single(comparison.IncompatibleChannels, channel => channel.Name == "Units");
            Assert.True(units.UnitMismatch);
            Assert.False(units.ValueTypeMismatch);
            Assert.Equal("psi", units.SubjectUnit);
            Assert.Equal("bar", units.ReferenceUnit);
            Assert.True(Assert.Single(comparison.IncompatibleChannels, channel => channel.Name == "Missing").UnitMismatch);
            var types = Assert.Single(comparison.IncompatibleChannels, channel => channel.Name == "Type");
            Assert.False(types.UnitMismatch);
            Assert.True(types.ValueTypeMismatch);
            Assert.Equal(ChannelValueType.Boolean, types.SubjectValueType);
            Assert.Equal(ChannelValueType.Categorical, types.ReferenceValueType);
            var both = Assert.Single(comparison.IncompatibleChannels, channel => channel.Name == "Both");
            Assert.True(both.UnitMismatch);
            Assert.True(both.ValueTypeMismatch);
        }
    }

    [Theory]
    [InlineData("psi", "PSI")]
    [InlineData("kPa", "kpa")]
    public void Compare_UnitLabelsAreCaseSensitive(string subjectUnit, string referenceUnit)
    {
        var left = new ChannelDefinition(Guid.NewGuid(), "Pressure", subjectUnit);
        var right = new ChannelDefinition(Guid.NewGuid(), "Pressure", referenceUnit);
        var subject = new InMemoryTelemetryReader(Guid.NewGuid(), [Numeric(0, left.Id, 1d)]);
        var reference = new InMemoryTelemetryReader(Guid.NewGuid(), [Numeric(0, right.Id, 1d)]);
        var comparison = RecordingComparer.Compare(subject, [left], reference, [right]);
        Assert.Empty(comparison.Channels);
        Assert.True(Assert.Single(comparison.IncompatibleChannels).UnitMismatch);
    }

    [Fact]
    public void Compare_TimeAlignmentMatchesNearestElapsedTimestamps()
    {
        var subjectChannel = new ChannelDefinition(Guid.NewGuid(), "Pressure", null);
        var referenceChannel = new ChannelDefinition(Guid.NewGuid(), "Pressure", null);
        var subject = new InMemoryTelemetryReader(Guid.NewGuid(),
        [
            TimedNumeric(0, 100, subjectChannel.Id, 1d),
            TimedNumeric(1, 240, subjectChannel.Id, 2d),
        ]);
        var reference = new InMemoryTelemetryReader(Guid.NewGuid(),
        [
            TimedNumeric(0, 10, referenceChannel.Id, 1d),
            TimedNumeric(1, 110, referenceChannel.Id, 2d),
            TimedNumeric(2, 210, referenceChannel.Id, 99d),
        ]);

        var comparison = RecordingComparer.Compare(
            subject, [subjectChannel], reference, [referenceChannel], RecordingComparisonAlignment.Time);

        Assert.Equal(RecordingComparisonAlignment.Time, comparison.Alignment);
        Assert.Equal(2, comparison.ComparedSampleCount);
        Assert.Equal(0, Assert.Single(comparison.Channels).MismatchCount);
    }

    [Fact]
    public void Compare_TimeAlignmentRejectsExtrapolationAndAppliesInclusiveTolerance()
    {
        var left = new ChannelDefinition(Guid.NewGuid(), "Pressure", null);
        var right = new ChannelDefinition(Guid.NewGuid(), "Pressure", null);
        var subject = new InMemoryTelemetryReader(Guid.NewGuid(),
        [
            TimedNumeric(0, 1000, left.Id, 1d),
            TimedNumeric(1, 950, left.Id, 100d),
            TimedNumeric(2, 1050, left.Id, 1d),
            TimedNumeric(3, 1060, left.Id, 100d),
            TimedNumeric(4, 1100, left.Id, 2d),
            TimedNumeric(5, 1201, left.Id, 100d),
        ]);
        var reference = new InMemoryTelemetryReader(Guid.NewGuid(),
        [
            TimedNumeric(0, 5000, right.Id, 1d),
            TimedNumeric(1, 5100, right.Id, 2d),
            TimedNumeric(2, 5200, right.Id, 3d),
        ]);

        var comparison = RecordingComparer.Compare(subject, [left], reference, [right],
            RecordingComparisonAlignment.Time, maximumTimeDifferenceNanoseconds: 50);

        Assert.Equal(4, comparison.ComparedSampleCount);
        Assert.Equal(2, comparison.UnmatchedSubjectSampleCount);
        Assert.Equal(1, comparison.UnmatchedReferenceSampleCount);
        Assert.Equal(50, comparison.MaximumTimeDifferenceNanoseconds);
        var channel = Assert.Single(comparison.Channels);
        Assert.Equal(4, channel.ComparedCount);
        Assert.Equal(1, channel.MismatchCount);
        Assert.Equal(3, channel.FirstMismatchSequence);

        var exactOnly = RecordingComparer.Compare(subject, [left], reference, [right],
            RecordingComparisonAlignment.Time, maximumTimeDifferenceNanoseconds: 0);
        Assert.Equal(2, exactOnly.ComparedSampleCount);
        Assert.Equal(4, exactOnly.UnmatchedSubjectSampleCount);
        Assert.Equal(1, exactOnly.UnmatchedReferenceSampleCount);
        Assert.Equal(0, Assert.Single(exactOnly.Channels).MismatchCount);

        var unrestricted = RecordingComparer.Compare(subject, [left], reference, [right], RecordingComparisonAlignment.Time);
        Assert.Equal(4, unrestricted.ComparedSampleCount);
        Assert.Equal(2, unrestricted.UnmatchedSubjectSampleCount);
    }

    [Fact]
    public void Compare_RejectsInvalidTimeTolerance()
    {
        var channel = new ChannelDefinition(Guid.NewGuid(), "Pressure", null);
        var reader = new InMemoryTelemetryReader(Guid.NewGuid(), [Numeric(0, channel.Id, 1d)]);
        Assert.Throws<ArgumentOutOfRangeException>(() => RecordingComparer.Compare(
            reader, [channel], reader, [channel], RecordingComparisonAlignment.Time, maximumTimeDifferenceNanoseconds: -1));
        Assert.Throws<ArgumentException>(() => RecordingComparer.Compare(
            reader, [channel], reader, [channel], maximumTimeDifferenceNanoseconds: 0));
    }

    [Fact]
    public void Compare_EventAlignmentUsesRelativeSampleOffsetAndCountsOverlap()
    {
        var subjectChannel = new ChannelDefinition(Guid.NewGuid(), "Pressure", null);
        var referenceChannel = new ChannelDefinition(Guid.NewGuid(), "Pressure", null);
        var subject = new InMemoryTelemetryReader(Guid.NewGuid(),
        [
            Numeric(0, subjectChannel.Id, 0d),
            Numeric(1, subjectChannel.Id, 1d),
            Numeric(2, subjectChannel.Id, 2d),
        ]);
        var reference = new InMemoryTelemetryReader(Guid.NewGuid(),
        [
            Numeric(0, referenceChannel.Id, 1d),
            Numeric(1, referenceChannel.Id, 2d),
        ]);

        var comparison = RecordingComparer.Compare(
            subject,
            [subjectChannel],
            reference,
            [referenceChannel],
            RecordingComparisonAlignment.Event,
            subjectAnchorSequence: 1,
            referenceAnchorSequence: 0);

        Assert.Equal(2, comparison.ComparedSampleCount);
        Assert.Equal(1, comparison.UnmatchedSubjectSampleCount);
        Assert.Equal(0, comparison.UnmatchedReferenceSampleCount);
        Assert.Equal(RecordingComparisonAlignment.Event, comparison.Alignment);
        Assert.Equal(1, comparison.SubjectAnchorSequence);
        Assert.Equal(0, comparison.ReferenceAnchorSequence);
        Assert.Equal(0, Assert.Single(comparison.Channels).MismatchCount);
    }

    private static TelemetrySample TimedNumeric(long sequence, long timestamp, Guid channelId, double value) =>
        new(sequence, new TelemetryTimestamp(timestamp), new Dictionary<Guid, double?> { [channelId] = value });

    private static TelemetrySample Numeric(long sequence, params object[] pairs)
    {
        var values = new Dictionary<Guid, double?>();
        for (var index = 0; index < pairs.Length; index += 2)
            values[(Guid)pairs[index]] = (double)pairs[index + 1];

        return new TelemetrySample(sequence, new TelemetryTimestamp(sequence), values);
    }

    private static TelemetrySample Mixed(
        long sequence,
        Guid pressureId,
        double pressure,
        Guid stageId,
        string stage)
    {
        return TelemetrySample.FromTypedValues(
            sequence,
            new TelemetryTimestamp(sequence),
            new Dictionary<Guid, ChannelValue?>
            {
                [pressureId] = new ChannelValue.Numeric(pressure),
                [stageId] = new ChannelValue.Categorical(stage),
            });
    }
}
