
namespace MetricBreak.Benchmarks;

internal readonly record struct MemorySnapshot(
    long HeapBytes,
    long TotalAllocatedBytes,
    long WorkingSetBytes,
    int Gen0Collections,
    int Gen1Collections,
    int Gen2Collections)
{
    public static MemorySnapshot Capture()
    {
        return new MemorySnapshot(
            GC.GetTotalMemory(forceFullCollection: false),
            GC.GetTotalAllocatedBytes(precise: true),
            Environment.WorkingSet,
            GC.CollectionCount(0),
            GC.CollectionCount(1),
            GC.CollectionCount(2));
    }

    public void PrintDifference(
        MemorySnapshot before,
        string label)
    {
        Console.WriteLine(label);

        Console.WriteLine(
            $"Heap change: {ToMb(HeapBytes - before.HeapBytes):N2} MB");

        Console.WriteLine(
            $"Allocated: {ToMb(TotalAllocatedBytes - before.TotalAllocatedBytes):N2} MB");

        Console.WriteLine(
            $"Working set change: {ToMb(WorkingSetBytes - before.WorkingSetBytes):N2} MB");

        Console.WriteLine(
            $"GC Gen 0: {Gen0Collections - before.Gen0Collections}");

        Console.WriteLine(
            $"GC Gen 1: {Gen1Collections - before.Gen1Collections}");

        Console.WriteLine(
            $"GC Gen 2: {Gen2Collections - before.Gen2Collections}");
    }

    private static double ToMb(long bytes) =>
        bytes / 1024d / 1024d;
}

internal sealed class MemoryPeakSampler : IDisposable
{
    private long _peakHeapBytes;
    private long _peakWorkingSetBytes;
    private int _stop;
    private readonly Thread _thread;

    private MemoryPeakSampler()
    {
        _thread = new Thread(Sample)
        {
            IsBackground = true,
            Name = "metricbreak-memory-peak",
        };
    }

    public static MemoryPeakSampler Start()
    {
        var sampler = new MemoryPeakSampler();
        sampler._thread.Start();
        return sampler;
    }

    public (long HeapBytes, long WorkingSetBytes) Stop()
    {
        Volatile.Write(ref _stop, 1);
        _thread.Join();
        return (Volatile.Read(ref _peakHeapBytes), Volatile.Read(ref _peakWorkingSetBytes));
    }

    public void Dispose() => Stop();

    private void Sample()
    {
        while (Volatile.Read(ref _stop) == 0)
        {
            Observe();
            Thread.Sleep(5);
        }

        Observe();
    }

    private void Observe()
    {
        Raise(ref _peakHeapBytes, GC.GetTotalMemory(forceFullCollection: false));
        Raise(ref _peakWorkingSetBytes, Environment.WorkingSet);
    }

    private static void Raise(ref long target, long sample)
    {
        long current;
        do
        {
            current = Volatile.Read(ref target);
            if (sample <= current)
                return;
        }
        while (Interlocked.CompareExchange(ref target, sample, current) != current);
    }
}
