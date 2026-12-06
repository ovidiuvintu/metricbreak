
using MetricBreak.Domain.Breakpoints;

namespace MetricBreak.Api.Breakpoints;

public sealed record BreakpointResponse(
    Guid BreakpointId,
    Guid ChannelId,
    string Operator,
    double Threshold,
    bool IsEnabled,
    string? Value = null,
    StatefulBreakpointOptions? Stateful = null);

