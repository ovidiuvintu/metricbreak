using System.Security.Cryptography;
using System.Text;
using MetricBreak.Domain.Breakpoints;

namespace MetricBreak.Domain.Anomalies;

/// <summary>Creates stable, optional breakpoint proposals only where existing models express the finding.</summary>
public static class BreakpointSuggestionFactory
{
    public static IBreakpoint? Create(string suggestionId, IAnomalyEvidence evidence, AnomalyScanOptions options)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(suggestionId);
        ArgumentNullException.ThrowIfNull(evidence);
        ArgumentNullException.ThrowIfNull(options);
        var id = StableId(suggestionId);

        return evidence switch
        {
            SpikeEvidence spike => new ConditionalBreakpoint(id, spike.ChannelId,
                spike.Direction == SpikeDirection.AboveBaseline ? ComparisonOperator.GreaterThan : ComparisonOperator.LessThan,
                Midpoint(spike.BaselineMedian, spike.PeakValue)),
            FlatlineEvidence flatline => new ConditionalBreakpoint(id, flatline.ChannelId,
                ComparisonOperator.Equal, flatline.RepresentativeValue,
                stateful: new StatefulBreakpointOptions(StatefulConditionKind.Flatline,
                    MinHoldSamples: options.MinimumFlatlineSamples,
                    FlatlineTolerance: flatline.Tolerance,
                    IgnoreZeroValues: false,
                    MinWindowSamples: options.MinimumFlatlineSamples)),
            StepChangeEvidence step => new ConditionalBreakpoint(id, step.ChannelId,
                step.Direction == StepChangeDirection.Upward ? ComparisonOperator.GreaterThan : ComparisonOperator.LessThan,
                Midpoint(step.PreviousBaseline, step.NewBaseline),
                stateful: new StatefulBreakpointOptions(MinHoldSamples: options.StepChangePersistenceSamples)),
            ChannelDropoutEvidence dropout => MissingBreakpoint(id, dropout.ChannelId, dropout.ObservedDurationNanoseconds),
            RecordingGapEvidence gap => MissingBreakpoint(id, null, gap.ObservedIntervalNanoseconds),
            _ => throw new ArgumentException($"Unsupported anomaly evidence type {evidence.GetType().Name}.", nameof(evidence)),
        };
    }

    private static MissingDataBreakpoint? MissingBreakpoint(Guid id, Guid? channelId, decimal? durationNanoseconds)
    {
        if (durationNanoseconds is not > 0)
            return null;
        var seconds = (double)(durationNanoseconds.Value / 1_000_000_000m);
        return double.IsFinite(seconds) && seconds > 0
            ? new MissingDataBreakpoint(id, seconds, channelId)
            : null;
    }

    private static double Midpoint(double first, double second) => first / 2 + second / 2;

    private static Guid StableId(string suggestionId)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes("MetricBreak.BreakpointSuggestion.v1:" + suggestionId));
        return new Guid(bytes.AsSpan(0, 16));
    }
}
