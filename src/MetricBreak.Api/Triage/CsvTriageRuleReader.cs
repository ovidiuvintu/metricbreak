using System.Globalization;
using System.Text.Json;
using MetricBreak.Domain.Breakpoints;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Triage;

internal static class CsvTriageRuleReader
{
    public const int MaxRules = 20;

    private static readonly JsonSerializerOptions _json = new()
    {
        PropertyNameCaseInsensitive = true,
    };

    public static IReadOnlyList<CsvTriageRule> Read(
        IReadOnlyList<CsvTriageRuleRequest>? rules)
    {
        if (rules is null || rules.Count == 0)
            return [];

        if (rules.Count > MaxRules)
        {
            throw new TriageRuleException(
                $"A triage scan can apply at most {MaxRules.ToString(CultureInfo.InvariantCulture)} rules.");
        }

        var resolved = new CsvTriageRule[rules.Count];
        for (var index = 0; index < rules.Count; index++)
        {
            var rule = ReadOne(rules[index], index);
            var name = rules[index].Name?.Trim();
            if (name is { Length: > 100 } || (name is not null && name.Any(char.IsControl)))
                throw new TriageRuleException($"Rule {index + 1} name must be at most 100 characters without control characters.");

            resolved[index] = rule with { Name = string.IsNullOrEmpty(name) ? null : name };
        }

        return resolved;
    }

    public static IReadOnlyList<CsvTriageRule> ReadJson(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
            return [];

        try
        {
            var rules = JsonSerializer.Deserialize<List<CsvTriageRuleRequest>>(json, _json);
            return Read(rules);
        }
        catch (JsonException)
        {
            throw new TriageRuleException("Rules must be a JSON list.");
        }
    }

    private static CsvTriageRule ReadOne(CsvTriageRuleRequest request, int index)
    {
        var label = $"Rule {index + 1}";
        if (request is null || string.IsNullOrWhiteSpace(request.Kind))
            throw new TriageRuleException($"{label} needs a kind.");

        if (Is(request.Kind, "Condition"))
            return ReadCondition(request, label);

        if (Is(request.Kind, "MissingData"))
            return ReadMissingData(request, label);

        if (Is(request.Kind, "RequiredChannel"))
            return new CsvTriageRule.ChannelPresence(RequiredName(request, label), Required: true);

        if (Is(request.Kind, "AbsentChannel"))
            return new CsvTriageRule.ChannelPresence(RequiredName(request, label), Required: false);

        if (Is(request.Kind, "MinimumSamples"))
            return new CsvTriageRule.SampleCount(RequiredCount(request, label), AtLeast: true);

        if (Is(request.Kind, "MaximumSamples"))
            return new CsvTriageRule.SampleCount(RequiredCount(request, label), AtLeast: false);

        if (Is(request.Kind, "MinimumDuration"))
            return new CsvTriageRule.Duration(RequiredDuration(request, label), AtLeast: true);

        if (Is(request.Kind, "MaximumDuration"))
            return new CsvTriageRule.Duration(RequiredDuration(request, label), AtLeast: false);

        if (Is(request.Kind, "MissingRows"))
            return new CsvTriageRule.MissingRows(RequiredMissingRows(request, label));

        if (Is(request.Kind, "DuplicateTimestamps"))
            return new CsvTriageRule.DuplicateTimestamps(RequiredDuplicateGroups(request, label));

        if (Is(request.Kind, "FrozenChannel"))
            return new CsvTriageRule.FrozenChannel(RequiredName(request, label), RequiredPositiveSeconds(request, label));

        if (Is(request.Kind, "FrozenRow"))
            return new CsvTriageRule.FrozenRow(RequiredPositiveSeconds(request, label));

        throw new TriageRuleException($"{label} has an unknown kind '{request.Kind.Trim()}'.");
    }

    private static CsvTriageRule ReadCondition(CsvTriageRuleRequest request, string label)
    {
        var name = RequiredName(request, label);
        var flatline = request.Stateful?.Kind == StatefulConditionKind.Flatline;
        var comparison = request.Operator ?? (flatline ? nameof(ComparisonOperator.Equal) : null);
        if (!Enum.TryParse<ComparisonOperator>(comparison, ignoreCase: true, out var op) ||
            !Enum.IsDefined(op))
        {
            throw new TriageRuleException($"{label} has an unknown comparison operator.");
        }

        var threshold = request.Threshold ?? 0;
        if (!flatline && op != ComparisonOperator.Changed && request.Threshold is null)
            throw new TriageRuleException($"{label} needs a threshold.");

        if (!double.IsFinite(threshold))
            throw new TriageRuleException($"{label} threshold must be a finite number.");

        try
        {
            request.Stateful?.Validate(op);
        }
        catch (ArgumentException exception)
        {
            throw new TriageRuleException($"{label} {exception.Message}");
        }

        return new CsvTriageRule.Condition(
            name,
            op,
            threshold,
            string.IsNullOrWhiteSpace(request.Value) ? null : request.Value.Trim(), request.Stateful,
            string.IsNullOrWhiteSpace(request.ExpectedUnit) ? null : request.ExpectedUnit.Trim(),
            request.Gate is null ? null : ReadGate(request.Gate, label));
    }

    private static CsvTriageRule.Condition ReadGate(CsvTriageRuleRequest request, string label)
    {
        if (!Is(request.Kind ?? "", "Condition") || request.Gate is not null)
            throw new TriageRuleException($"{label} requires a single non-nested channel condition gate.");
        return (CsvTriageRule.Condition)ReadCondition(request, label);
    }

    private static CsvTriageRule ReadMissingData(CsvTriageRuleRequest request, string label)
    {
        if (request.MinimumSeconds is not double seconds ||
            !double.IsFinite(seconds) ||
            seconds <= 0)
        {
            throw new TriageRuleException(
                $"{label} needs a missing-data duration greater than zero.");
        }

        var name = string.IsNullOrWhiteSpace(request.ChannelName)
            ? null
            : request.ChannelName.Trim();

        return new CsvTriageRule.MissingData(name, seconds);
    }

    private static string RequiredName(CsvTriageRuleRequest request, string label)
    {
        if (string.IsNullOrWhiteSpace(request.ChannelName))
            throw new TriageRuleException($"{label} needs a channel name.");

        return request.ChannelName.Trim();
    }

    private static long RequiredCount(CsvTriageRuleRequest request, string label)
    {
        if (request.SampleCount is not long count || count < 0)
            throw new TriageRuleException($"{label} needs a sample count of zero or more.");

        return count;
    }

    private static long RequiredMissingRows(CsvTriageRuleRequest request, string label)
    {
        if (request.SampleCount is not long count || count < 1)
        {
            throw new TriageRuleException(
                $"{label} needs a missing-row count of one or more.");
        }

        return count;
    }

    private static long RequiredDuplicateGroups(CsvTriageRuleRequest request, string label)
    {
        if (request.SampleCount is not long count || count < 1)
        {
            throw new TriageRuleException(
                $"{label} needs a duplicate-timestamp count of one or more.");
        }

        return count;
    }

    private static double RequiredPositiveSeconds(CsvTriageRuleRequest request, string label)
    {
        if (request.MinimumSeconds is not double seconds ||
            !double.IsFinite(seconds) ||
            seconds <= 0)
        {
            throw new TriageRuleException(
                $"{label} needs a duration greater than zero.");
        }

        return seconds;
    }

    private static double RequiredDuration(CsvTriageRuleRequest request, string label)
    {
        if (request.DurationSeconds is not double seconds ||
            !double.IsFinite(seconds) ||
            seconds < 0)
        {
            throw new TriageRuleException($"{label} needs a duration of zero or more seconds.");
        }

        return seconds;
    }

    private static bool Is(string actual, string expected) =>
        string.Equals(actual.Trim(), expected, StringComparison.OrdinalIgnoreCase);
}

internal sealed class TriageRuleException : ArgumentException
{
    public TriageRuleException(string message)
        : base(message)
    {
    }
}

public sealed record CsvTriageRuleRequest(
    string Kind,
    string? ChannelName = null,
    string? Operator = null,
    double? Threshold = null,
    string? Value = null,
    double? MinimumSeconds = null,
    long? SampleCount = null,
    double? DurationSeconds = null,
    StatefulBreakpointOptions? Stateful = null,
    string? ExpectedUnit = null,
    CsvTriageRuleRequest? Gate = null,
    string? Name = null);
