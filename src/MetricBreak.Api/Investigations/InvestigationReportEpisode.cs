using System.Globalization;
using MetricBreak.Api.Recordings;
using MetricBreak.Api.Sessions;
using MetricBreak.Domain.Breakpoints;
using static MetricBreak.Api.Investigations.InvestigationExportData;

namespace MetricBreak.Api.Investigations;

/// <summary>
/// Describes the observed matching run around a saved hit, not a new breakpoint hit
/// search. Only uncomplicated numeric inequality rules have a report interval.
/// No time is invented for absent observations or beyond the included evidence.
/// </summary>
internal sealed record InvestigationReportEpisode(
    RecordingSampleChannelResponse Channel,
    double Threshold,
    ComparisonOperator Operator,
    int FirstIndex,
    int LastIndex,
    int? ClearIndex,
    int ExtremeIndex,
    double ExtremeValue,
    bool StartKnown,
    decimal? DurationSeconds)
{
    internal bool Complete => StartKnown && ClearIndex.HasValue && DurationSeconds.HasValue;

    internal static InvestigationReportEpisode? Measure(
        BreakpointExportSnapshot? rule,
        RecordingSampleWindowResponse window,
        long focusSequence)
    {
        if (rule is null || rule.Conditions is { Count: > 0 } ||
            rule.Stateful is { } options && (options.Kind != StatefulConditionKind.None ||
                options.MinHoldSamples.HasValue || options.MinHoldSeconds.HasValue) ||
            !string.IsNullOrWhiteSpace(rule.Value) || !double.IsFinite(rule.Threshold) ||
            !Enum.TryParse<ComparisonOperator>(rule.Operator, true, out var op) ||
            op is not (ComparisonOperator.LessThan or ComparisonOperator.LessThanOrEqual or
                ComparisonOperator.GreaterThan or ComparisonOperator.GreaterThanOrEqual))
            return null;

        var channel = Match(rule.ChannelName, window.Channels);
        if (channel is null)
            return null;

        var rows = window.Samples;
        var focus = -1;
        for (var i = 0; i < rows.Count; i++)
            if (rows[i].Sequence == focusSequence) { focus = i; break; }

        double? Value(int i) =>
            rows[i].Channels.TryGetValue(channel.ChannelId, out var value) &&
            value is double number && double.IsFinite(number) &&
            (!rows[i].TypedChannels.TryGetValue(channel.ChannelId, out var typed) ||
                typed.ValueType == "Numeric") ? number : null;

        bool Matches(double value) => op switch
        {
            ComparisonOperator.LessThan => value < rule.Threshold,
            ComparisonOperator.LessThanOrEqual => value <= rule.Threshold,
            ComparisonOperator.GreaterThan => value > rule.Threshold,
            ComparisonOperator.GreaterThanOrEqual => value >= rule.Threshold,
            _ => false,
        };

        var boundaries = window.Discontinuities.Select(boundary => boundary.NextSequence).ToHashSet();
        bool Connected(int previous, int current) =>
            rows[current].Sequence - rows[previous].Sequence == 1 &&
            !boundaries.Contains(rows[current].Sequence) &&
            ParseTime(rows[previous]) is long a && ParseTime(rows[current]) is long b && b >= a;

        if (focus < 0 || Value(focus) is not double focusedValue || !Matches(focusedValue))
            return null;

        var first = focus;
        while (first > 0 && Connected(first - 1, first) &&
            Value(first - 1) is double previous && Matches(previous))
            first--;

        var last = focus;
        while (last + 1 < rows.Count && Connected(last, last + 1) &&
            Value(last + 1) is double next && Matches(next))
            last++;

        // A missing value, gap or clipped evidence window is not a recovery.
        var startKnown = rows[first].Sequence == 0 ||
            first > 0 && Connected(first - 1, first) &&
            Value(first - 1) is double before && !Matches(before);
        int? clear = last + 1 < rows.Count && Connected(last, last + 1) &&
            Value(last + 1) is double after && !Matches(after) ? last + 1 : null;

        var extremeIndex = first;
        var extreme = Value(first)!.Value;
        var below = op is ComparisonOperator.LessThan or ComparisonOperator.LessThanOrEqual;
        for (var i = first + 1; i <= last; i++)
        {
            var value = Value(i)!.Value;
            if (below ? value < extreme : value > extreme)
            {
                extreme = value;
                extremeIndex = i;
            }
        }

        // Do not infer the duration up to an unknown recovery or from a clipped start.
        decimal? duration = startKnown && clear is int end &&
            ParseTime(rows[first]) is long startTime && ParseTime(rows[end]) is long endTime
            ? ((decimal)endTime - startTime) / 1_000_000_000m : null;

        return new(channel, rule.Threshold, op, first, last, clear, extremeIndex,
            extreme, startKnown, duration);
    }

    private static long? ParseTime(SampleRangeItemResponse sample) =>
        long.TryParse(sample.TimestampNanoseconds, NumberStyles.Integer, CultureInfo.InvariantCulture, out var value)
            ? value : null;
}
