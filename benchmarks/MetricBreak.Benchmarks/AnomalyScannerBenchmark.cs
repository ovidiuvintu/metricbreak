using System.Diagnostics;
using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Benchmarks;

internal static class AnomalyScannerBenchmark
{
    private const int _sampleCount = 5_000;
    private const int _channelCount = 4;
    private const int _iterations = 3;
    private const int _primaryTargetSampleCount = 100_000;
    private const int _primaryTargetChannelCount = 20;
    private const double _primaryTargetMilliseconds = 4_000;
    private const int _primaryIterations = 5;
    private const long _intervalNanoseconds = 1_000_000_000;

    public static void Run()
    {
        RunPrimaryWorkloads();

        var channels = Enumerable.Range(1, _channelCount)
            .Select(index => new ChannelDefinition(
                Guid.Parse($"00000000-0000-0000-0000-{index:D12}"),
                $"Channel{index:D2}",
                "unit"))
            .ToArray();
        Console.WriteLine("Anomaly scanner benchmark (in-memory, no CSV)");
        Console.WriteLine($"Samples: {_sampleCount:N0}; numeric channels: {_channelCount}; warm-ups: 1; measured iterations: {_iterations}");
        Console.WriteLine("Input construction and validation are excluded. Detector measurements include evidence collection, but reuse cadence and channel profiles.");
        Console.WriteLine("Allocated bytes are process-wide; complete-scanner measurements include profiling and result construction.");
        foreach (var anomalyHeavy in new[] { false, true })
            RunScenario(anomalyHeavy ? "anomaly-heavy" : "clean", CreateReader(channels, anomalyHeavy), channels);
    }

    private static void RunPrimaryWorkloads()
    {
        Console.WriteLine("Phase 2.8 complete anomaly scan workloads (in-memory, no CSV)");
        Console.WriteLine($".NET: {System.Runtime.InteropServices.RuntimeInformation.FrameworkDescription}");
        Console.WriteLine($"OS: {System.Runtime.InteropServices.RuntimeInformation.OSDescription}");
        Console.WriteLine($"Processor count: {Environment.ProcessorCount}; warm-ups: 1; measured iterations: {_primaryIterations}");

        Console.WriteLine($"Primary target: {_primaryTargetSampleCount:N0} rows x {_primaryTargetChannelCount} channels ({_primaryTargetSampleCount * _primaryTargetChannelCount:N0} numeric values); median < {_primaryTargetMilliseconds:N0} ms; anomaly-scan limit={RecordingLimits.MaximumAnomalyScanSamples:N0} rows.");

        foreach (var (name, sampleCount, channelCount, missingFraction, anomalyMode) in new[]
                 {
                     ("clean-primary", _primaryTargetSampleCount, _primaryTargetChannelCount, 0.0, 0),
                     ("typical-primary", _primaryTargetSampleCount, _primaryTargetChannelCount, 0.01, 1),
                     ("anomaly-heavy-primary", _primaryTargetSampleCount, _primaryTargetChannelCount, 0.03, 2),
                     ("substantial-missing-primary", _primaryTargetSampleCount, _primaryTargetChannelCount, 0.30, 1),
                     ("quantized-primary", _primaryTargetSampleCount, _primaryTargetChannelCount, 0.0, 3),
                     ("constant-primary", _primaryTargetSampleCount, _primaryTargetChannelCount, 0.0, 4),
                     ("near-constant-primary", _primaryTargetSampleCount, _primaryTargetChannelCount, 0.0, 5),
                     ("scalability-larger-supported", RecordingLimits.MaximumAnomalyScanSamples, RecordingLimits.MaximumChannels, 0.02, 1),
                 })
        {
            var workloadChannels = Enumerable.Range(1, channelCount)
                .Select(index => new ChannelDefinition(
                    Guid.Parse($"50000000-0000-0000-0000-{index:D12}"),
                    $"Channel{index:D3}",
                    "unit"))
                .ToArray();
            var reader = CreatePrimaryReader(workloadChannels, sampleCount, missingFraction, anomalyMode);
            var scanner = new AnomalyScanner();
            var options = new AnomalyScanOptions();

            _ = scanner.Scan(reader, workloadChannels, options);
            var elapsed = new List<double>(_primaryIterations);
            var allocated = new List<long>(_primaryIterations);
            var peakHeap = new List<long>(_primaryIterations);
            AnomalyScanResult? last = null;

            for (var iteration = 0; iteration < _primaryIterations; iteration++)
            {
                GC.Collect();
                GC.WaitForPendingFinalizers();
                GC.Collect();

                using var peak = MemoryPeakSampler.Start();
                var allocatedBefore = GC.GetTotalAllocatedBytes(precise: true);
                var started = Stopwatch.GetTimestamp();
                last = scanner.Scan(reader, workloadChannels, options);
                elapsed.Add(Stopwatch.GetElapsedTime(started).TotalMilliseconds);
                allocated.Add(GC.GetTotalAllocatedBytes(precise: true) - allocatedBefore);
                peakHeap.Add(peak.Stop().HeapBytes);
            }

            var elapsedOrdered = elapsed.OrderBy(static value => value).ToArray();
            var allocatedOrdered = allocated.OrderBy(static value => value).ToArray();
            var medianElapsed = elapsedOrdered[elapsedOrdered.Length / 2];
            var p95Elapsed = Percentile(elapsedOrdered, 0.95);
            var medianAllocated = allocatedOrdered[allocatedOrdered.Length / 2];

            Console.WriteLine($"\n{name} workload: samples={reader.SampleCount:N0}; channels={workloadChannels.Length}; values={reader.SampleCount * workloadChannels.Length:N0}");
            Console.WriteLine($"  Median={medianElapsed:N2} ms; p95={p95Elapsed:N2} ms; median allocations={medianAllocated:N0} bytes; max sampled heap={peakHeap.Max():N0} bytes");
            Console.WriteLine($"  Candidate/total suggestions={last?.TotalSuggestionCount:N0}; returned suggestions={last?.Suggestions.Count:N0}; median target < {_primaryTargetMilliseconds:N0} ms: {(channelCount == _primaryTargetChannelCount && sampleCount == _primaryTargetSampleCount ? (medianElapsed < _primaryTargetMilliseconds ? "MET" : "NOT MET") : "not applicable")}");

            if (name == "clean-primary")
                RunPrimaryStageMeasurements(reader, workloadChannels);
        }

        Console.WriteLine();
    }

    private static InMemoryTelemetryReader CreatePrimaryReader(
        ChannelDefinition[] channels,
        int sampleCount,
        double missingFraction,
        int anomalyMode)
    {
        var random = new Random(1729);
        var index = new ChannelIndex(channels.Select(static channel => channel.Id));
        var samples = new TelemetrySample[sampleCount];

        for (var sequence = 0; sequence < sampleCount; sequence++)
        {
            var values = new double?[channels.Length];
            for (var channel = 0; channel < channels.Length; channel++)
            {
                double? value;
                if (anomalyMode == 3)
                {
                    value = 100 + channel * 3 + (sequence % 31 == 0 ? 0.01 : 0);
                    if (channel == 0 && sequence == 50_000)
                        value += 0.03;
                }
                else if (anomalyMode is 4 or 5)
                {
                    var baseline = 100d + channel * 3;
                    value = anomalyMode == 4 || sequence % 31 != 0
                        ? baseline
                        : Math.BitIncrement(baseline);
                }
                else
                {
                    value = 100 + channel * 3 + Math.Sin(sequence * 0.013 + channel) * 2;
                    if (anomalyMode >= 1 && channel == 0 && sequence is >= 20_000 and < 20_030)
                        value = 500;
                    if (anomalyMode >= 1 && channel == 1 && sequence >= 55_000)
                        value += 40;
                    if (anomalyMode >= 2 && channel == 2 && sequence is >= 70_000 and < 70_060)
                        value = 250;
                    if (anomalyMode >= 2 && channel == 3 && sequence is 10_000 or 40_000 or 80_000)
                        value += 300;
                }
                if (random.NextDouble() < missingFraction)
                    value = null;
                values[channel] = value;
            }

            samples[sequence] = new TelemetrySample(sequence,
                new TelemetryTimestamp(sequence * 1_000_000_000L), index, values);
        }

        return new InMemoryTelemetryReader(Guid.Parse("40000000-0000-0000-0000-000000000001"), samples);
    }

    private static void RunPrimaryStageMeasurements(ITelemetryReader reader, ChannelDefinition[] channels)
    {
        var options = new AnomalyScanOptions();
        var cadence = RecordingCadenceProfiler.Profile(reader);
        var statistics = channels.ToDictionary(channel => channel.Id,
            channel => ChannelStatisticsProfiler.Profile(reader, channel));

        Console.WriteLine("  Primary clean stage measurements (3 iterations):");
        PrintPrimaryStage("ChannelStatisticsProfiler", () => channels.Sum(channel =>
            ChannelStatisticsProfiler.Profile(reader, channel).ValidSampleCount));
        PrintPrimaryStage("SpikeDetector", () => CountSpikes(reader, channels, options, cadence, statistics));
        PrintPrimaryStage("FlatlineDetector", () => CountFlatlines(reader, channels, options, cadence, statistics));
        PrintPrimaryStage("StepChangeDetector", () => CountStepChanges(reader, channels, options, cadence));
        PrintPrimaryStage("ChannelDropoutDetector", () => CountChannelDropouts(reader, channels));
        PrintPrimaryStage("RecordingGapDetector", () => CountRecordingGaps(reader, cadence, options));
    }

    private static void PrintPrimaryStage(string name, Func<long> operation)
    {
        var elapsed = new double[3];
        var allocated = new long[3];
        var findings = 0L;
        _ = operation();
        for (var iteration = 0; iteration < elapsed.Length; iteration++)
        {
            GC.Collect();
            GC.WaitForPendingFinalizers();
            GC.Collect();
            var before = GC.GetTotalAllocatedBytes(precise: true);
            var started = Stopwatch.GetTimestamp();
            findings = operation();
            elapsed[iteration] = Stopwatch.GetElapsedTime(started).TotalMilliseconds;
            allocated[iteration] = GC.GetTotalAllocatedBytes(precise: true) - before;
        }
        var elapsedOrdered = elapsed.OrderBy(static value => value).ToArray();
        var allocatedOrdered = allocated.OrderBy(static value => value).ToArray();
        Console.WriteLine($"    {name,-23} median={elapsedOrdered[1]:N2} ms; p95={Percentile(elapsedOrdered, 0.95):N2} ms; median allocations={allocatedOrdered[1]:N0} bytes; findings={findings:N0}");
    }

    private static double Percentile(IReadOnlyList<double> ordered, double percentile)
    {
        if (ordered.Count == 0)
            return 0;
        var position = percentile * (ordered.Count - 1);
        var lower = (int)Math.Floor(position);
        var upper = (int)Math.Ceiling(position);
        return lower == upper
            ? ordered[lower]
            : ordered[lower] + (ordered[upper] - ordered[lower]) * (position - lower);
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

        for (var iteration = 1; iteration <= _iterations; iteration++)
        {
            Print(Measure("SpikeDetector", () => CountSpikes(reader, channels, options, cadence, statistics)), iteration);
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
        AnomalyScanOptions options, RecordingCadenceStatistics cadence,
        IReadOnlyDictionary<Guid, ChannelStatistics> statistics)
    {
        var evidence = new List<SpikeEvidence>();
        foreach (var channel in channels)
            SpikeDetector.DetectChannel(reader, channel, options, evidence.Add, cadence,
                statistics: statistics[channel.Id]);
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
        var samples = new TelemetrySample[_sampleCount];
        for (var sequence = 0; sequence < _sampleCount; sequence++)
        {
            var values = new double?[_channelCount];
            for (var channel = 0; channel < _channelCount; channel++)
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
                new TelemetryTimestamp(timestampSequence * _intervalNanoseconds), index, values);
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
