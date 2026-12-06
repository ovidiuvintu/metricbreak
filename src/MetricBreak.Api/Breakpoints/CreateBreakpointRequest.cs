using MetricBreak.Domain.Breakpoints;

namespace MetricBreak.Api.Breakpoints;

public sealed record CreateBreakpointRequest(
    Guid ChannelId,
    string Operator,
    double Threshold,
    string? Value = null,
    StatefulBreakpointOptions? Stateful = null);
