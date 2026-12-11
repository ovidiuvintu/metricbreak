namespace MetricBreak.Domain.Anomalies;

// A fixed-size reservoir bounds quantile memory independently of recording length.
internal sealed class DeterministicSample<T> where T : IComparable<T>
{
    public const int Capacity = 8192;
    private readonly T[] _values = new T[Capacity];
    private long _count;

    public int Length => (int)Math.Min(_count, Capacity);
    public T[] Values => _values;

    public void Add(T value)
    {
        _count++;
        if (_count <= Capacity)
        {
            _values[(int)_count - 1] = value;
            return;
        }

        // SplitMix64 is a fixed, stateless mixing function, not a runtime hash.
        var hash = unchecked((ulong)_count + 0x9E3779B97F4A7C15UL);
        hash = unchecked((hash ^ (hash >> 30)) * 0xBF58476D1CE4E5B9UL);
        hash = unchecked((hash ^ (hash >> 27)) * 0x94D049BB133111EBUL);
        hash ^= hash >> 31;
        var index = hash % (ulong)_count;
        if (index < Capacity)
            _values[(int)index] = value;
    }

    public void Sort() => Array.Sort(_values, 0, Length);
}
