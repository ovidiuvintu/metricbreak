namespace MetricBreak.Api.Sessions;

internal sealed class AnomalyScanConcurrencyGate : IDisposable
{
    private readonly SemaphoreSlim _semaphore = new(1, 1);

    public IDisposable? TryEnter() =>
        _semaphore.Wait(0) ? new Lease(_semaphore) : null;

    public void Dispose() => _semaphore.Dispose();

    private sealed class Lease(SemaphoreSlim semaphore) : IDisposable
    {
        private SemaphoreSlim? _semaphore = semaphore;

        public void Dispose()
        {
            Interlocked.Exchange(ref _semaphore, null)?.Release();
        }
    }
}
