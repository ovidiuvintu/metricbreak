using System.Diagnostics;
using System.Text.Json;
using MetricBreak.Api.Sessions;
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
        long firstHeapDelta = 0;
        long lastHeapDelta = 0;

        for (var cycle = 1; cycle <= OpenCloseCycles; cycle++)
        {
            var manager = new ReplaySessionManager();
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

    private static double ToMb(long bytes) =>
        bytes / 1024d / 1024d;
}
