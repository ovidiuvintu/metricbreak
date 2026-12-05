using MetricBreak.Domain.Breakpoints;

namespace MetricBreak.Ingestion.Csv;

public abstract record CsvTriageRule
{
    private CsvTriageRule()
    {
    }

    public sealed record Condition(
        string ChannelName,
        ComparisonOperator Operator,
        double Threshold,
        string? Value) : CsvTriageRule;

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
}

public sealed record CsvTriageRuleResult(
    int RuleIndex,
    string Summary,
    string Status,
    long MatchCount,
    long? FirstSampleSequence,
    string? FirstTimestamp,
    string? Detail);
