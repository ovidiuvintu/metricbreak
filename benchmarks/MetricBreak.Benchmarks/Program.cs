
using System.Globalization;
using System.Text;
using MetricBreak.Benchmarks;

if (args.Length == 1 && args[0] == "--anomaly-profiling")
{
    AnomalyProfilingBenchmark.Run();
    return 0;
}

if (args.Length == 1 && args[0] == "--anomaly-scan")
{
    AnomalyScannerBenchmark.Run();
    return 0;
}

if (args.Length == 1 && args[0] == "--anomaly-filter")
{
    AnomalyFilterBenchmark.Run();
    return 0;
}

if (args.Length == 1 && args[0] == "--anomaly-episodes")
{
    AnomalyEpisodeBenchmark.Run();
    return 0;
}

if (args.Length == 1 && args[0] == "--session-lifecycle")
{
    foreach (var workload in new[] { (Samples: 120, Channels: 4), (Samples: 10_800, Channels: 20),
        (Samples: RecordingTargets.Samples, Channels: RecordingTargets.Channels) })
    {
        var recordingPath = Path.Combine(Path.GetTempPath(), $"metricbreak-lifecycle-{Guid.NewGuid():N}.csv");
        try
        {
            GenerateCsv(recordingPath, workload.Samples, workload.Channels);
            SessionWorkloadBenchmark.MeasureReplacementCycles(recordingPath, workload.Samples, workload.Channels);
        }
        finally { File.Delete(recordingPath); }
    }
    return 0;
}

const int sampleCount = RecordingTargets.Samples;
const int channelCount = RecordingTargets.Channels;

var filePath = Path.Combine(
    Path.GetTempPath(),
    $"metricbreak-benchmark-{Guid.NewGuid():N}.csv");

try
{
    Console.WriteLine("MetricBreak Replay Benchmark");
    Console.WriteLine("----------------------------");
    Console.WriteLine($"Samples: {sampleCount:N0}");
    Console.WriteLine($"Channels: {channelCount}");
    Console.WriteLine();

    // --------------------------------------------------
    // 1. Generate synthetic telemetry
    // --------------------------------------------------

    GenerateCsv(filePath, sampleCount, channelCount);

    var fileSize = new FileInfo(filePath).Length;

    Console.WriteLine(
        $"CSV size: {ToMb(fileSize):N2} MB");

    // Establish a cleaner baseline before importing.
    // This collection is outside the measured duration.
    ForceFullCollection();

    var beforeImport = MemorySnapshot.Capture();

    // The recording stays inside this call. After it returns, a
    // collection shows whether close actually released the import.
    var import = ImportMeasurement.Run(filePath, sampleCount, beforeImport);

    ForceFullCollection();
    var afterRelease = MemorySnapshot.Capture();
    var memoryInfo = GC.GetGCMemoryInfo();

    Console.WriteLine();
    Console.WriteLine("After the recording left scope");
    Console.WriteLine("------------------------------");

    afterRelease.PrintDifference(
        beforeImport,
        "Heap after import, chart pages, and session close");

    Console.WriteLine(
        $"Fragmented: {ToMb(memoryInfo.FragmentedBytes):N2} MB");

    var openCloseHeapGrowth = SessionWorkloadBenchmark.MeasureOpenCloseCycles(
        filePath,
        beforeImport);

    var run = new RecordingRun(
        import.ImportMilliseconds,
        import.ImportPeakHeapGrowthBytes,
        import.ChartPagesMilliseconds,
        import.FirstPageJsonBytes,
        import.FirstPageJsonMilliseconds,
        afterRelease.HeapBytes - beforeImport.HeapBytes,
        openCloseHeapGrowth);

    RecordingTargets.Print(run);
    var missed = RecordingTargets.Check(run);
    if (missed.Count > 0)
    {
        Console.WriteLine();
        Console.WriteLine("Recording targets were missed.");
        foreach (var failure in missed)
        {
            Console.WriteLine(failure);
        }

        return 1;
    }

    Console.WriteLine();
    Console.WriteLine("Recording targets met.");

    RepresentationBenchmark.Run();
    return 0;
}
finally
{
    if (File.Exists(filePath))
    {
        File.Delete(filePath);
    }
}

// ======================================================
// Helper methods
// ======================================================

static void ForceFullCollection()
{
    GC.Collect();
    GC.WaitForPendingFinalizers();
    GC.Collect();
}

static double ToMb(long bytes)
{
    return bytes / 1024d / 1024d;
}

static void GenerateCsv(
    string path,
    int samples,
    int channels)
{
    using var writer = new StreamWriter(
        path,
        false,
        new UTF8Encoding(false));

    // CSV header
    writer.Write("Timestamp");

    for (var channel = 0; channel < channels; channel++)
    {
        writer.Write($",Channel{channel:D2}");
    }

    writer.WriteLine();

    var start = new DateTimeOffset(
        2026, 11, 8, 0, 0, 0, TimeSpan.Zero);

    // Generate one row per second.
    for (var sequence = 0; sequence < samples; sequence++)
    {
        var timestamp = start.AddSeconds(sequence);

        writer.Write(timestamp.ToString(
            "yyyy-MM-dd'T'HH:mm:ss'Z'",
            CultureInfo.InvariantCulture));

        for (var channel = 0; channel < channels; channel++)
        {
            // Normal values remain below the breakpoint.
            // Only the final sample exceeds the threshold.
            double value =
                channel == 0 && sequence == samples - 1
                    ? 9500
                    : 1000 + channel * 10 + sequence % 100;

            writer.Write(',');

            writer.Write(value.ToString(
                CultureInfo.InvariantCulture));
        }

        writer.WriteLine();
    }
}

