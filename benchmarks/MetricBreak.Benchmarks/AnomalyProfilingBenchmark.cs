using System.Diagnostics;
using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

namespace MetricBreak.Benchmarks;

internal static class AnomalyProfilingBenchmark
{
    private const int SampleCount = 100_000;
    private const int ChannelCount = 20;
    private const int Iterations = 3;
    private const long IntervalNanoseconds = 1_000_000_000;

    public static void Run()
    {
        var channels = Enumerable.Range(1, ChannelCount)
            .Select(index => new ChannelDefinition(
                Guid.Parse($"00000000-0000-0000-0000-{index:D12}"),
                $"Channel{index:D2}",
                null))
            .ToArray();
        var channelIndex = new ChannelIndex(channels.Select(channel => channel.Id));
        var samples = new TelemetrySample[SampleCount];
        for (var sequence = 0; sequence < SampleCount; sequence++)
        {
            var values = new double?[ChannelCount];
            for (var channel = 0; channel < ChannelCount; channel++)
                values[channel] = 1000 + channel * 10 + sequence % 100;

            samples[sequence] = new TelemetrySample(
                sequence,
                new TelemetryTimestamp(sequence * IntervalNanoseconds),
                channelIndex,
                values);
        }

        var reader = new InMemoryTelemetryReader(
            Guid.Parse("10000000-0000-0000-0000-000000000001"), samples);
        var statistics = new ChannelStatistics[ChannelCount];

        Console.WriteLine("Anomaly profiling benchmark (in-memory, no CSV)");
        Console.WriteLine($"Samples: {SampleCount:N0}; numeric channels: {ChannelCount}; warm-ups: 1; measured iterations: {Iterations}");
        Console.WriteLine("Allocated bytes are process-wide; input construction and validation are excluded.");

        RunIteration(reader, channels, statistics, false, 0);
        for (var iteration = 1; iteration <= Iterations; iteration++)
            RunIteration(reader, channels, statistics, true, iteration);
    }

    private static void RunIteration(
        ITelemetryReader reader,
        ChannelDefinition[] channels,
        ChannelStatistics[] statistics,
        bool report,
        int iteration)
    {
        GC.Collect();
        GC.WaitForPendingFinalizers();
        GC.Collect();

        var allocatedBefore = GC.GetTotalAllocatedBytes(precise: true);
        var start = Stopwatch.GetTimestamp();
        for (var channel = 0; channel < channels.Length; channel++)
            statistics[channel] = ChannelStatisticsProfiler.Profile(reader, channels[channel]);
        var channelsEnd = Stopwatch.GetTimestamp();
        var allocatedAfterChannels = GC.GetTotalAllocatedBytes(precise: true);

        var cadenceStart = Stopwatch.GetTimestamp();
        var cadence = RecordingCadenceProfiler.Profile(reader);
        var cadenceEnd = Stopwatch.GetTimestamp();
        var allocatedAfterCadence = GC.GetTotalAllocatedBytes(precise: true);

        for (var channel = 0; channel < channels.Length; channel++)
        {
            var result = statistics[channel];
            if (result.ChannelId != channels[channel].Id ||
                result.TotalSampleCount != SampleCount || result.ValidSampleCount != SampleCount ||
                result.MissingSampleCount != 0 || result.Minimum != 1000 + channel * 10 ||
                result.Maximum != 1099 + channel * 10)
                throw new InvalidOperationException("Unexpected channel profiling result.");
        }

        if (cadence.DurationNanoseconds != (SampleCount - 1) * (decimal)IntervalNanoseconds ||
            cadence.MedianPositiveIntervalNanoseconds != IntervalNanoseconds ||
            cadence.DuplicateTimestampCount != 0 || cadence.OutOfOrderTimestampCount != 0)
            throw new InvalidOperationException("Unexpected cadence profiling result.");

        if (report)
        {
            var channelMs = Stopwatch.GetElapsedTime(start, channelsEnd).TotalMilliseconds;
            var cadenceMs = Stopwatch.GetElapsedTime(cadenceStart, cadenceEnd).TotalMilliseconds;
            var channelBytes = allocatedAfterChannels - allocatedBefore;
            var cadenceBytes = allocatedAfterCadence - allocatedAfterChannels;
            Console.WriteLine($"Iteration {iteration}: channels {channelMs:N2} ms, {channelBytes:N0} bytes; cadence {cadenceMs:N2} ms, {cadenceBytes:N0} bytes; total {channelMs + cadenceMs:N2} ms, {channelBytes + cadenceBytes:N0} bytes");
        }
    }
}
