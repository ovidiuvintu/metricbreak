using MetricBreak.Domain.Recordings;

namespace MetricBreak.Ingestion.Csv;

/// <summary>
/// A confirmed interpretation of one CSV column. SourceUnit is the declared
/// unit (null if absent); AssumedSourceUnit is an explicit user assertion only
/// for files that do not declare a unit. Name and Unit describe replay values.
/// </summary>
public sealed record CsvChannelMapping(
    string SourceName, string? SourceUnit, string Name, string? Unit, string? AssumedSourceUnit = null);

public static class CsvChannelMappings
{
    // Fixed, case-sensitive unit definitions. Never infer units from a name
    // or change the case of SI prefixes (MPa and mPa are not interchangeable).
    private sealed record UnitDefinition(string Dimension, double Scale, double Offset = 0);
    private static readonly Dictionary<string, UnitDefinition> Units = new(StringComparer.Ordinal)
    {
        ["psi"] = new("pressure", 6894.757293168),
        ["PSI"] = new("pressure", 6894.757293168),
        ["Pa"] = new("pressure", 1),
        ["kPa"] = new("pressure", 1000),
        ["MPa"] = new("pressure", 1_000_000),
        ["bar"] = new("pressure", 100_000),
        ["bbl/min"] = new("volume-rate", 158.987294928),
        ["L/min"] = new("volume-rate", 1),
        ["m3/min"] = new("volume-rate", 1000),
        ["m³/min"] = new("volume-rate", 1000),
        ["bbl"] = new("volume", 158.987294928),
        ["L"] = new("volume", 1),
        ["m3"] = new("volume", 1000),
        ["m³"] = new("volume", 1000),
        ["degC"] = new("temperature", 1),
        ["°C"] = new("temperature", 1),
        ["degF"] = new("temperature", 5d / 9, -32 * (5d / 9)),
        ["°F"] = new("temperature", 5d / 9, -32 * (5d / 9)),
    };

    // Recognizing a declared unit is distinct from assigning a conversion.
    // In particular, bpm can mean barrels/minute OR beats/minute; ppa and ppg
    // can use different reference volumes. Preserve these as written.
    private static readonly HashSet<string> AdditionalUnitTokens = new(StringComparer.Ordinal)
    {
        "UTC", "utc", "s", "sec", "seconds", "ms", "us", "ns", "min", "hr", "h",
        "bpm", "BPM", "gpm", "GPM", "gal/min", "gal", "gpt", "gal/1000gal",
        "ppg", "PPG", "ppa", "PPA", "lb/gal", "kg/m3", "kg/m³",
        "lb", "lbs", "klb", "klbs", "ton", "tons", "kg", "t",
        "lb/min", "lbs/min", "kg/min", "ft", "m", "in", "hp", "hhp", "rpm", "spm", "Hz", "%",
        "unitless", "count",
    };

    internal static bool IsKnownUnitToken(string unit) =>
        Units.ContainsKey(unit) || AdditionalUnitTokens.Contains(unit);

    internal static bool IsMeasurementUnit(string? unit) => unit is not null &&
        unit is not ("UTC" or "utc" or "unitless" or "count") && IsKnownUnitToken(unit);

    /// <summary>Validate the full final channel namespace and exact source signature.</summary>
    public static void Validate(IReadOnlyList<string> headers, IReadOnlyList<string?> units,
        int timestampColumnIndex, IReadOnlyList<CsvChannelMapping>? mappings, int? timeColumnIndex = null)
    {
        if (mappings is null || mappings.Count == 0) return;
        if (headers.Count != units.Count || timestampColumnIndex < 0 || timestampColumnIndex >= headers.Count ||
            mappings.Count > RecordingLimits.MaximumChannels)
            throw new ArgumentException("Invalid CSV channel mapping.");

        var indexes = new Dictionary<string, int>(StringComparer.Ordinal);
        for (var i = 0; i < headers.Count; i++)
            if (i != timestampColumnIndex && i != timeColumnIndex) indexes.Add(headers[i], i);

        var bySource = new Dictionary<string, CsvChannelMapping>(StringComparer.Ordinal);
        foreach (var mapping in mappings)
        {
            if (mapping is null || !ValidSourceName(mapping.SourceName) || !ValidName(mapping.Name) ||
                !ValidUnit(mapping.SourceUnit) || !ValidUnit(mapping.Unit) || !ValidUnit(mapping.AssumedSourceUnit))
                throw new ArgumentException("Channel mappings require valid names and units.");
            if (!indexes.TryGetValue(mapping.SourceName, out var index) || !bySource.TryAdd(mapping.SourceName, mapping))
                throw new ArgumentException($"Unknown, timestamp, or duplicate source column '{mapping.SourceName}'.");
            if (!string.Equals(units[index], mapping.SourceUnit, StringComparison.Ordinal))
                throw new ArgumentException($"The declared unit for '{mapping.SourceName}' has changed. Review the mapping.");
            _ = ConversionFor(mapping);
        }

        var finalNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var source in indexes.Keys)
        {
            var finalName = bySource.TryGetValue(source, out var mapping) ? mapping.Name : source;
            if (!finalNames.Add(finalName))
                throw new ArgumentException($"Duplicate canonical channel name '{finalName}'. Choose distinct names.");
        }
    }

    internal static (double Scale, double Offset) ConversionFor(CsvChannelMapping mapping)
    {
        if (mapping.SourceUnit is not null && mapping.AssumedSourceUnit is not null)
            throw new ArgumentException($"'{mapping.SourceName}' already declares a unit. Do not override it.");
        var input = mapping.SourceUnit ?? mapping.AssumedSourceUnit;
        var output = mapping.Unit;
        if (string.Equals(input, output, StringComparison.Ordinal))
            return (1, 0);
        if (input is null || output is null)
            throw new ArgumentException($"Confirm both actual and target units for '{mapping.SourceName}', or keep its original unit.");
        if (!Units.TryGetValue(input, out var from) || !Units.TryGetValue(output, out var to) ||
            from.Dimension != to.Dimension)
            throw new ArgumentException($"Cannot convert '{mapping.SourceName}' from '{input}' to '{output}'. Use compatible supported units.");
        return (from.Scale / to.Scale, (from.Offset - to.Offset) / to.Scale);
    }

    internal static bool ChangesUnit(CsvChannelMapping mapping) =>
        !string.Equals(mapping.SourceUnit, mapping.Unit, StringComparison.Ordinal) || mapping.AssumedSourceUnit is not null;

    private static bool ValidSourceName(string? name) => !string.IsNullOrWhiteSpace(name) && name.Length <= 256 && !name.Any(char.IsControl);
    private static bool ValidName(string? name) => ValidSourceName(name) && name == name!.Trim();
    private static bool ValidUnit(string? unit) => unit is null ||
        (!string.IsNullOrWhiteSpace(unit) && unit.Length <= 128 && unit == unit.Trim() && !unit.Any(char.IsControl));
}
