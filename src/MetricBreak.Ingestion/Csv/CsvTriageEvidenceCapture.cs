using System.Globalization;
using MetricBreak.Domain.Recordings;

namespace MetricBreak.Ingestion.Csv;

public sealed record CsvTriageEvidenceWindow(
    long FocusSequence, IReadOnlyList<CsvTriageEvidenceChannel> Channels, IReadOnlyList<CsvTriageEvidenceRow> Rows);

public sealed record CsvTriageEvidenceChannel(string Name, string? Unit, string ValueType, bool Calculated);
public sealed record CsvTriageEvidenceRow(long Sequence, string Timestamp, bool BreakBefore, IReadOnlyList<CsvTriageEvidenceValue?> Values);
public sealed record CsvTriageEvidenceValue(double? Numeric, string? Text);

/// <summary>Bounded, exact recorded context captured from the same import as the scan.
/// No replay session or reread of a source file is needed for a later report.</summary>
internal static class CsvTriageEvidenceCapture
{
    private const int _before = 30;
    private const int _after = 30;
    private const int _maxChannels = 4;

    internal static IReadOnlyList<CsvTriageRuleResult> Attach(
        ImportedCsvRecording imported, IReadOnlyList<CsvTriageRule> rules, IReadOnlyList<CsvTriageRuleResult> results,
        CancellationToken cancellationToken)
    {
        var output = new CsvTriageRuleResult[results.Count];
        HashSet<long> boundaries = results.Any(result => result.Status == CsvTriageRuleEvaluator.MatchedStatus && result.FirstSampleSequence.HasValue)
            ? imported.Continuity.Discontinuities.Select(boundary => boundary.NextSequence).ToHashSet() : [];
        for (var index = 0; index < output.Length; index++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var result = results[index];
            output[index] = result;
            if (result.Status != CsvTriageRuleEvaluator.MatchedStatus || result.FirstSampleSequence is not long focus ||
                focus < 0 || focus >= imported.Reader.SampleCount)
                continue;
            output[index] = result with { Evidence = Capture(imported, rules[index], focus, boundaries, cancellationToken) };
        }
        return output;
    }

    private static CsvTriageEvidenceWindow Capture(
        ImportedCsvRecording imported, CsvTriageRule rule, long focus, HashSet<long> boundaries, CancellationToken cancellationToken)
    {
        var channels = new List<ChannelDefinition>();
        void Add(ChannelDefinition? channel)
        {
            if (channel is not null && channels.Count < _maxChannels && !channels.Any(item => item.Id == channel.Id))
                channels.Add(channel);
        }
        void Named(string? name) => Add(imported.Channels.FirstOrDefault(channel => string.Equals(channel.Name, name, StringComparison.OrdinalIgnoreCase)));
        switch (rule)
        {
            case CsvTriageRule.Condition condition:
                Named(condition.ChannelName);
                Named(condition.Gate?.ChannelName);
                break;
            case CsvTriageRule.FrozenChannel frozen:
                Named(frozen.ChannelName);
                break;
            case CsvTriageRule.MissingData missing:
                Named(missing.ChannelName);
                break;
        }
        // Prefer familiar frac context without guessing or converting units.
        foreach (var prefix in new[] { "treatingpressure", "slurryrate", "wellheadpressure" })
            Add(imported.Channels.FirstOrDefault(channel => channel.ValueType == ChannelValueType.Numeric &&
                Key(channel.Name).StartsWith(prefix, StringComparison.Ordinal) &&
                !Key(channel.Name).Contains("target", StringComparison.Ordinal)));
        foreach (var channel in imported.Channels.Where(channel => channel.ValueType == ChannelValueType.Numeric))
            Add(channel);

        var descriptors = channels.Select(channel => new CsvTriageEvidenceChannel(channel.Name, channel.Unit, channel.ValueType.ToString(),
            imported.CalculatedChannels.Any(calculated => calculated.Name == channel.Name))).ToArray();
        var rows = new List<CsvTriageEvidenceRow>();
        var start = Math.Max(0, focus - _before);
        var end = focus + Math.Min((long)_after, imported.Reader.SampleCount - 1 - focus);
        for (var sequence = start; sequence <= end; sequence++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var sample = imported.Reader.Read(sequence);
            var timestamp = imported.TimestampOrigin == TimestampOrigin.Elapsed
                ? TimestampFormatter.FormatElapsed(sample.Timestamp.UnixNanoseconds)
                : TimestampFormatter.FormatUtc(sample.Timestamp.UnixNanoseconds);
            var values = channels.Select(channel => Value(sample.GetTypedValue(channel.Id))).ToArray();
            rows.Add(new(sequence, timestamp, boundaries.Contains(sequence), values));
        }
        return new(focus, descriptors, rows);
    }

    private static string Key(string value) => new(value.Where(char.IsLetterOrDigit).Select(char.ToLowerInvariant).ToArray());

    private static CsvTriageEvidenceValue? Value(ChannelValue? value) => value switch
    {
        ChannelValue.Numeric numeric when double.IsFinite(numeric.Value) => new(numeric.Value, null),
        ChannelValue.Boolean flag => new(null, flag.Value.ToString(CultureInfo.InvariantCulture)),
        ChannelValue.Categorical text => new(null, text.Value.Length <= 256 ? text.Value : text.Value[..256] + "… [truncated]"),
        _ => null,
    };
}
