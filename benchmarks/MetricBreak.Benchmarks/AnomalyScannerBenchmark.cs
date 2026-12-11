using System.Diagnostics;
using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Benchmarks;

internal static class AnomalyScannerBenchmark
{
    private const int SampleCount = 5_000;
    private const int ChannelCount = 4;
    private const int Iterations = 3;
    private const long IntervalNanoseconds = 1_000_000_000;

    public static void Run()
    {
        var channels = Enumerable.Range(1, ChannelCount)
            .Select(index => new ChannelDefinition(
                Guid.Parse($"00000000-0000-0000-0000-{index:D12}"),
                $"Channel{index:D2}",
                "unit"))
            .ToArray();
        Console.WriteLine("Anomaly scanner benchmark (in-memory, no CSV)");
        Console.WriteLine($"Samples: {SampleCount:N0}; numeric channels: {ChannelCount}; warm-ups: 1; measured iterations: {Iterations}");
        Console.WriteLine("Input construction and validation are excluded. Detector measurements include evidence collection, but reuse cadence and channel profiles.");
        Console.WriteLine("Allocated bytes are process-wide; complete-scanner measurements include profiling and result construction.");
        foreach (var anomalyHeavy in new[] { false, true })
            RunScenario(anomalyHeavy ? "anomaly-heavy" : "clean", CreateReader(channels, anomalyHeavy), channels);
    }

    private static void RunScenario(string name, ITelemetryReader reader, ChannelDefinition[] channels)
    {
        var options = new AnomalyScanOptions();
        var cadence = RecordingCadenceProfiler.Profile(reader);
        var statistics = channels.ToDictionary(channel => channel.Id,
            channel => ChannelStatisticsProfiler.Profile(reader, channel));
        var scanner = new AnomalyScanner();
        _ = scanner.Scan(reader, channels, options);
        Console.WriteLine($"\n{name} recording:");

        for (var iteration = 1; iteration <= Iterations; iteration++)
        {
            Print(Measure("SpikeDetector", () => CountSpikes(reader, channels, options, cadence)), iteration);
            Print(Measure("FlatlineDetector", () => CountFlatlines(reader, channels, options, cadence, statistics)), iteration);
            Print(Measure("StepChangeDetector", () => CountStepChanges(reader, channels, options, cadence)), iteration);
            Print(Measure("ChannelDropoutDetector", () => CountChannelDropouts(reader, channels)), iteration);
            Print(Measure("RecordingGapDetector", () => CountRecordingGaps(reader, cadence, options)), iteration);
            Print(Measure("CompleteScanner", () => scanner.Scan(reader, channels, options).TotalSuggestionCount), iteration);
        }

        if (name == "anomaly-heavy")
            MeasureCancellation(reader, channels, options);
    }

    private static long CountSpikes(ITelemetryReader reader, ChannelDefinition[] channels,
        AnomalyScanOptions options, RecordingCadenceStatistics cadence)
    {
        var evidence = new List<SpikeEvidence>();
        foreach (var channel in channels)
            SpikeDetector.DetectChannel(reader, channel, options, evidence.Add, cadence);
        return evidence.Count;
    }

    private static long CountFlatlines(ITelemetryReader reader, ChannelDefinition[] channels,
        AnomalyScanOptions options, RecordingCadenceStatistics cadence,
        IReadOnlyDictionary<Guid, ChannelStatistics> statistics)
    {
        var evidence = new List<FlatlineEvidence>();
        foreach (var channel in channels)
            FlatlineDetector.DetectChannel(reader, channel, options, evidence.Add, cadence, statistics[channel.Id]);
        return evidence.Count;
    }

    private static long CountStepChanges(ITelemetryReader reader, ChannelDefinition[] channels,
        AnomalyScanOptions options, RecordingCadenceStatistics cadence)
    {
        var evidence = new List<StepChangeEvidence>();
        foreach (var channel in channels)
            StepChangeDetector.DetectChannel(reader, channel, options, evidence.Add, cadence);
        return evidence.Count;
    }

    private static long CountChannelDropouts(ITelemetryReader reader, ChannelDefinition[] channels)
    {
        var evidence = new List<ChannelDropoutEvidence>();
        foreach (var channel in channels)
            DropoutDetector.DetectChannel(reader, channel, evidence.Add);
        return evidence.Count;
    }

    private static long CountRecordingGaps(ITelemetryReader reader,
        RecordingCadenceStatistics cadence, AnomalyScanOptions options)
    {
        var evidence = new List<RecordingGapEvidence>();
        DropoutDetector.DetectRecordingGaps(reader, cadence, options, evidence.Add);
        return evidence.Count;
    }

    private static void MeasureCancellation(ITelemetryReader reader, ChannelDefinition[] channels,
        AnomalyScanOptions options)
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
            _ = new AnomalyScanner().Scan(reader, channels, options, progress, cancellation.Token);
            throw new InvalidOperationException("The cancellation benchmark completed without observing cancellation.");
        }
        catch (OperationCanceledException)
        {
            var elapsed = Stopwatch.GetElapsedTime(started).TotalMilliseconds;
            var allocated = GC.GetTotalAllocatedBytes(precise: true) - allocatedBefore;
            Console.WriteLine($"  Cancellation after first completed channel: {elapsed:N2} ms, {allocated:N0} allocated bytes (partial result discarded)");
        }
    }

    private static Measurement Measure(string name, Func<long> operation)
    {
        GC.Collect();
        GC.WaitForPendingFinalizers();
        GC.Collect();
        var allocatedBefore = GC.GetTotalAllocatedBytes(precise: true);
        var started = Stopwatch.GetTimestamp();
        var findings = operation();
        var elapsed = Stopwatch.GetElapsedTime(started).TotalMilliseconds;
        var allocated = GC.GetTotalAllocatedBytes(precise: true) - allocatedBefore;
        return new Measurement(name, elapsed, allocated, findings);
    }

    private static void Print(Measurement result, int iteration) =>
        Console.WriteLine($"  Iteration {iteration}: {result.Name,-23} {result.ElapsedMilliseconds,9:N2} ms, {result.AllocatedBytes,12:N0} bytes, {result.FindingCount,6:N0} findings");

    private static InMemoryTelemetryReader CreateReader(ChannelDefinition[] channels, bool anomalyHeavy)
    {
        var index = new ChannelIndex(channels.Select(channel => channel.Id));
        var samples = new TelemetrySample[SampleCount];
        for (var sequence = 0; sequence < SampleCount; sequence++)
        {
            var values = new double?[ChannelCount];
            for (var channel = 0; channel < ChannelCount; channel++)
            {
                var value = 100 + ((sequence * 13 + channel * 7) % 101) * 0.1;
                if (anomalyHeavy && channel == 0 && sequence is >= 1_000 and < 1_080)
                    value = 10;
                if (anomalyHeavy && channel == 1 && sequence >= 2_500)
                    value += 80;
                if (anomalyHeavy && channel == 2 && sequence is >= 1_500 and < 1_520)
                    values[channel] = null;
                else
                    values[channel] = anomalyHeavy && channel == 3 && sequence is 700 or 3_000
                        ? value + 250
                        : value;
            }

            var timestampSequence = anomalyHeavy && sequence >= 3_500 ? sequence + 100 : sequence;
            samples[sequence] = new TelemetrySample(sequence,
                new TelemetryTimestamp(timestampSequence * IntervalNanoseconds), index, values);
        }
        return new InMemoryTelemetryReader(Guid.Parse("10000000-0000-0000-0000-000000000002"), samples);
    }

    private sealed record Measurement(string Name, double ElapsedMilliseconds, long AllocatedBytes, long FindingCount);

    private sealed class CancelAfterFirstChannelProgress(CancellationTokenSource cancellation) : IProgress<AnomalyScanProgress>
    {
        public void Report(AnomalyScanProgress value)
        {
            if (value.Stage == AnomalyScanStage.Detecting && value.CompletedChannels == 1)
                cancellation.Cancel();
        }
    }
}
