namespace MetricBreak.SampleGenerator;

internal static class Program
{
    private static int Main(string[] args)
    {
        try
        {
            IReadOnlyList<Scenario> catalog = ScenarioCatalog.All();
            if (args.Length == 0 || args.SequenceEqual(["--help"]))
            {
                Console.WriteLine("MetricBreak synthetic telemetry generator");
                Console.WriteLine("  --list");
                Console.WriteLine("  --scenario <id> [--output <samples-folder>] [--force]");
                Console.WriteLine("  --all [--output <samples-folder>] [--force]");
                return 0;
            }
            if (args.SequenceEqual(["--list"]))
            {
                foreach (Scenario scenario in catalog)
                    Console.WriteLine($"{scenario.Id,-28} {scenario.TickCount,6} ticks · {scenario.Channels.Length,3} channels · {scenario.Description}");
                return 0;
            }

            string? id = null;
            string? output = null;
            bool all = false;
            bool force = false;
            for (int index = 0; index < args.Length; index++)
            {
                switch (args[index])
                {
                    case "--scenario" when id is null && index + 1 < args.Length:
                        id = args[++index];
                        break;
                    case "--output" when output is null && index + 1 < args.Length:
                        output = args[++index];
                        break;
                    case "--all" when !all:
                        all = true;
                        break;
                    case "--force" when !force:
                        force = true;
                        break;
                    default:
                        throw new ArgumentException($"Unknown, repeated, or incomplete argument: {args[index]}");
                }
            }
            if (all == (id is not null)) throw new ArgumentException("Choose exactly one of --all or --scenario <id>.");
            Scenario[] selected = all ? catalog.ToArray() : catalog.Where(scenario => scenario.Id == id).ToArray();
            if (selected.Length == 0) throw new ArgumentException($"Unknown scenario '{id}'. Use --list.");

            string destination = Path.GetFullPath(output ?? FindSamplesFolder());
            IReadOnlyList<AnswerKey> keys = ScenarioWriter.Generate(selected, destination, force);
            foreach (AnswerKey key in keys)
                Console.WriteLine($"{key.ScenarioId}: {key.RecordedSamples} samples, {key.Events.Length} answer-key entries, SHA-256 {key.RecordingSha256}");
            Console.WriteLine($"Outputs: {destination}");
            return 0;
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or ArgumentException)
        {
            Console.Error.WriteLine(exception.Message);
            return 1;
        }
    }

    private static string FindSamplesFolder()
    {
        DirectoryInfo? directory = new(Environment.CurrentDirectory);
        while (directory is not null)
        {
            if (File.Exists(Path.Combine(directory.FullName, "MetricBreak.slnx")))
                return Path.Combine(directory.FullName, "samples");
            directory = directory.Parent;
        }
        throw new ArgumentException("Run from the MetricBreak repository or specify --output explicitly.");
    }
}
