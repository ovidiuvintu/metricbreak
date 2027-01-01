using System.Globalization;
using MetricBreak.Api.Analysis;
using MetricBreak.Domain.Breakpoints;
using static MetricBreak.Api.Investigations.InvestigationExportData;

namespace MetricBreak.Api.Investigations;

/// <summary>Shared pinned-hit description and evidence window policy for HTML and Excel.</summary>
internal static class InvestigationAuditEvidence
{
    internal static BreakpointExportSnapshot? Rule(ExportedInvestigation investigation) =>
        investigation.Session.BreakpointHit?.BreakpointId is Guid id
            ? investigation.Breakpoints.FirstOrDefault(rule => rule.BreakpointId == id) : null;

    internal static string? PrimaryTitle(ExportedInvestigation investigation, BreakpointExportSnapshot? rule)
    {
        var hit = investigation.Session.BreakpointHit;
        return hit is null ? null : TextOr(hit.Label, rule is null ? "Saved breakpoint hit" :
            rule.Conditions is { Count: > 0 } ? $"Composite {rule.Operator.ToUpperInvariant()} breakpoint" :
            DescribeCondition(rule.ChannelName, rule.Operator, rule.Threshold, rule.Value, rule.Stateful, investigation));
    }

    internal static InvestigationBookmarkSnapshot? PrimaryBookmark(
        IReadOnlyList<InvestigationBookmarkSnapshot> bookmarks, long focus, long sampleCount) =>
        bookmarks.FirstOrDefault(bookmark => bookmark.SampleSequence == focus &&
            bookmark.Chart is { } view && TryResolveWindow(focus, view, sampleCount, out var start, out var count) &&
            focus >= start && focus - start < count);

    internal static bool TryResolveEvidenceWindow(
        long sequence, BookmarkChartSnapshot? chart, long sampleCount, bool primary,
        out long start, out int count)
    {
        if (!TryResolveWindow(sequence, chart, sampleCount, out start, out count))
            return false;
        // Preserve valid saved windows. With no saved primary window, include
        // sufficient context to observe a typical recovery (never invent samples).
        if (primary && chart is null && sequence >= 0 && sequence < sampleCount)
        {
            start = sampleCount <= 250 ? 0 : Math.Max(0, sequence - 60);
            count = (int)Math.Min(sampleCount - start, sampleCount <= 250 ? sampleCount : sequence - start + 121);
        }
        return true;
    }

    internal static string RuleDefinition(ExportedInvestigation investigation, BreakpointExportSnapshot? rule)
    {
        if (rule is null) return "Saved breakpoint definition unavailable.";
        var state = rule.IsEnabled ? "Enabled when saved" : "Disabled when saved";
        if (rule.Conditions is { Count: > 0 } clauses)
            return state + " · Composite " + rule.Operator.ToUpperInvariant() + ": " +
                string.Join(" ; ", clauses.Select(clause => DescribeCondition(clause.ChannelName, clause.Operator,
                    clause.Threshold, clause.Value, clause.Stateful, investigation)));
        return state + " · " + DescribeCondition(rule.ChannelName, rule.Operator, rule.Threshold, rule.Value, rule.Stateful, investigation);
    }

    internal static string DescribeCondition(
        string channel, string op, double threshold, string? value, StatefulBreakpointOptions? stateful, ExportedInvestigation investigation)
    {
        static string Exact(double number) => number.ToString("R", CultureInfo.InvariantCulture);

        var scope = TextOr(channel, InvestigationPresentation.Text(investigation, "Recording", "Treatment"));
        switch (op)
        {
            case FrozenRowBreakpoint.OperatorName:
                return $"Frozen Row: all channels unchanged for more than {Exact(threshold)} seconds";
            case MissingDataBreakpoint.OperatorName:
                return string.IsNullOrWhiteSpace(channel)
                    ? $"{InvestigationPresentation.Text(investigation, "Recording", "Treatment")} timestamp gap longer than {Exact(threshold)} seconds"
                    : $"{scope} missing for more than {Exact(threshold)} seconds";
            case TimelineBreakpoint.EventOperatorName:
                return $"Event: {TextOr(value, "Any")}";
            case TimelineBreakpoint.StageOperatorName:
                return $"{InvestigationPresentation.Text(investigation, "Stage", "Treatment stage")}: {TextOr(value, "Any")}";
        }

        var mode = stateful?.Kind ?? StatefulConditionKind.None;
        var comparison = Enum.TryParse<ComparisonOperator>(op, ignoreCase: true, out var parsed)
            ? BreakpointDescription.Symbol(parsed)
            : op;
        var operand = parsed == ComparisonOperator.Changed ? "" : $" {value ?? Exact(threshold)}";
        var description = mode switch
        {
            StatefulConditionKind.RateOfChange =>
                $"{scope} {(stateful!.UseAbsoluteRate ? "absolute" : "signed")} rate of change {comparison}{operand} per second",
            StatefulConditionKind.Flatline => $"{scope} flatline",
            _ => $"{scope} {comparison}{operand}",
        };
        var settings = new List<string>();
        if (stateful?.MinHoldSeconds is double seconds)
            settings.Add($"Minimum hold: {Exact(seconds)} seconds");
        if (stateful?.MinHoldSamples is int samples)
            settings.Add($"Minimum hold samples: {samples.ToString(CultureInfo.InvariantCulture)}");
        if (mode == StatefulConditionKind.RateOfChange)
            settings.Add($"Lookback samples: {stateful!.LookbackSamples.ToString(CultureInfo.InvariantCulture)}");
        if (mode == StatefulConditionKind.Flatline)
        {
            settings.Add($"Tolerance: {Exact(stateful!.FlatlineTolerance)}");
            settings.Add($"Minimum window samples: {stateful.MinWindowSamples.ToString(CultureInfo.InvariantCulture)}");
            settings.Add($"Ignore zero values: {(stateful.IgnoreZeroValues ? "Yes" : "No")}");
        }

        return settings.Count == 0 ? description : $"{description} ({string.Join(" · ", settings)})";
    }

    private static string TextOr(string? value, string fallback) => string.IsNullOrWhiteSpace(value) ? fallback : value;
}
