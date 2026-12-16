using System.Diagnostics;
using System.Text.Json;
using MetricBreak.Api.Sessions;
using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Benchmarks;

/// <summary>Measures the additional scan and response cost of grouping a high-cardinality workload.</summary>
internal static class AnomalyEpisodeBenchmark
{
    public static void Run()
    {
        const int runs = 5;
        var channels = Enumerable.Range(1, 100).Select(i =>
            new ChannelDefinition(new Guid(i, 0, 0, new byte[8]), $"Channel {i}", null)).ToArray();
        var index = new ChannelIndex(channels.Select(channel => channel.Id));
        var samples = Enumerable.Range(0, 4040).Select(sequence => new TelemetrySample(sequence,
            new TelemetryTimestamp(sequence * 1_000_000_000L), index,
            Enumerable.Repeat<double?>(sequence % 40 == 10 ? null : sequence % 7, channels.Length).ToArray())).ToArray();
        var reader = new InMemoryTelemetryReader(Guid.Parse("acc68cfd-a2cc-4d66-aeba-673ea2d129a1"), samples);
        var scanner = new AnomalyScanner();
        var legacy = new AnomalyScanOptions(maximumSuggestions: 100, anomalyType: AnomalyType.Dropout);
        var grouped = new AnomalyScanOptions(maximumSuggestions: 100, anomalyType: AnomalyType.Dropout, includeEpisodes: true);
        var json = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        _ = scanner.Scan(reader, channels, legacy);
        _ = scanner.Scan(reader, channels, grouped);
        var elapsed = new double[2, runs];
        var allocated = new long[2, runs];
        var payload = new int[2];
        for (var run = 0; run < runs; run++)
        {
            // Alternate execution order to reduce warm-cache bias.
            for (var pass = 0; pass < 2; pass++)
            {
                var mode = (run + pass) % 2;
                var before = GC.GetTotalAllocatedBytes(precise: true);
                var start = Stopwatch.GetTimestamp();
                var result = scanner.Scan(reader, channels, mode == 0 ? legacy : grouped);
                elapsed[mode, run] = Stopwatch.GetElapsedTime(start).TotalMilliseconds;
                allocated[mode, run] = GC.GetTotalAllocatedBytes(precise: true) - before;
                payload[mode] = JsonSerializer.SerializeToUtf8Bytes(AnomalyScanResponseMapper.Map(result), json).Length;
                if (result.TotalSuggestionCount != 10_100 || result.Suggestions.Count != 100 ||
                    mode == 1 && (result.EpisodeGrouping?.ProcessedFindingCount != 10_000 ||
                                  result.EpisodeGrouping.ReturnedFindingCount != 10_000))
                    throw new InvalidOperationException("Unexpected retention or grouping counts.");
            }
        }

        Console.WriteLine("Episode grouping: 4,040 samples x 100 numeric channels, 10,100 eligible dropouts; five alternating runs.");
        for (var mode = 0; mode < 2; mode++)
        {
            var label = mode == 0 ? "legacy" : "episodes";
            var medianTime = Enumerable.Range(0, runs).Select(run => elapsed[mode, run]).Order().ElementAt(runs / 2);
            var medianAllocation = Enumerable.Range(0, runs).Select(run => allocated[mode, run]).Order().ElementAt(runs / 2);
            Console.WriteLine($"{label}: median scan {medianTime:N2} ms; median allocated {medianAllocation:N0} bytes; JSON {payload[mode]:N0} bytes");
        }
    }
}
