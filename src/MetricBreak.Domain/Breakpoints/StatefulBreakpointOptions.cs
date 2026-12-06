using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Breakpoints;

public sealed record StatefulBreakpointOptions(
    StatefulConditionKind Kind = StatefulConditionKind.None,
    int? MinHoldSamples = null,
    double? MinHoldSeconds = null,
    int LookbackSamples = 1,
    bool UseAbsoluteRate = false,
    double FlatlineTolerance = 0,
    bool IgnoreZeroValues = true,
    int MinWindowSamples = 10)
{
    internal bool RequiresHistory => Kind != StatefulConditionKind.None ||
        MinHoldSamples.HasValue || MinHoldSeconds.HasValue;

    public void Validate(ComparisonOperator comparisonOperator,
        ChannelValueType? channelType = null)
    {
        if (!Enum.IsDefined(Kind) || MinHoldSamples is <= 0 ||
            MinHoldSeconds is double seconds && (!double.IsFinite(seconds) || seconds < 0) ||
            LookbackSamples <= 0 || MinWindowSamples <= 0 ||
            !double.IsFinite(FlatlineTolerance) || FlatlineTolerance < 0)
            throw new ArgumentException("Stateful breakpoint options must have positive sample counts and finite, nonnegative durations and tolerance.");

        if (Kind != StatefulConditionKind.None && channelType is not null and not ChannelValueType.Numeric)
            throw new ArgumentException("Rate of change and flatline require a numeric channel.");

        if (RequiresHistory && comparisonOperator is (ComparisonOperator.Changed or ComparisonOperator.RisingEdge or ComparisonOperator.FallingEdge))
            throw new ArgumentException("Stateful breakpoints require a threshold comparison operator.");
    }
}
