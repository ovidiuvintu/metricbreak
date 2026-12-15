using System.Diagnostics;
using System.Text.Json;
using MetricBreak.Api.Sessions;
using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Benchmarks;

internal static class AnomalyFilterBenchmark
{
    private const int SampleCount = 100_000;
    private const int ChannelCount = 20;
    private const int Iterations = 5;

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static void Run()
    {
        var channels = Enumerable.Range(1, ChannelCount)
            .Select(index => new ChannelDefinition(
                Guid.Parse($"60000000-0000-0000-0000-{index:D12}"),
                $"Channel{index:D3}",
                "unit"))
            .ToArray();
        var reader = CreateReader(channels);

        Console.WriteLine("Anomaly filter benchmark (in-memory, no CSV)");
        Console.WriteLine($".NET: {System.Runtime.InteropServices.RuntimeInformation.FrameworkDescription}");
        Console.WriteLine($"OS: {System.Runtime.InteropServices.RuntimeInformation.OSDescription}");
        Console.WriteLine($"Samples: {SampleCount:N0}; numeric channels: {ChannelCount}; warm-ups: 1; measured iterations: {Iterations}");
        Console.WriteLine("Workload: typical-primary (1% missing, one step change on Channel001 and one step change on Channel002)");

        var scenarios = new (string Name, AnomalyScanOptions Options)[]
        {
            ("unfiltered", new AnomalyScanOptions()),
            ("type-filtered", new AnomalyScanOptions(anomalyType: AnomalyType.Spike)),
            ("channel-filtered", new AnomalyScanOptions(channelId: channels[0].Id)),
            ("combined", new AnomalyScanOptions(anomalyType: AnomalyType.Spike, channelId: channels[0].Id)),
        };

        foreach (var scenario in scenarios)
            RunScenario(reader, channels, scenario.Name, scenario.Options);

        RunCancellation(reader, channels);
    }

    private static void RunScenario(ITelemetryReader reader, ChannelDefinition[] channels, string name, AnomalyScanOptions options)
    {
        var scanner = new AnomalyScanner();
        _ = scanner.Scan(reader, channels, options);

        var elapsed = new double[Iterations];
        var allocated = new long[Iterations];
        var payloadSizes = new long[Iterations];
        AnomalyScanResult? last = null;

        for (var iteration = 0; iteration < Iterations; iteration++)
        {
            GC.Collect();
            GC.WaitForPendingFinalizers();
            GC.Collect();

            var allocatedBefore = GC.GetTotalAllocatedBytes(precise: true);
            var started = Stopwatch.GetTimestamp();
            last = scanner.Scan(reader, channels, options);
            elapsed[iteration] = Stopwatch.GetElapsedTime(started).TotalMilliseconds;
            allocated[iteration] = GC.GetTotalAllocatedBytes(precise: true) - allocatedBefore;

            var response = AnomalyScanResponseMapper.Map(last);
            payloadSizes[iteration] = JsonSerializer.SerializeToUtf8Bytes(response, JsonOptions).Length;
        }

        Array.Sort(elapsed);
        Array.Sort(allocated);
        Array.Sort(payloadSizes);
        var medianElapsed = elapsed[Iterations / 2];
        var medianAllocated = allocated[Iterations / 2];
        var medianPayload = payloadSizes[Iterations / 2];

        Console.WriteLine($"{name}: median={medianElapsed:N2} ms; median allocations={medianAllocated:N0} bytes; payload={medianPayload:N0} UTF-8 bytes; " +
                          $"emissions={last?.DetectedSuggestionCount:N0}; eligible={last?.TotalSuggestionCount:N0}; returned={last?.Suggestions.Count:N0}; truncated={last?.Truncated}");
    }

    private static void RunCancellation(ITelemetryReader reader, ChannelDefinition[] channels)
    {
        GC.Collect();
        GC.WaitForPendingFinalizers();
        GC.Collect();

        using var cancellation = new CancellationTokenSource();
        var progress = new CancelAfterFirstChannelProgress(cancellation);
        var allocatedBefore = GC.GetTotalAllocatedBytes(precise: true);
        var started = Stopwatch.GetTimestamp();

        try
        {
            _ = new AnomalyScanner().Scan(reader, channels, new AnomalyScanOptions(), progress, cancellation.Token);
            Console.WriteLine("cancellation: no cancellation observed");
        }
        catch (OperationCanceledException)
        {
            Console.WriteLine($"cancellation: after first completed channel={Stopwatch.GetElapsedTime(started).TotalMilliseconds:N2} ms; " +
                              $"allocated={GC.GetTotalAllocatedBytes(precise: true) - allocatedBefore:N0} bytes; partial result discarded");
        }
    }

    private static ITelemetryReader CreateReader(ChannelDefinition[] channels)
    {
        var random = new Random(1729);
        var index = new ChannelIndex(channels.Select(static channel => channel.Id));
        var samples = new TelemetrySample[SampleCount];

        for (var sequence = 0; sequence < SampleCount; sequence++)
        {
            var values = new double?[ChannelCount];
            for (var channel = 0; channel < ChannelCount; channel++)
            {
                var value = 100 + channel * 3 + Math.Sin(sequence * 0.013 + channel) * 2;
                if (channel == 0 && sequence is >= 20_000 and < 20_030)
                    value = 500;
                if (channel == 1 && sequence >= 55_000)
                    value += 40;
                if (random.NextDouble() < 0.01)
                    value = double.NaN;
                values[channel] = value;
            }

            samples[sequence] = new TelemetrySample(sequence,
                new TelemetryTimestamp(sequence * 1_000_000_000L), index, values);
        }

        return new InMemoryTelemetryReader(Guid.Parse("60000000-0000-0000-0000-000000000001"), samples);
    }

    private sealed class CancelAfterFirstChannelProgress(CancellationTokenSource cancellation) : IProgress<AnomalyScanProgress>
    {
        public void Report(AnomalyScanProgress value)
        {
            if (value.Stage == AnomalyScanStage.Detecting && value.CompletedChannels == 1)
                cancellation.Cancel();
        }
    }
}
