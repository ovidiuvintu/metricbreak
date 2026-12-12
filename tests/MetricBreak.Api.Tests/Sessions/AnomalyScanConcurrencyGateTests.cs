using MetricBreak.Api.Sessions;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class AnomalyScanConcurrencyGateTests
{
    [Fact]
    public void TryEnter_AllowsOnlyOneActiveScanAndReleasesOnDispose()
    {
        using var gate = new AnomalyScanConcurrencyGate();
        var first = gate.TryEnter();

        Assert.NotNull(first);
        Assert.Null(gate.TryEnter());

        first.Dispose();

        using var next = gate.TryEnter();
        Assert.NotNull(next);
    }
}
