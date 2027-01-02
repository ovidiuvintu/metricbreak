using System.Globalization;
using MetricBreak.Domain.Breakpoints;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Triage;

internal static class TriageAuditRuleDescription
{
    internal static string Describe(CsvTriageRule rule)
    {
        var definition = rule switch
        {
            CsvTriageRule.Condition condition => Condition(condition),
            CsvTriageRule.MissingData missing => $"{missing.ChannelName ?? "Timestamp"} missing longer than {N(missing.MinimumSeconds)} s",
            CsvTriageRule.ChannelPresence presence => $"{presence.ChannelName} {(presence.Required ? "is present" : "is absent")}",
            CsvTriageRule.SampleCount count => $"Samples {(count.AtLeast ? "≥" : "≤")} {count.Count.ToString(CultureInfo.InvariantCulture)}",
            CsvTriageRule.Duration duration => $"Recorded span {(duration.AtLeast ? "≥" : "≤")} {N(duration.Seconds)} s",
            CsvTriageRule.MissingRows missing => $"Missing rows ≥ {missing.MinimumCount.ToString(CultureInfo.InvariantCulture)}",
            CsvTriageRule.DuplicateTimestamps duplicate => $"Duplicate timestamp groups ≥ {duplicate.MinimumCount.ToString(CultureInfo.InvariantCulture)}",
            CsvTriageRule.FrozenChannel frozen => $"{frozen.ChannelName} unchanged longer than {N(frozen.MinimumSeconds)} s",
            CsvTriageRule.FrozenRow frozen => $"Row unchanged longer than {N(frozen.MinimumSeconds)} s",
            _ => "Unrecognized rule",
        };
        return string.IsNullOrWhiteSpace(rule.Name) ? definition : $"{rule.Name} — {definition}";
    }

    private static string Condition(CsvTriageRule.Condition rule)
    {
        var op = rule.Operator switch
        {
            ComparisonOperator.GreaterThan => ">",
            ComparisonOperator.GreaterThanOrEqual => "≥",
            ComparisonOperator.LessThan => "<",
            ComparisonOperator.LessThanOrEqual => "≤",
            ComparisonOperator.Equal => "=",
            ComparisonOperator.NotEqual => "≠",
            _ => rule.Operator.ToString(),
        };
        var unit = rule.ExpectedUnit is null ? "" : $" [{rule.ExpectedUnit}]";
        var value = rule.Value ?? N(rule.Threshold);
        var text = rule.Operator == ComparisonOperator.Changed ? $"{rule.ChannelName}{unit} changed" :
            $"{rule.ChannelName}{unit} {op} {value}";
        if (rule.Stateful is { } options)
        {
            if (options.Kind == StatefulConditionKind.RateOfChange)
                text = $"{rule.ChannelName}{unit} {(options.UseAbsoluteRate ? "absolute " : "")}rate of change {op} {value}/s; lookback {options.LookbackSamples} samples";
            else if (options.Kind == StatefulConditionKind.Flatline)
                text = $"{rule.ChannelName}{unit} flatline; tolerance {N(options.FlatlineTolerance)}; window {options.MinWindowSamples} samples; ignore zero {options.IgnoreZeroValues}";
            if (options.MinHoldSamples is int samples) text += $"; hold ≥ {samples} samples";
            if (options.MinHoldSeconds is double seconds) text += $"; hold ≥ {N(seconds)} s";
        }
        return rule.Gate is null ? text : $"{text} AND ({Condition(rule.Gate)})";
    }

    private static string N(double value) => value.ToString("R", CultureInfo.InvariantCulture);
}
