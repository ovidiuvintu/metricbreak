using System.Diagnostics;
using System.Text.Json;
using MetricBreak.Api.Sessions;
using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Breakpoints;
using MetricBreak.Domain.Calculations;
using System.Runtime.CompilerServices;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Benchmarks;

internal static class SessionWorkloadBenchmark
{
    private const int PageSize = 5000;
    private const int OpenCloseCycles = 5;

    public static ChartPagesResult MeasureChart(ImportedCsvRecording imported)
    {
        var manager = new ReplaySessionManager();
        var sessionId = manager.Create(imported);
        var total = imported.Reader.SampleCount;

        Console.WriteLine();
        Console.WriteLine("Chart sample pages");
        Console.WriteLine("------------------");
        Console.WriteLine($"Page size: {PageSize:N0}");
        Console.WriteLine(
            "Times the server sample-page path. Browser drawing is not included.");

        SampleRangeResponse? first = null;
        var pageCount = 0;
        double totalMilliseconds = 0;
        long totalAllocated = 0;

        for (long start = 0; start < total; start += PageSize)
        {
            var beforeAllocated = GC.GetTotalAllocatedBytes(precise: true);
            var pageWatch = Stopwatch.StartNew();
            if (!manager.TryGetSampleRange(sessionId, start, PageSize, out var page) ||
                page is null)
            {
                throw new InvalidOperationException(
                    "Chart page was not returned.");
            }

            pageWatch.Stop();
            var allocated = GC.GetTotalAllocatedBytes(precise: true) - beforeAllocated;
            totalMilliseconds += pageWatch.Elapsed.TotalMilliseconds;
            totalAllocated += allocated;
            pageCount++;

            Console.WriteLine(
                $"Page {start:N0}: {pageWatch.Elapsed.TotalMilliseconds:N2} ms, {page.Count:N0} samples, allocated {ToMb(allocated):N2} MB");

            first ??= page;
        }

        Console.WriteLine(
            $"All {pageCount} pages: {totalMilliseconds:N2} ms, allocated {ToMb(totalAllocated):N2} MB");

        if (first is null)
        {
            throw new InvalidOperationException(
                "Chart page was not returned.");
        }

        var jsonWatch = Stopwatch.StartNew();
        var json = JsonSerializer.SerializeToUtf8Bytes(first);
        jsonWatch.Stop();

        Console.WriteLine(
            $"First page JSON: {ToMb(json.LongLength):N2} MB in {jsonWatch.Elapsed.TotalMilliseconds:N2} ms");

        if (!manager.Remove(sessionId))
        {
            throw new InvalidOperationException(
                "Session did not close.");
        }

        GC.KeepAlive(json);
        return new ChartPagesResult(
            totalMilliseconds,
            json.LongLength,
            jsonWatch.Elapsed.TotalMilliseconds);
    }

    public static long MeasureOpenCloseCycles(
        string filePath,
        MemorySnapshot baseline)
    {
        Console.WriteLine();
        Console.WriteLine("Open and close");
        Console.WriteLine("--------------");
        Console.WriteLine(
            $"{OpenCloseCycles} cycles. Each imports the CSV, opens a session, reads the first chart page, closes the session, then collects.");

        var importer = new CsvRecordingImporter();
        var manager = new ReplaySessionManager();
        long firstHeapDelta = 0;
        long lastHeapDelta = 0;

        for (var cycle = 1; cycle <= OpenCloseCycles; cycle++)
        {
            var watch = Stopwatch.StartNew();
            var imported = importer.Import(filePath);
            var sessionId = manager.Create(imported);
            if (!manager.TryGetSampleRange(sessionId, 0, PageSize, out var page) ||
                page is null)
            {
                throw new InvalidOperationException(
                    "Chart page was not returned.");
            }

            watch.Stop();
            var sampleCount = page.Count;
            page = null;

            if (!manager.Remove(sessionId))
            {
                throw new InvalidOperationException(
                    "Session did not close.");
            }

            imported = null;
            var heapBytes = GC.GetTotalMemory(forceFullCollection: true);
            var fragmentedBytes = GC.GetGCMemoryInfo().FragmentedBytes;
            var heapDelta = heapBytes - baseline.HeapBytes;
            if (cycle == 1)
            {
                firstHeapDelta = heapDelta;
            }

            lastHeapDelta = heapDelta;
            Console.WriteLine(
                $"Cycle {cycle}: {watch.Elapsed.TotalMilliseconds:N2} ms to import and read {sampleCount:N0} samples, heap after close {ToMb(heapDelta):N2} MB, fragmented {ToMb(fragmentedBytes):N2} MB");
        }

        return lastHeapDelta - firstHeapDelta;
    }

    public static void MeasureReplacementCycles(string path, int samples, int channels)
    {
        const int cycles = 50;
        var manager = new ReplaySessionManager();
        var importer = new CsvRecordingImporter();
        var scanner = new AnomalyScanner();
        Console.WriteLine($"Session lifecycle: {samples:N0} x {channels}, {cycles} replacements; one manager");
        // Warm up before measuring retained heap/allocations.
        var warmup = OpenReplacement(manager, importer, scanner, path, channels);
        manager.Remove(warmup);
        var baseline = CollectSnapshot();
        Guid? current = null;
        for (var cycle = 1; cycle <= cycles; cycle++)
        {
            var start = Stopwatch.StartNew();
            var replacement = OpenReplacement(manager, importer, scanner, path, channels);
            if (current is Guid prior && !manager.Remove(prior))
                throw new InvalidOperationException("Previous session was not released.");
            current = replacement;
            if (manager.ActiveSessionCount != 1)
                throw new InvalidOperationException("Obsolete replay sessions retained.");
            start.Stop();
            if (cycle % 5 == 0 || cycle == 1)
            {
                var snapshot = CollectSnapshot();
                Console.WriteLine($"Cycle {cycle}: {start.ElapsedMilliseconds:N0} ms, active={manager.ActiveSessionCount}, " +
                    $"heap delta={ToMb(snapshot.HeapBytes - baseline.HeapBytes):N2} MB, " +
                    $"allocated={ToMb(snapshot.TotalAllocatedBytes - baseline.TotalAllocatedBytes):N2} MB, " +
                    $"working-set delta={ToMb(snapshot.WorkingSetBytes - baseline.WorkingSetBytes):N2} MB");
            }
        }
        if (current is not Guid last || !manager.Remove(last) || manager.ActiveSessionCount != 0)
            throw new InvalidOperationException("Final session was not released.");
        var final = CollectSnapshot();
        final.PrintDifference(baseline, "After all sessions close");
        Console.WriteLine($"Created={manager.CreatedSessionCount}; removed={manager.RemovedSessionCount}");
        GC.KeepAlive(manager);
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static Guid OpenReplacement(ReplaySessionManager manager, CsvRecordingImporter importer,
        AnomalyScanner scanner, string path, int channels)
    {
        var imported = importer.Import(path);
        if (channels < 100)
            imported = imported.WithCalculatedChannels([new CalculatedChannel("Derived", null, "Multiply", "Channel00", "Channel01")]);
        var id = manager.Create(imported);
        try
        {
            if (!manager.TryGetSampleRange(id, 0, PageSize, out var page) || page is null)
                throw new InvalidOperationException("Replacement chart could not load.");
            if (!manager.TryAddTypedBreakpoint(id, imported.Channels[0].Id, ComparisonOperator.GreaterThan,
                1020, null, out _, out _, new StatefulBreakpointOptions(MinHoldSamples: 3)))
                throw new InvalidOperationException("Breakpoint could not be configured.");
            if (!manager.TryContinueWithSnapshot(id, out _, out _, out _))
                throw new InvalidOperationException("Breakpoint compilation failed.");
            _ = scanner.Scan(imported.Reader, imported.Channels, new AnomalyScanOptions());
            return id;
        }
        catch
        {
            manager.Remove(id);
            throw;
        }
    }

    private static MemorySnapshot CollectSnapshot()
    {
        GC.Collect();
        GC.WaitForPendingFinalizers();
        GC.Collect();
        return MemorySnapshot.Capture();
    }

    private static double ToMb(long bytes) =>
        bytes / 1024d / 1024d;
}
