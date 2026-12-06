
using MetricBreak.Domain.Breakpoints;

namespace MetricBreak.Api.Breakpoints;

public static class BreakpointResponseMapper
{
    public static BreakpointResponse Map(
        ConditionalBreakpoint breakpoint,
        bool isEnabled)
    {
        ArgumentNullException.ThrowIfNull(breakpoint);

        return new BreakpointResponse(
            BreakpointId: breakpoint.Id,
            ChannelId: breakpoint.ChannelId,
            Operator: breakpoint.Operator.ToString(),
            Threshold: breakpoint.Threshold,
            IsEnabled: isEnabled,
            Value: BreakpointValueParser.ToWire(breakpoint.ExpectedValue),
            Stateful: breakpoint.Stateful);
    }

    public static BreakpointResponse Map(
        MissingDataBreakpoint breakpoint,
        bool isEnabled)
    {
        ArgumentNullException.ThrowIfNull(breakpoint);

        return new BreakpointResponse(
            BreakpointId: breakpoint.Id,
            ChannelId: breakpoint.ChannelId ?? Guid.Empty,
            Operator: MissingDataBreakpoint.OperatorName,
            Threshold: breakpoint.MinimumSeconds,
            IsEnabled: isEnabled);
    }

    public static BreakpointResponse Map(FrozenRowBreakpoint breakpoint, bool isEnabled) =>
        new(breakpoint.Id, Guid.Empty, FrozenRowBreakpoint.OperatorName, breakpoint.MinimumSeconds, isEnabled);

    public static BreakpointResponse Map(
        TimelineBreakpoint breakpoint,
        bool isEnabled)
    {
        ArgumentNullException.ThrowIfNull(breakpoint);

        return new BreakpointResponse(
            BreakpointId: breakpoint.Id,
            ChannelId: Guid.Empty,
            Operator: breakpoint.OperatorName,
            Threshold: 0,
            IsEnabled: isEnabled,
            Value: breakpoint.Name);
    }
}

