namespace MetricBreak.Benchmarks;

internal readonly record struct ChartPagesResult(
    double PagesMilliseconds,
    long FirstPageJsonBytes,
    double FirstPageJsonMilliseconds);

internal readonly record struct ImportResult(
    double ImportMilliseconds,
    long ImportPeakHeapGrowthBytes,
    double ChartPagesMilliseconds,
    long FirstPageJsonBytes,
    double FirstPageJsonMilliseconds);

internal readonly record struct RecordingRun(
    double ImportMilliseconds,
    long ImportPeakHeapGrowthBytes,
    double ChartPagesMilliseconds,
    long FirstPageJsonBytes,
    double FirstPageJsonMilliseconds,
    long HeapAfterCloseBytes,
    long OpenCloseHeapGrowthBytes);

/// <summary>
/// Supported CSV investigation size and the Release budgets for that recording.
/// A measured run of this shape was about 5.3 s to import, 630 MB of peak heap
/// growth, and 128 MB still on the heap after close. The budgets leave room for
/// a slower machine. They describe this recording, not a maximum file size.
/// </summary>
internal static class RecordingTargets
{
    public const int Samples = 32_400;
    public const int Channels = 100;

    public const int MaxImportMilliseconds = 20_000;
    public const long MaxImportPeakHeapGrowthBytes = 768L * 1024 * 1024;
    public const int MaxChartPagesMilliseconds = 8_000;
    public const long MaxFirstPageJsonBytes = 64L * 1024 * 1024;
    public const int MaxFirstPageJsonMilliseconds = 4_000;
    public const long MaxHeapAfterCloseBytes = 192L * 1024 * 1024;
    public const long MaxOpenCloseHeapGrowthBytes = 32L * 1024 * 1024;

    public static void Print(RecordingRun run)
    {
        Console.WriteLine();
        Console.WriteLine("Recording targets");
        Console.WriteLine("-----------------");
        Console.WriteLine(
            $"Supported recording: {Samples:N0} samples and {Channels} channels, 9 hours at one sample per second.");
        Console.WriteLine(
            "Budgets apply to that recording. The same length can be a different file size when the CSV is wider or narrower.");
        WriteRow("Import", $"{run.ImportMilliseconds:N0} ms", $"{MaxImportMilliseconds:N0} ms");
        WriteRow(
            "Import peak heap growth",
            Megabytes(run.ImportPeakHeapGrowthBytes),
            Megabytes(MaxImportPeakHeapGrowthBytes));
        WriteRow(
            "Chart pages",
            $"{run.ChartPagesMilliseconds:N0} ms",
            $"{MaxChartPagesMilliseconds:N0} ms");
        WriteRow(
            "First page JSON",
            $"{Megabytes(run.FirstPageJsonBytes)} in {run.FirstPageJsonMilliseconds:N0} ms",
            $"{Megabytes(MaxFirstPageJsonBytes)} in {MaxFirstPageJsonMilliseconds:N0} ms");
        WriteRow(
            "Heap after close",
            Megabytes(run.HeapAfterCloseBytes),
            Megabytes(MaxHeapAfterCloseBytes));
        WriteRow(
            "Open and close heap growth",
            Megabytes(run.OpenCloseHeapGrowthBytes),
            Megabytes(MaxOpenCloseHeapGrowthBytes));
    }

    public static IReadOnlyList<string> Check(RecordingRun run)
    {
        var failures = new List<string>();
        Require(
            failures,
            run.ImportMilliseconds <= MaxImportMilliseconds,
            $"Import took {run.ImportMilliseconds:N0} ms. Target is {MaxImportMilliseconds:N0} ms.");
        Require(
            failures,
            run.ImportPeakHeapGrowthBytes <= MaxImportPeakHeapGrowthBytes,
            $"Import peak heap growth was {Megabytes(run.ImportPeakHeapGrowthBytes)}. Target is {Megabytes(MaxImportPeakHeapGrowthBytes)}.");
        Require(
            failures,
            run.ChartPagesMilliseconds <= MaxChartPagesMilliseconds,
            $"Chart pages took {run.ChartPagesMilliseconds:N0} ms. Target is {MaxChartPagesMilliseconds:N0} ms.");
        Require(
            failures,
            run.FirstPageJsonBytes <= MaxFirstPageJsonBytes,
            $"First page JSON was {Megabytes(run.FirstPageJsonBytes)}. Target is {Megabytes(MaxFirstPageJsonBytes)}.");
        Require(
            failures,
            run.FirstPageJsonMilliseconds <= MaxFirstPageJsonMilliseconds,
            $"First page JSON took {run.FirstPageJsonMilliseconds:N0} ms. Target is {MaxFirstPageJsonMilliseconds:N0} ms.");
        Require(
            failures,
            run.HeapAfterCloseBytes <= MaxHeapAfterCloseBytes,
            $"Heap after close was {Megabytes(run.HeapAfterCloseBytes)}. Target is {Megabytes(MaxHeapAfterCloseBytes)}.");
        Require(
            failures,
            run.OpenCloseHeapGrowthBytes <= MaxOpenCloseHeapGrowthBytes,
            $"Open and close heap growth was {Megabytes(run.OpenCloseHeapGrowthBytes)}. Target is {Megabytes(MaxOpenCloseHeapGrowthBytes)}.");
        return failures;
    }

    private static void WriteRow(string name, string measured, string target)
    {
        Console.WriteLine($"{name}: {measured} (target {target})");
    }

    private static void Require(List<string> failures, bool met, string message)
    {
        if (!met)
        {
            failures.Add(message);
        }
    }

    private static string Megabytes(long bytes) =>
        $"{bytes / 1024d / 1024d:N2} MB";
}
