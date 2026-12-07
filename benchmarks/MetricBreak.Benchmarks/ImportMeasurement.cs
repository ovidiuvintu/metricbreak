using System.Diagnostics;
using MetricBreak.Domain.Breakpoints;
using MetricBreak.Domain.Replay;
using MetricBreak.Ingestion.Csv;
using MetricBreak.Ingestion.Diagnostics;

namespace MetricBreak.Benchmarks;

internal static class ImportMeasurement
{
    public static ImportResult Run(
        string filePath,
        int sampleCount,
        MemorySnapshot beforeImport)
    {
        var importer = new CsvRecordingImporter();
        var importWatch = Stopwatch.StartNew();

        using var importPeakSampler = MemoryPeakSampler.Start();
        var imported = importer.Import(filePath);
        importWatch.Stop();
        var importPeak = importPeakSampler.Stop();

        var afterImport = MemorySnapshot.Capture();

        Console.WriteLine();
        Console.WriteLine("Import Performance");
        Console.WriteLine("------------------");
        Console.WriteLine(
            $"Elapsed: {importWatch.Elapsed.TotalMilliseconds:N2} ms");

        afterImport.PrintDifference(
            beforeImport,
            "Memory during import");

        Console.WriteLine(
            $"Peak heap growth: {ToMb(importPeak.HeapBytes - beforeImport.HeapBytes):N2} MB");
        Console.WriteLine(
            $"Peak working set: {ToMb(importPeak.WorkingSetBytes):N2} MB");

        ForceFullCollection();
        var afterCollection = MemorySnapshot.Capture();

        Console.WriteLine();
        Console.WriteLine("After Full Garbage Collection");
        Console.WriteLine("-----------------------------");
        afterCollection.PrintDifference(
            beforeImport,
            "Retained memory estimate");

        var reader = new InstrumentedTelemetryReader(imported.Reader);
        var session = new ReplaySession(imported.Recording, reader);
        var pressureChannel = imported.Channels[0];
        var breakpoint = new ConditionalBreakpoint(
            Guid.NewGuid(),
            pressureChannel.Id,
            ComparisonOperator.GreaterThan,
            9000);
        var breakpoints = new BreakpointCollection();
        breakpoints.Add(breakpoint);

        BreakpointStop? stop = null;
        var diagnostics = new ReplayDiagnosticsRunner().Measure(reader, () =>
        {
            stop = session.RunToBreakpoints(breakpoints);
        });

        Console.WriteLine();
        Console.WriteLine("Breakpoint Scan");
        Console.WriteLine("---------------");
        Console.WriteLine(
            $"Elapsed: {diagnostics.Elapsed.TotalMilliseconds:N2} ms");
        Console.WriteLine(
            $"Samples read: {diagnostics.SamplesRead:N0}");
        Console.WriteLine(
            $"Throughput: {diagnostics.SamplesPerSecond:N0} reads/sec");

        if (stop is null)
        {
            throw new InvalidOperationException(
                "Expected breakpoint was not reached.");
        }

        if (stop.Position.SequenceNumber != sampleCount - 1)
        {
            throw new InvalidOperationException(
                "Breakpoint stopped at the wrong sequence.");
        }

        var hit = stop.Hits.Single();

        Console.WriteLine();
        Console.WriteLine("Breakpoint Hit");
        Console.WriteLine("--------------");
        Console.WriteLine(
            $"Sequence: {stop.Position.SequenceNumber:N0}");
        Console.WriteLine(
            $"Observed value: {hit.ObservedValue:N0}");
        Console.WriteLine(
            $"Threshold: {hit.Threshold:N0}");

        var chart = SessionWorkloadBenchmark.MeasureChart(imported);
        GC.KeepAlive(imported);
        GC.KeepAlive(session);
        GC.KeepAlive(hit);
        return new ImportResult(
            importWatch.Elapsed.TotalMilliseconds,
            importPeak.HeapBytes - beforeImport.HeapBytes,
            chart.PagesMilliseconds,
            chart.FirstPageJsonBytes,
            chart.FirstPageJsonMilliseconds);
    }

    private static void ForceFullCollection()
    {
        GC.Collect();
        GC.WaitForPendingFinalizers();
        GC.Collect();
    }

    private static double ToMb(long bytes) =>
        bytes / 1024d / 1024d;
}
