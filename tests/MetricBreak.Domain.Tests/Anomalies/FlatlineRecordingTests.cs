using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Replay;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class FlatlineRecordingTests
{
    [Fact]
    public void BundledRecordingFindsFrozenPressureWithoutMovingReplay()
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (root is not null && !File.Exists(Path.Combine(root.FullName, "MetricBreak.slnx")))
            root = root.Parent;
        Assert.NotNull(root);
        var path = Path.Combine(root.FullName, "samples", "synthetic_frac_job_log_3hr_anomalies.csv");
        var imported = new CsvRecordingImporter().Import(path, null,
            Guid.Parse("d60a1a64-de8d-4c8f-b9f2-4ed18b688f99"));
        var channel = Assert.Single(imported.Channels, item => item.Name == "Wellhead_Pressure_psi");
        var replay = new ReplaySession(imported.Recording, imported.Reader);
        replay.StepForward();
        var position = replay.Position;
        var original = imported.Reader.Read(2520);
        var findings = new List<FlatlineEvidence>();
        FlatlineDetector.DetectChannel(imported.Reader, channel, new AnomalyScanOptions(), findings.Add);
        var frozen = Assert.Single(findings, item => item.StartSequence <= 2520 && item.EndSequence >= 2669);
        Assert.InRange(frozen.StartSequence, 2519, 2520);
        Assert.InRange(frozen.EndSequence, 2669, 2670);
        Assert.Equal(150, frozen.SampleCount);
        Assert.Equal(position, replay.Position);
        Assert.Same(original, imported.Reader.Read(2520));
    }
}
