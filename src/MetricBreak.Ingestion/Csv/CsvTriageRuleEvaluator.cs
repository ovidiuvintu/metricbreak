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
            results[index] = EvaluateRule(imported, rules[index], index, cancellationToken, sampling)
                with { Name = rules[index].Name };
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
            CsvTriageRule.DuplicateTimestamps duplicates =>
                EvaluateDuplicateTimestamps(imported, duplicates, index, sampling),
            CsvTriageRule.FrozenChannel frozen =>
                EvaluateFrozenChannel(imported, frozen, index, cancellationToken),
            CsvTriageRule.FrozenRow frozenRow =>
                EvaluateFrozenRow(imported, frozenRow, index, cancellationToken),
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

        if (rule.ExpectedUnit is not null && (channel.ValueType != ChannelValueType.Numeric ||
            !string.Equals(channel.Unit?.Trim(), rule.ExpectedUnit, StringComparison.OrdinalIgnoreCase)))
            return Result(index, summary, NotApplicableStatus, 0, null, null, $"Expected numeric channel in {rule.ExpectedUnit}; found {channel.Unit ?? "no unit"}.");

        try
        {
            BreakpointOperatorValidation.Validate(channel.ValueType, rule.Operator);
            rule.Stateful?.Validate(rule.Operator, channel.ValueType);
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

        summary = rule.Stateful?.Kind switch
        {
            StatefulConditionKind.Flatline => $"{channel.Name} flatline",
            StatefulConditionKind.RateOfChange => $"{channel.Name} rate of change {Symbol(rule.Operator)} {Number(rule.Threshold)}/s",
            _ => ConditionSummary(channel.Name, rule.Operator, rule.Threshold, rule.Value)
        };
        IBreakpoint breakpoint = new ConditionalBreakpoint(
            Guid.NewGuid(),
            channel.Id,
            rule.Operator,
            rule.Threshold,
            expected, rule.Stateful);

        if (rule.Gate is { } gate)
        {
            var gateChannel = FindChannel(imported, gate.ChannelName);
            summary += $" AND {gate.ChannelName} {Symbol(gate.Operator)} {Number(gate.Threshold)}";
            if (gateChannel is null || gateChannel.ValueType != ChannelValueType.Numeric ||
                (gate.ExpectedUnit is not null && !string.Equals(gateChannel.Unit?.Trim(), gate.ExpectedUnit, StringComparison.OrdinalIgnoreCase)))
                return Result(index, summary, NotApplicableStatus, 0, null, null, "Gate channel missing, nonnumeric or incompatible unit.");
            try
            {
                BreakpointOperatorValidation.Validate(gateChannel.ValueType, gate.Operator);
                gate.Stateful?.Validate(gate.Operator, gateChannel.ValueType);
                breakpoint = new CompositeBreakpoint(Guid.NewGuid(), LogicalOperator.And,
                [new BreakpointCondition(channel.Id, rule.Operator, rule.Threshold, expected, rule.Stateful),
                 new BreakpointCondition(gateChannel.Id, gate.Operator, gate.Threshold, null, gate.Stateful)]);
            }
            catch (ArgumentException exception)
            {
                return Result(index, summary, NotApplicableStatus, 0, null, null, exception.Message);
            }
        }
        var hits = CountHits(imported, breakpoint, cancellationToken, channel);
        if (hits.Count == 0 && rule.ExpectedUnit is not null)
        {
            var gateChannel = rule.Gate is null ? null : FindChannel(imported, rule.Gate.ChannelName);
            for (long sequence = 0; sequence < imported.Reader.SampleCount; sequence++)
            {
                cancellationToken.ThrowIfCancellationRequested();
                var sample = imported.Reader.Read(sequence);
                if (!sample.Values.TryGetValue(channel.Id, out var value) || value is null || !double.IsFinite(value.Value) ||
                    (gateChannel is not null && (!sample.Values.TryGetValue(gateChannel.Id, out var gateValue) || gateValue is null || !double.IsFinite(gateValue.Value))))
                    return Result(index, summary, NotApplicableStatus, 0, null, null, "Incomplete measurements prevent a no-findings verdict.");
            }
        }
        return FromHits(imported, index, summary, hits) with { MatchedValueRange = hits.Range };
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

    private static CsvTriageRuleResult EvaluateDuplicateTimestamps(
        ImportedCsvRecording imported,
        CsvTriageRule.DuplicateTimestamps rule,
        int index,
        SamplingHealth? sampling)
    {
        var summary =
            $"At least {rule.MinimumCount.ToString(CultureInfo.InvariantCulture)} duplicate timestamp groups";
        if (imported.Reader.SampleCount == 0)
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

        var duplicates = DuplicateGroups(imported, sampling);
        var count = duplicates.Count;
        var detail = count == 1
            ? "1 duplicate timestamp group"
            : $"{count.ToString(CultureInfo.InvariantCulture)} duplicate timestamp groups";
        if (count < rule.MinimumCount)
            return Result(index, summary, UnmatchedStatus, 0, null, null, detail);

        long? firstSequence = null;
        foreach (var group in duplicates)
        {
            if (group.Sequences.Count < 2)
                continue;

            var sequence = group.Sequences[1];
            if (firstSequence is null || sequence < firstSequence)
                firstSequence = sequence;
        }

        string? timestamp = null;
        if (firstSequence is long hit)
        {
            timestamp = FormatTimestamp(
                imported,
                imported.Reader.Read(hit).Timestamp.UnixNanoseconds);
        }

        return Result(
            index,
            summary,
            MatchedStatus,
            count,
            firstSequence,
            timestamp,
            detail);
    }

    private static CsvTriageRuleResult EvaluateFrozenChannel(
        ImportedCsvRecording imported,
        CsvTriageRule.FrozenChannel rule,
        int index,
        CancellationToken cancellationToken)
    {
        var name = rule.ChannelName.Trim();
        var summary = $"{name} unchanged longer than {Seconds(rule.MinimumSeconds)}";
        var channel = FindChannel(imported, name);
        if (channel is null)
        {
            return Result(
                index,
                summary,
                NotApplicableStatus,
                0,
                null,
                null,
                $"Channel '{name}' was not found.");
        }

        if (imported.Reader.SampleCount == 0)
        {
            return Result(index, summary, UnmatchedStatus, 0, null, null, "Recording has no samples.");
        }

        var minimum = MinimumNanoseconds(rule.MinimumSeconds);
        long runs = 0;
        long longest = 0;
        long? firstSequence = null;
        long? firstNanoseconds = null;
        var inRun = false;
        var counted = false;
        ChannelValue? runValue = null;
        long runStartNanoseconds = 0;
        long runStartSequence = 0;
        var reader = imported.Reader;

        for (var sequence = 0L; sequence < reader.SampleCount; sequence++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var sample = reader.Read(sequence);
            var value = FrozenRowDetector.PresentValue(channel, sample.GetTypedValue(channel.Id));
            var nanoseconds = sample.Timestamp.UnixNanoseconds;

            if (inRun && SameValue(value, runValue))
            {
                var elapsed = nanoseconds - runStartNanoseconds;
                if (elapsed > longest)
                    longest = elapsed;

                if (!counted && elapsed > minimum)
                {
                    counted = true;
                    runs++;
                    if (firstSequence is null)
                    {
                        firstSequence = runStartSequence;
                        firstNanoseconds = runStartNanoseconds;
                    }
                }

                continue;
            }

            inRun = value is not null;
            counted = false;
            runValue = value;
            runStartNanoseconds = nanoseconds;
            runStartSequence = sequence;
        }

        if (runs == 0)
        {
            var seconds = longest / 1_000_000_000d;
            return Result(
                index,
                summary,
                UnmatchedStatus,
                0,
                null,
                null,
                $"Longest unchanged run is {Seconds(seconds)}");
        }

        string? timestamp = null;
        if (firstNanoseconds is long hit)
            timestamp = FormatTimestamp(imported, hit);

        return Result(
            index,
            summary,
            MatchedStatus,
            runs,
            firstSequence,
            timestamp,
            null);
    }

    private static CsvTriageRuleResult EvaluateFrozenRow(
        ImportedCsvRecording imported,
        CsvTriageRule.FrozenRow rule,
        int index,
        CancellationToken cancellationToken)
    {
        var summary = $"Row unchanged longer than {Seconds(rule.MinimumSeconds)}";
        if (imported.Channels.Count == 0)
        {
            return Result(
                index,
                summary,
                NotApplicableStatus,
                0,
                null,
                null,
                "Recording has no channels to compare.");
        }

        if (imported.Reader.SampleCount == 0)
        {
            return Result(index, summary, UnmatchedStatus, 0, null, null, "Recording has no samples.");
        }

        var detector = new FrozenRowDetector(imported.Channels, rule.MinimumSeconds);
        long runs = 0;
        long? firstSequence = null;
        long? firstNanoseconds = null;
        var reader = imported.Reader;
        for (var sequence = 0L; sequence < reader.SampleCount; sequence++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (detector.Observe(reader.Read(sequence)) is not { } frozen)
                continue;

            runs++;
            firstSequence ??= frozen.StartSequence;
            firstNanoseconds ??= frozen.StartTimestamp.UnixNanoseconds;
        }

        if (runs == 0)
        {
            var seconds = detector.LongestRunNanoseconds / 1_000_000_000d;
            return Result(
                index,
                summary,
                UnmatchedStatus,
                0,
                null,
                null,
                $"Longest unchanged run is {Seconds(seconds)}");
        }

        string? timestamp = null;
        if (firstNanoseconds is long hit)
            timestamp = FormatTimestamp(imported, hit);

        return Result(
            index,
            summary,
            MatchedStatus,
            runs,
            firstSequence,
            timestamp,
            null);
    }

    private static IReadOnlyList<DuplicateTimestampGroup> DuplicateGroups(
        ImportedCsvRecording imported,
        SamplingHealth? sampling)
    {
        if (sampling is not null)
            return sampling.Duplicates;

        if (imported.Channels.Count > 0)
        {
            return SamplingHealthAnalyzer.Analyze(
                imported.Reader,
                imported.Channels,
                declaredCadenceNanoseconds: null).Duplicates;
        }

        return CountDuplicateGroups(imported.Reader);
    }

    private static IReadOnlyList<DuplicateTimestampGroup> CountDuplicateGroups(ITelemetryReader reader)
    {
        var firstSequenceByTimestamp = new Dictionary<long, long>();
        var groups = new Dictionary<long, List<long>>();
        for (var sequence = 0L; sequence < reader.SampleCount; sequence++)
        {
            var timestamp = reader.Read(sequence).Timestamp.UnixNanoseconds;
            if (groups.TryGetValue(timestamp, out var group))
            {
                group.Add(sequence);
            }
            else if (firstSequenceByTimestamp.TryGetValue(timestamp, out var first))
            {
                groups[timestamp] = [first, sequence];
            }
            else
            {
                firstSequenceByTimestamp[timestamp] = sequence;
            }
        }

        return groups
            .OrderBy(pair => pair.Value[0])
            .Select(pair => new DuplicateTimestampGroup(pair.Key, pair.Value))
            .ToArray();
    }

    private static bool SameValue(ChannelValue? left, ChannelValue? right)
    {
        if (left is null || right is null)
            return false;

        return (left, right) switch
        {
            (ChannelValue.Numeric a, ChannelValue.Numeric b) =>
                a.Value.Equals(b.Value) || (double.IsNaN(a.Value) && double.IsNaN(b.Value)),
            (ChannelValue.Boolean a, ChannelValue.Boolean b) => a.Value == b.Value,
            (ChannelValue.Categorical a, ChannelValue.Categorical b) =>
                string.Equals(a.Value, b.Value, StringComparison.Ordinal),
            _ => false,
        };
    }

    private static long MinimumNanoseconds(double seconds)
    {
        var nanos = seconds * 1_000_000_000d;
        return (long)Math.Round(nanos, MidpointRounding.AwayFromZero);
    }

    private static string FormatTimestamp(ImportedCsvRecording imported, long nanoseconds) =>
        imported.TimestampOrigin == TimestampOrigin.Elapsed
            ? TimestampFormatter.FormatElapsed(nanoseconds)
            : TimestampFormatter.FormatUtc(nanoseconds);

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
        CancellationToken cancellationToken,
        ChannelDefinition? metricChannel = null)
    {
        var reader = imported.Reader;
        var minimum = double.PositiveInfinity;
        var maximum = double.NegativeInfinity;
        long readings = 0;
        void Observe(TelemetrySample sample)
        {
            if (metricChannel is null || sample.GetValue(metricChannel.Id) is not double value || !double.IsFinite(value))
                return;
            minimum = Math.Min(minimum, value);
            maximum = Math.Max(maximum, value);
            readings++;
        }
        CsvTriageNumericRange? Range() => metricChannel is null || readings == 0 ? null :
            new(metricChannel.Name, metricChannel.Unit, minimum, maximum, readings);

        if (StatefulBreakpointEvaluator.IsStateful(breakpoint))
        {
            var hits = StatefulBreakpointEvaluator.Compile(breakpoint, reader.SampleCount, reader.Read, imported.Continuity, cancellationToken).HitSampleIndices;
            if (hits.Length == 0)
                return new HitCount(0, null, null);
            if (metricChannel?.ValueType == ChannelValueType.Numeric)
            {
                foreach (var hit in hits)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    Observe(reader.Read(hit));
                }
            }
            return new HitCount(hits.Length, hits[0], reader.Read(hits[0]).Timestamp.UnixNanoseconds, Range());
        }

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
                Observe(sample);
                if (firstSequence is null)
                {
                    firstSequence = sequence;
                    firstNanoseconds = sample.Timestamp.UnixNanoseconds;
                }
            }

            previous = sample;
        }

        return new HitCount(count, firstSequence, firstNanoseconds, Range());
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
        long? FirstNanoseconds,
        CsvTriageNumericRange? Range = null);
}
