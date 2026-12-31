using System.Text.RegularExpressions;

namespace MetricBreak.Ingestion.Csv;

public sealed record RecordingMetadataValue(string Field, string Value, string Source);

public static class RecordingMetadata
{
    private static readonly Dictionary<string, string> Keys = new(StringComparer.OrdinalIgnoreCase)
    {
        ["operator"] = "operator", ["asset"] = "asset", ["pad"] = "padName", ["padname"] = "padName",
        ["well"] = "wellName", ["wellname"] = "wellName", ["api"] = "apiUwi", ["apinumber"] = "apiUwi",
        ["wellapi"] = "apiUwi", ["wellapinumber"] = "apiUwi",
        ["uwi"] = "apiUwi", ["apiuwi"] = "apiUwi", ["stagenumber"] = "stageNumber",
        ["fracstagenumber"] = "stageNumber", ["treatmentattempt"] = "attempt", ["attempt"] = "attempt",
        ["treatmentstart"] = "treatmentStart", ["datatype"] = "dataType", ["sampleinterval"] = "sampleInterval",
        ["datastatus"] = "dataStatus", ["fileversion"] = "fileVersion"
    };

    internal static RecordingMetadataValue? ReadRow(IReadOnlyList<string> fields)
    {
        if (fields.Count is < 1 or > 2 || TimestampColumnDetector.NamesATimestamp(fields[0])) return null;
        var key = fields[0].Trim().TrimStart('#', '/').Trim();
        string value;
        if (fields.Count == 2) value = fields[1].Trim();
        else
        {
            var split = key.IndexOfAny([':', '=']);
            if (split < 1) return null;
            value = key[(split + 1)..].Trim();
            key = key[..split];
        }
        key = new string(key.Where(char.IsLetterOrDigit).ToArray());
        return Keys.TryGetValue(key, out var field)
            ? new(field, value, "csvHeader") : null;
    }

    public static IReadOnlyList<RecordingMetadataValue> FromFilename(string filename)
    {
        var match = Regex.Match(Path.GetFileNameWithoutExtension(filename),
            @"^(?<pad>[A-Za-z0-9-]+)_(?<well>[A-Za-z0-9-]+)_(?<api>[0-9]{10,14})_Stg(?<stage>[0-9]+)(?:_Run(?<attempt>[0-9]+))?_(?<date>[0-9]{8})_(?<type>[A-Za-z0-9-]+)_(?<status>[A-Za-z0-9-]+)$",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        if (!match.Success || !DateOnly.TryParseExact(match.Groups["date"].Value, "yyyyMMdd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var date)) return [];
        var values = new List<RecordingMetadataValue>();
        foreach (var (group, field) in new[] { ("pad", "padName"), ("well", "wellName"), ("api", "apiUwi"), ("stage", "stageNumber"), ("attempt", "attempt"), ("type", "dataType"), ("status", "dataStatus") })
            if (match.Groups[group].Success) values.Add(new(field, match.Groups[group].Value, "filename"));
        values.Add(new("treatmentDate", date.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture), "filename"));
        return values;
    }
}
