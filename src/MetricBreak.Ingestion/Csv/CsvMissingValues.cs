using System.Globalization;

namespace MetricBreak.Ingestion.Csv;

/// <summary>
/// Cells stored as a missing measurement. Blank cells, text tokens, and
/// non-finite numbers are missing on every channel. Numeric sentinels are
/// missing only after a channel is inferred as numeric, so they do not turn
/// that channel into text. Ambiguous quality words are numeric-only as well,
/// so a genuine categorical state such as Offline is preserved.
/// </summary>
public sealed class CsvMissingValues
{
    public static IReadOnlyList<string> DefaultTextTokens { get; } =
    [
        "n/a",
        "na",
        "null",
        "nan",
        "infinity",
        "-infinity",
        "+infinity",
        "-",
        "--",
        "#n/a",
        "#value!",
        "#div/0!",
    ];

    // These may also be legitimate states on categorical channels. Treat them
    // as missing only after other observations establish a numeric channel.
    public static IReadOnlyList<string> DefaultNumericQualityTokens { get; } =
    [
        "bad", "error", "err", "timeout", "i/o timeout", "offline",
        "comm fail", "---", "?", "undef",
    ];

    public static IReadOnlyList<double> DefaultNumericSentinels { get; } =
    [
        -999.25,
        -9999,
        -999,
    ];

    public static CsvMissingValues Default { get; } = new();

    private readonly HashSet<string> _textTokens;
    private readonly HashSet<double> _numericSentinels;
    private readonly HashSet<string> _numericQualityTokens;

    public CsvMissingValues(
        IEnumerable<string>? textTokens = null,
        IEnumerable<double>? numericSentinels = null)
    {
        _textTokens = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var token in textTokens ?? DefaultTextTokens)
        {
            if (string.IsNullOrWhiteSpace(token))
                continue;

            _textTokens.Add(token.Trim());
        }

        _numericQualityTokens = new HashSet<string>(
            textTokens is null ? DefaultNumericQualityTokens : Array.Empty<string>(),
            StringComparer.OrdinalIgnoreCase);

        _numericSentinels = [];
        foreach (var sentinel in numericSentinels ?? DefaultNumericSentinels)
        {
            if (!double.IsFinite(sentinel))
            {
                throw new ArgumentOutOfRangeException(
                    nameof(numericSentinels),
                    "A numeric sentinel must be a finite number.");
            }

            _numericSentinels.Add(sentinel);
        }
    }

    public bool IsTextMissing(string value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return true;

        var trimmed = value.Trim();
        if (_textTokens.Contains(trimmed))
            return true;

        return double.TryParse(
                trimmed,
                NumberStyles.Float,
                CultureInfo.InvariantCulture,
                out var number)
            && !double.IsFinite(number);
    }

    public bool IsNumericSentinel(string value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return false;

        return double.TryParse(
                value.Trim(),
                NumberStyles.Float,
                CultureInfo.InvariantCulture,
                out var number)
            && _numericSentinels.Contains(number);
    }

    internal bool IsNumericQualityToken(string value) =>
        _numericQualityTokens.Contains(value.Trim());

    public bool IsReportedMissing(string value, bool numericChannel) =>
        IsTextToken(value) || (numericChannel && (IsNumericSentinel(value) || IsNumericQualityToken(value)));

    private bool IsTextToken(string value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return false;

        var trimmed = value.Trim();
        if (_textTokens.Contains(trimmed))
            return true;

        return double.TryParse(
                trimmed,
                NumberStyles.Float,
                CultureInfo.InvariantCulture,
                out var number)
            && !double.IsFinite(number);
    }
}
