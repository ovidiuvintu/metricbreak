using System.Globalization;
using MetricBreak.Domain.Analysis;
using MetricBreak.Domain.Breakpoints;
using MetricBreak.Domain.Recordings;

namespace MetricBreak.Ingestion.Csv;

public static class CsvTriageRuleEvaluator
{
    public const string MatchedStatus = "Matched";

    public const string UnmatchedStatus = "Unmatched";

    public const string NotApplicableStatus = "NotApplicable";

    public static IReadOnlyList<CsvTriageRuleResult> Evaluate(
        ImportedCsvRecording imported,
        IReadOnlyList<CsvTriageRule> rules,
        CancellationToken cancellationToken = default,
        SamplingHealth? sampling = null)
    {
        ArgumentNullException.ThrowIfNull(imported);
        ArgumentNullException.ThrowIfNull(rules);

        if (rules.Count == 0)
            return [];

        var results = new CsvTriageRuleResult[rules.Count];
        for (var index = 0; index < rules.Count; index++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            results[index] = EvaluateRule(imported, rules[index], index, cancellationToken, sampling);
        }

        return results;
    }

    private static CsvTriageRuleResult EvaluateRule(
        ImportedCsvRecording imported,
        CsvTriageRule rule,
        int index,
        CancellationToken cancellationToken,
        SamplingHealth? sampling)
    {
        return rule switch
        {
            CsvTriageRule.Condition condition =>
                EvaluateCondition(imported, condition, index, cancellationToken),
            CsvTriageRule.MissingData missing =>
                EvaluateMissingData(imported, missing, index, cancellationToken),
            CsvTriageRule.ChannelPresence presence =>
                EvaluatePresence(imported, presence, index),
            CsvTriageRule.SampleCount sampleCount =>
                EvaluateSampleCount(imported, sampleCount, index),
            CsvTriageRule.Duration duration =>
                EvaluateDuration(imported, duration, index),
            CsvTriageRule.MissingRows missingRows =>
                EvaluateMissingRows(imported, missingRows, index, sampling),
            _ => Result(
                index,
                "Rule",
                NotApplicableStatus,
                0,
                null,
                null,
                "This rule is not supported."),
        };
    }

    private static CsvTriageRuleResult EvaluateCondition(
        ImportedCsvRecording imported,
        CsvTriageRule.Condition rule,
        int index,
        CancellationToken cancellationToken)
    {
        var channel = FindChannel(imported, rule.ChannelName);
        var summary = ConditionSummary(rule.ChannelName.Trim(), rule.Operator, rule.Threshold, rule.Value);
        if (channel is null)
        {
            return Result(
                index,
                summary,
                NotApplicableStatus,
                0,
                null,
                null,
                $"Channel '{rule.ChannelName.Trim()}' was not found.");
        }

        try
        {
            BreakpointOperatorValidation.Validate(channel.ValueType, rule.Operator);
        }
        catch (ArgumentException exception)
        {
            return Result(index, summary, NotApplicableStatus, 0, null, null, exception.Message);
        }

        ChannelValue? expected;
        try
        {
            expected = ExpectedValue(channel.ValueType, rule.Operator, rule.Value);
        }
        catch (ArgumentException exception)
        {
            return Result(index, summary, NotApplicableStatus, 0, null, null, exception.Message);
        }

        summary = ConditionSummary(channel.Name, rule.Operator, rule.Threshold, rule.Value);
        var breakpoint = new ConditionalBreakpoint(
            Guid.NewGuid(),
            channel.Id,
            rule.Operator,
            rule.Threshold,
            expected);

        return FromHits(imported, index, summary, CountHits(imported, breakpoint, cancellationToken));
    }

    private static CsvTriageRuleResult EvaluateMissingData(
        ImportedCsvRecording imported,
        CsvTriageRule.MissingData rule,
        int index,
        CancellationToken cancellationToken)
    {
        var channelName = string.IsNullOrWhiteSpace(rule.ChannelName)
            ? null
            : rule.ChannelName.Trim();
        ChannelDefinition? channel = null;
        if (channelName is not null)
        {
            channel = FindChannel(imported, channelName);
            if (channel is null)
            {
                return Result(
                    index,
                    $"Channel '{channelName}' missing longer than {Seconds(rule.MinimumSeconds)}",
                    NotApplicableStatus,
                    0,
                    null,
                    null,
                    $"Channel '{channelName}' was not found.");
            }
        }

        var summary = channel is null
            ? $"Timestamp gap longer than {Seconds(rule.MinimumSeconds)}"
            : $"{channel.Name} missing longer than {Seconds(rule.MinimumSeconds)}";
        var breakpoint = new MissingDataBreakpoint(
            Guid.NewGuid(),
            rule.MinimumSeconds,
            channel?.Id);

        return FromHits(imported, index, summary, CountHits(imported, breakpoint, cancellationToken));
    }

    private static CsvTriageRuleResult EvaluatePresence(
        ImportedCsvRecording imported,
        CsvTriageRule.ChannelPresence rule,
        int index)
    {
        var name = rule.ChannelName.Trim();
        var found = FindChannel(imported, name) is not null;
        var matched = rule.Required ? found : !found;
        var summary = rule.Required
            ? $"Channel {name} is required"
            : $"Channel {name} is absent";
        var detail = matched
            ? null
            : rule.Required
                ? $"Channel '{name}' was not found."
                : $"Channel '{name}' is present.";

        return Result(
            index,
            summary,
            matched ? MatchedStatus : UnmatchedStatus,
            matched ? 1 : 0,
            null,
            null,
            detail);
    }

    private static CsvTriageRuleResult EvaluateSampleCount(
        ImportedCsvRecording imported,
        CsvTriageRule.SampleCount rule,
        int index)
    {
        var count = imported.Reader.SampleCount;
        var matched = rule.AtLeast ? count >= rule.Count : count <= rule.Count;
        var summary = rule.AtLeast
            ? $"At least {rule.Count.ToString(CultureInfo.InvariantCulture)} samples"
            : $"At most {rule.Count.ToString(CultureInfo.InvariantCulture)} samples";

        return Result(
            index,
            summary,
            matched ? MatchedStatus : UnmatchedStatus,
            matched ? 1 : 0,
            null,
            null,
            $"{count.ToString(CultureInfo.InvariantCulture)} samples");
    }

    private static CsvTriageRuleResult EvaluateDuration(
        ImportedCsvRecording imported,
        CsvTriageRule.Duration rule,
        int index)
    {
        var summary = rule.AtLeast
            ? $"Duration at least {Seconds(rule.Seconds)}"
            : $"Duration at most {Seconds(rule.Seconds)}";
        if (imported.Reader.SampleCount == 0)
        {
            return Result(index, summary, UnmatchedStatus, 0, null, null, "Recording has no samples.");
        }

        var start = imported.Reader.Read(0).Timestamp.UnixNanoseconds;
        var end = imported.Reader.Read(imported.Reader.SampleCount - 1).Timestamp.UnixNanoseconds;
        var seconds = (end - start) / 1_000_000_000d;
        var matched = rule.AtLeast ? seconds >= rule.Seconds : seconds <= rule.Seconds;

        return Result(
            index,
            summary,
            matched ? MatchedStatus : UnmatchedStatus,
            matched ? 1 : 0,
            null,
            null,
            $"Duration is {Seconds(seconds)}");
    }

    private static CsvTriageRuleResult EvaluateMissingRows(
        ImportedCsvRecording imported,
        CsvTriageRule.MissingRows rule,
        int index,
        SamplingHealth? sampling)
    {
        var summary = $"At least {rule.MinimumCount.ToString(CultureInfo.InvariantCulture)} missing rows";
        if (imported.Reader.SampleCount == 0 || imported.Channels.Count == 0)
        {
            return Result(
                index,
                summary,
                UnmatchedStatus,
                0,
                null,
                null,
                "Recording has no samples.");
        }

        var health = sampling ?? SamplingHealthAnalyzer.Analyze(
            imported.Reader,
            imported.Channels,
            declaredCadenceNanoseconds: null);

        if (health.CadenceNanoseconds is null || health.MissingTimestampCount is not long missing)
        {
            return Result(
                index,
                summary,
                NotApplicableStatus,
                0,
                null,
                null,
                "No confirmed cadence, so missing rows cannot be counted.");
        }

        var detail = $"{missing.ToString(CultureInfo.InvariantCulture)} missing rows";
        if (missing < rule.MinimumCount)
        {
            return Result(index, summary, UnmatchedStatus, 0, null, null, detail);
        }

        long? firstSequence = null;
        string? timestamp = null;
        foreach (var gap in health.Gaps)
        {
            if (gap.MissingTimestamps is not > 0)
                continue;

            firstSequence = gap.AfterSequence;
            var nanoseconds = imported.Reader.Read(gap.AfterSequence).Timestamp.UnixNanoseconds;
            timestamp = imported.TimestampOrigin == TimestampOrigin.Elapsed
                ? TimestampFormatter.FormatElapsed(nanoseconds)
                : TimestampFormatter.FormatUtc(nanoseconds);
            break;
        }

        return Result(
            index,
            summary,
            MatchedStatus,
            missing,
            firstSequence,
            timestamp,
            detail);
    }

    private static CsvTriageRuleResult FromHits(
        ImportedCsvRecording imported,
        int index,
        string summary,
        HitCount hits)
    {
        string? timestamp = null;
        if (hits.FirstNanoseconds is long nanoseconds)
        {
            timestamp = imported.TimestampOrigin == TimestampOrigin.Elapsed
                ? TimestampFormatter.FormatElapsed(nanoseconds)
                : TimestampFormatter.FormatUtc(nanoseconds);
        }

        return Result(
            index,
            summary,
            hits.Count > 0 ? MatchedStatus : UnmatchedStatus,
            hits.Count,
            hits.FirstSequence,
            timestamp,
            null);
    }

    private static HitCount CountHits(
        ImportedCsvRecording imported,
        IBreakpoint breakpoint,
        CancellationToken cancellationToken)
    {
        var reader = imported.Reader;
        long count = 0;
        long? firstSequence = null;
        long? firstNanoseconds = null;
        TelemetrySample? previous = null;

        for (var sequence = 0L; sequence < reader.SampleCount; sequence++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var sample = reader.Read(sequence);
            if (BreakpointEvaluator.Evaluate(breakpoint, sample, previous, reader.Read))
            {
                count++;
                if (firstSequence is null)
                {
                    firstSequence = sequence;
                    firstNanoseconds = sample.Timestamp.UnixNanoseconds;
                }
            }

            previous = sample;
        }

        return new HitCount(count, firstSequence, firstNanoseconds);
    }

    private static ChannelValue? ExpectedValue(
        ChannelValueType type,
        ComparisonOperator op,
        string? value)
    {
        if (op is not (ComparisonOperator.Equal or ComparisonOperator.NotEqual))
            return null;

        if (type == ChannelValueType.Numeric)
            return null;

        if (string.IsNullOrWhiteSpace(value))
            throw new ArgumentException("A comparison value is required.");

        if (type == ChannelValueType.Boolean)
        {
            if (!bool.TryParse(value, out var parsed))
                throw new ArgumentException("Boolean value must be true or false.");

            return new ChannelValue.Boolean(parsed);
        }

        return new ChannelValue.Categorical(value.Trim());
    }

    private static ChannelDefinition? FindChannel(ImportedCsvRecording imported, string name)
    {
        var trimmed = name.Trim();
        foreach (var channel in imported.Channels)
        {
            if (string.Equals(channel.Name, trimmed, StringComparison.OrdinalIgnoreCase))
                return channel;
        }

        return null;
    }

    private static string ConditionSummary(
        string channelName,
        ComparisonOperator op,
        double threshold,
        string? value)
    {
        var number = Number(threshold);
        return op switch
        {
            ComparisonOperator.Changed => $"{channelName} changed",
            ComparisonOperator.RisingEdge => $"{channelName} rises above {number}",
            ComparisonOperator.FallingEdge => $"{channelName} falls below {number}",
            ComparisonOperator.Equal or ComparisonOperator.NotEqual
                when !string.IsNullOrWhiteSpace(value) =>
                $"{channelName} {Symbol(op)} {value.Trim()}",
            _ => $"{channelName} {Symbol(op)} {number}",
        };
    }

    private static string Symbol(ComparisonOperator op) => op switch
    {
        ComparisonOperator.GreaterThan => ">",
        ComparisonOperator.GreaterThanOrEqual => ">=",
        ComparisonOperator.LessThan => "<",
        ComparisonOperator.LessThanOrEqual => "<=",
        ComparisonOperator.Equal => "==",
        ComparisonOperator.NotEqual => "!=",
        _ => op.ToString(),
    };

    private static string Number(double value) =>
        value.ToString("0.######", CultureInfo.InvariantCulture);

    private static string Seconds(double seconds) =>
        string.Concat(Number(seconds), " s");

    private static CsvTriageRuleResult Result(
        int index,
        string summary,
        string status,
        long matchCount,
        long? firstSequence,
        string? firstTimestamp,
        string? detail) =>
        new(index, summary, status, matchCount, firstSequence, firstTimestamp, detail);

    private readonly record struct HitCount(
        long Count,
        long? FirstSequence,
        long? FirstNanoseconds);
}
