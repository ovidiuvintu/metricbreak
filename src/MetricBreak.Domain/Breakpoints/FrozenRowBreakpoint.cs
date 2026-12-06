using MetricBreak.Domain.Recordings;

namespace MetricBreak.Domain.Breakpoints;

public sealed class FrozenRowBreakpoint : IBreakpoint
{
    public const string OperatorName = "FrozenRow";

    public FrozenRowBreakpoint(Guid id, double minimumSeconds, IReadOnlyList<ChannelDefinition> channels)
    {
        if (id == Guid.Empty)
            throw new ArgumentException("Breakpoint ID cannot be empty.", nameof(id));
        if (!double.IsFinite(minimumSeconds) || minimumSeconds <= 0 ||
            minimumSeconds * 1_000_000_000d >= long.MaxValue)
            throw new ArgumentOutOfRangeException(nameof(minimumSeconds), "Duration must be positive and fit in nanoseconds.");
        if (channels.Count == 0)
            throw new ArgumentException("Frozen Row requires at least one channel.", nameof(channels));

        Id = id;
        MinimumSeconds = minimumSeconds;
        Channels = Array.AsReadOnly(channels.ToArray());
    }

    public Guid Id { get; }
    public double MinimumSeconds { get; }
    public IReadOnlyList<ChannelDefinition> Channels { get; }
}
