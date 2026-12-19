using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Breakpoints;

public sealed class FrozenRowDetector(IReadOnlyList<ChannelDefinition> channels, double minimumSeconds)
{
    private readonly double _minimumNanoseconds = Math.Round(minimumSeconds * 1_000_000_000d, MidpointRounding.AwayFromZero);
    private TelemetrySample? _anchor;
    private TelemetryTimestamp _previousTimestamp;
    private bool _fired;

    public long LongestRunNanoseconds { get; private set; }

    public FrozenRowHit? Observe(TelemetrySample sample, bool discontinuity = false)
    {
        if (discontinuity)
        {
            _anchor = null;
            _fired = false;
        }
        if (_anchor is null ||
            sample.Timestamp.UnixNanoseconds == _previousTimestamp.UnixNanoseconds ||
            !SameRow(_anchor, sample))
        {
            _anchor = sample;
            _previousTimestamp = sample.Timestamp;
            _fired = false;
            return null;
        }

        _previousTimestamp = sample.Timestamp;
        var difference = (Int128)sample.Timestamp.UnixNanoseconds - _anchor.Timestamp.UnixNanoseconds;
        if (difference <= 0)
            return null;

        var elapsed = (long)Int128.Min(difference, long.MaxValue);
        LongestRunNanoseconds = Math.Max(LongestRunNanoseconds, elapsed);
        if (_fired || elapsed <= _minimumNanoseconds)
            return null;

        _fired = true;
        return new FrozenRowHit(_anchor.SequenceNumber, _anchor.Timestamp, elapsed);
    }

    private bool SameRow(TelemetrySample anchor, TelemetrySample sample)
    {
        foreach (var channel in channels)
        {
            if (PresentValue(channel, anchor.GetTypedValue(channel.Id)) !=
                PresentValue(channel, sample.GetTypedValue(channel.Id)))
                return false;
        }

        return true;
    }

    public static ChannelValue? PresentValue(ChannelDefinition channel, ChannelValue? value) => value switch
    {
        ChannelValue.Numeric number when channel.ValueType == ChannelValueType.Numeric &&
            double.IsFinite(number.Value) => number,
        ChannelValue.Boolean boolean when channel.ValueType == ChannelValueType.Boolean => boolean,
        ChannelValue.Categorical text when channel.ValueType == ChannelValueType.Categorical &&
            text.Value.Length > 0 => text,
        _ => null,
    };
}

public readonly record struct FrozenRowHit(
    long StartSequence, TelemetryTimestamp StartTimestamp, long ElapsedNanoseconds);
