using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace MetricBreak.SampleGenerator;

public static class ScenarioWriter
{
    private static readonly DateTimeOffset Start = new(2026, 11, 22, 14, 0, 0, TimeSpan.Zero);
    private static readonly UTF8Encoding Utf8 = new(false, true);
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    public static string Timestamp(Scenario scenario, int tick) =>
        Start.AddMilliseconds((long)tick * scenario.IntervalMilliseconds)
            .ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);

    public static string RecordingPath(Scenario scenario) =>
        Path.Combine(scenario.Domain, "recordings", scenario.Id + ".csv");
    public static string AnswerKeyPath(Scenario scenario) =>
        Path.Combine(scenario.Domain, "answer-keys", scenario.Id + ".truth.json");
    public static string PresetPath(Scenario scenario) =>
        Path.Combine(scenario.Domain, "presets", scenario.Id + ".json");

    /// <summary>Stages all outputs before checking for collisions. Existing unequal files
    /// are protected unless replace is explicitly requested; unrelated files are never deleted.</summary>
    public static IReadOnlyList<AnswerKey> Generate(IEnumerable<Scenario> scenarios, string output, bool replace = false)
    {
        Scenario[] selected = scenarios.ToArray();
        if (selected.Length == 0) throw new ArgumentException("Select at least one scenario.", nameof(scenarios));
        string root = Path.GetFullPath(output);
        string staging = Path.Combine(Path.GetTempPath(), "metricbreak-generator-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(staging);
        try
        {
            List<AnswerKey> keys = [];
            List<string> paths = [];
            foreach (Scenario scenario in selected)
            {
                Validate(scenario);
                keys.Add(WriteScenario(staging, scenario));
                paths.Add(RecordingPath(scenario));
                paths.Add(AnswerKeyPath(scenario));
                if (scenario.Preset is not null) paths.Add(PresetPath(scenario));
            }
            if (paths.Distinct(StringComparer.OrdinalIgnoreCase).Count() != paths.Count)
                throw new ArgumentException("Duplicate scenario output paths.", nameof(scenarios));

            // Complete collision preflight before publishing any files.
            foreach (string relative in paths)
            {
                string destination = Path.Combine(root, relative);
                if (Directory.Exists(destination))
                    throw new IOException($"Output path is a directory: {destination}");
                if (File.Exists(destination) && !replace && !SameFile(Path.Combine(staging, relative), destination))
                    throw new IOException($"Output already exists and differs: {destination}. Use --force only to replace generated outputs.");
            }
            foreach (string relative in paths)
            {
                string source = Path.Combine(staging, relative);
                string destination = Path.Combine(root, relative);
                if (File.Exists(destination) && SameFile(source, destination)) continue;
                Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
                // Publish each complete file from its destination directory.
                string pending = destination + "." + Guid.NewGuid().ToString("N") + ".tmp";
                try
                {
                    File.Copy(source, pending);
                    File.Move(pending, destination, overwrite: replace);
                }
                finally
                {
                    if (File.Exists(pending)) File.Delete(pending);
                }
            }
            return keys;
        }
        finally
        {
            Directory.Delete(staging, recursive: true);
        }
    }

    private static AnswerKey WriteScenario(string root, Scenario scenario)
    {
        string csv = Path.Combine(root, RecordingPath(scenario));
        Directory.CreateDirectory(Path.GetDirectoryName(csv)!);
        (int?[] sequences, int?[] observedTicks, int count) = WriteCsvFile(csv, scenario);
        EventTruth Map(InjectedEvent item)
        {
            int[] present = Enumerable.Range(item.StartTick, item.EndTickExclusive - item.StartTick)
                .Where(tick => sequences[tick].HasValue).ToArray();
            int? first = present.Length > 0 ? present[0] : null;
            int? last = present.Length > 0 ? present[^1] : null;
            int? next = sequences.Skip(item.EndTickExclusive).FirstOrDefault(sequence => sequence.HasValue);
            return new(item.Id, item.Type, item.Channels, item.Description, item.StartTick, item.EndTickExclusive,
                Timestamp(scenario, item.StartTick), Timestamp(scenario, item.EndTickExclusive),
                first is int start ? Timestamp(scenario, observedTicks[start]!.Value) : null,
                first is int a ? sequences[a] : null, last is int b ? sequences[b] : null, next,
                item.BreakpointName, item.ExpectedFirstHitTick,
                item.ExpectedFirstHitTick is int hit ? sequences[hit] : null);
        }
        HashSet<string> expectedRuleNames = scenario.Events.Where(item => item.BreakpointName is not null)
            .Select(item => item.BreakpointName!).ToHashSet(StringComparer.Ordinal);
        string[] neverMatch = scenario.Preset?.Breakpoints.Where(rule => !expectedRuleNames.Contains(rule.Name))
            .Select(rule => rule.Name).ToArray() ?? [];
        AnswerKey key = new(1, scenario.Id, scenario.Description, scenario.Seed, scenario.TickCount, count,
            scenario.IntervalMilliseconds, Timestamp(scenario, 0), Hash(csv), scenario.Events.Select(Map).ToArray(), neverMatch);

        WriteJson(Path.Combine(root, AnswerKeyPath(scenario)), key);
        if (scenario.Preset is not null) WriteJson(Path.Combine(root, PresetPath(scenario)), scenario.Preset);
        return key;
    }

    /// <summary>Render the same deterministic CSV used by the command-line generator.</summary>
    public static string RenderCsv(Scenario scenario)
    {
        Validate(scenario);
        using StringWriter writer = new(CultureInfo.InvariantCulture) { NewLine = "\n" };
        WriteRecording(scenario, writer);
        return writer.ToString();
    }

    private static (int?[] Sequences, int?[] ObservedTicks, int Count) WriteCsvFile(string path, Scenario scenario)
    {
        using StreamWriter writer = new(path, false, Utf8) { NewLine = "\n" };
        return WriteRecording(scenario, writer);
    }

    private static (int?[] Sequences, int?[] ObservedTicks, int Count) WriteRecording(Scenario scenario, TextWriter writer)
    {
        int?[] sequences = new int?[scenario.TickCount];
        int?[] observedTicks = new int?[scenario.TickCount];
        int count = 0;
        writer.WriteLine("Timestamp," + string.Join(",", scenario.Channels.Select(Escape)));
        writer.WriteLine("," + string.Join(",", scenario.Units.Select(unit => Escape($"[{unit}]"))));
        for (int tick = 0; tick < scenario.TickCount; tick++)
        {
            SampleRow? row = scenario.Row(tick);
            if (row is null) continue;
            if (row.Values.Length != scenario.Channels.Length || row.TimestampTick < 0 ||
                row.TimestampTick >= scenario.TickCount)
                throw new InvalidDataException($"Invalid generated row at {scenario.Id} tick {tick}.");
            sequences[tick] = count++;
            observedTicks[tick] = row.TimestampTick;
            writer.Write(Timestamp(scenario, row.TimestampTick));
            foreach (decimal? value in row.Values)
            {
                writer.Write(',');
                if (value.HasValue)
                    writer.Write(Math.Round(value.Value, 3, MidpointRounding.AwayFromZero)
                        .ToString("0.000", CultureInfo.InvariantCulture));
            }
            writer.WriteLine();
        }
        if (scenario.Timeline.Length > 0)
        {
            writer.WriteLine();
            writer.WriteLine("Timestamp,Type,Name,Description");
            foreach (Annotation annotation in scenario.Timeline.OrderBy(item => item.Tick))
            {
                writer.WriteLine(string.Join(",", Timestamp(scenario, annotation.Tick), Escape(annotation.Type),
                    Escape(annotation.Name), Escape(annotation.Description)));
            }
        }
        return (sequences, observedTicks, count);
    }

    private static void WriteJson<T>(string path, T value)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        string json = JsonSerializer.Serialize(value, JsonOptions).Replace("\r\n", "\n", StringComparison.Ordinal);
        File.WriteAllText(path, json + "\n", Utf8);
    }

    private static string Hash(string path)
    {
        using FileStream stream = File.OpenRead(path);
        return Convert.ToHexString(SHA256.HashData(stream));
    }

    private static bool SameFile(string a, string b) => new FileInfo(a).Length == new FileInfo(b).Length &&
        string.Equals(Hash(a), Hash(b), StringComparison.Ordinal);
    private static string Escape(string value) =>
        value.Contains(',') || value.Contains('"') || value.Contains('\n') || value.Contains('\r')
            ? "\"" + value.Replace("\"", "\"\"", StringComparison.Ordinal) + "\"" : value;

    private static void Validate(Scenario scenario)
    {
        static bool SafePart(string part) => part.Length > 0 && part.All(c => char.IsAsciiLetterOrDigit(c) || c == '-');
        if (!SafePart(scenario.Id) || !SafePart(scenario.Domain) ||
            scenario.TickCount is < 1 or > 32400 || scenario.IntervalMilliseconds <= 0 ||
            scenario.Channels.Length is < 1 or > 100 || scenario.Units.Length != scenario.Channels.Length ||
            scenario.Units.Any(unit => string.IsNullOrWhiteSpace(unit) || !unit.Any(char.IsLetter)) ||
            scenario.Channels.Distinct(StringComparer.OrdinalIgnoreCase).Count() != scenario.Channels.Length)
            throw new ArgumentException("Invalid scenario identity, cadence, or recording size.");
        foreach (InjectedEvent item in scenario.Events)
        {
            if (item.StartTick < 0 || item.EndTickExclusive <= item.StartTick ||
                item.EndTickExclusive > scenario.TickCount ||
                item.Channels.Any(channel => !scenario.Channels.Contains(channel, StringComparer.Ordinal)) ||
                (item.ExpectedFirstHitTick is int hit && (hit < item.StartTick || hit >= item.EndTickExclusive)) ||
                (item.BreakpointName is not null && scenario.Preset?.Breakpoints.Any(rule => rule.Name == item.BreakpointName) != true) ||
                ((item.BreakpointName is null) != (item.ExpectedFirstHitTick is null)))
                throw new ArgumentException($"Invalid ground-truth event {item.Id}.");
        }
        if (scenario.Timeline.Any(item => item.Tick < 0 || item.Tick >= scenario.TickCount))
            throw new ArgumentException("Timeline annotation outside recording.");
    }
}
