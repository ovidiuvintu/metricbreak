using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Replay;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class SpikeRecordingTests
{
    [Fact]
    public void BundledRecordingFindsInjectedNegativePressureGlitchWithoutMovingReplay()
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (root is not null && !File.Exists(Path.Combine(root.FullName, "MetricBreak.slnx")))
            root = root.Parent;
        Assert.NotNull(root);
        var path = Path.Combine(root.FullName, "samples", "synthetic_frac_job_log_multi_faults_8hr.csv");
        var imported = new CsvRecordingImporter().Import(path, null,
            Guid.Parse("d60a1a64-de8d-4c8f-b9f2-4ed18b688f99"));
        var channel = Assert.Single(imported.Channels, item => item.Name == "Treating_Pressure_psi");
        var replay = new ReplaySession(imported.Recording, imported.Reader);
        replay.StepForward();
        var position = replay.Position;
        var original = imported.Reader.Read(11400);
        var candidates = new List<SpikeEvidence>();
        SpikeDetector.DetectChannel(imported.Reader, channel, new AnomalyScanOptions(), candidates.Add);
        var glitch = Assert.Single(candidates, item => item.StartSequence <= 11400 && item.EndSequence >= 11404);
        Assert.Equal(SpikeDirection.BelowBaseline, glitch.Direction);
        Assert.True(glitch.PeakValue < 0);
        Assert.Equal(position, replay.Position);
        Assert.Same(original, imported.Reader.Read(11400));
    }
}
