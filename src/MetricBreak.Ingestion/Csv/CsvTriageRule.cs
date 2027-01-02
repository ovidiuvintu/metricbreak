using System.Text.Json.Serialization;
using MetricBreak.Domain.Breakpoints;

namespace MetricBreak.Ingestion.Csv;

public abstract record CsvTriageRule
{
    private CsvTriageRule()
    {
    }

    // Presentation metadata only; never changes how a rule is evaluated.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Name { get; init; }

    public sealed record Condition(
        string ChannelName,
        ComparisonOperator Operator,
        double Threshold,
        string? Value,
        StatefulBreakpointOptions? Stateful = null,
        string? ExpectedUnit = null,
        Condition? Gate = null) : CsvTriageRule;

    public sealed record MissingData(
        string? ChannelName,
        double MinimumSeconds) : CsvTriageRule;

    public sealed record ChannelPresence(
        string ChannelName,
        bool Required) : CsvTriageRule;

    public sealed record SampleCount(
        long Count,
        bool AtLeast) : CsvTriageRule;

    public sealed record Duration(
        double Seconds,
        bool AtLeast) : CsvTriageRule;

    /// <summary>
    /// Matches when a confirmed cadence implies at least this many absent sample rows.
    /// </summary>
    public sealed record MissingRows(long MinimumCount) : CsvTriageRule;

    /// <summary>
    /// Matches when at least this many timestamps appear on more than one row.
    /// </summary>
    public sealed record DuplicateTimestamps(long MinimumCount) : CsvTriageRule;

    /// <summary>
    /// Matches when a channel keeps one value for longer than this many seconds.
    /// </summary>
    public sealed record FrozenChannel(string ChannelName, double MinimumSeconds) : CsvTriageRule;

    /// <summary>
    /// Matches when every channel value stays the same across different timestamps
    /// for longer than this many seconds.
    /// </summary>
    public sealed record FrozenRow(double MinimumSeconds) : CsvTriageRule;
}

public sealed record CsvTriageRuleResult(
    int RuleIndex,
    string Summary,
    string Status,
    long MatchCount,
    long? FirstSampleSequence,
    string? FirstTimestamp,
    string? Detail)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Name { get; init; }

    // Numeric readings at the actual rule hit indices, not the extrema of an
    // entire episode or of a derived condition such as a rate of change.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public CsvTriageNumericRange? MatchedValueRange { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public CsvTriageEvidenceWindow? Evidence { get; init; }
}


public sealed record CsvTriageNumericRange(
    string ChannelName, string? Unit, double Minimum, double Maximum, long ReadingCount);
