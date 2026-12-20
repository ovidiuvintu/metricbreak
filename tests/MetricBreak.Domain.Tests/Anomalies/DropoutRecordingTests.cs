using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Replay;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class DropoutRecordingTests
{
    [Fact]
    public void GeneratedRegressionRecordingFindsDropoutAndGapWithoutMovingReplay()
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (root is not null && !File.Exists(Path.Combine(root.FullName, "MetricBreak.slnx")))
            root = root.Parent;
        Assert.NotNull(root);
        var path = Path.Combine(root.FullName, "tests", "fixtures", "recordings", "anomaly-regression.csv");
        var imported = new CsvRecordingImporter().Import(path, null,
            Guid.Parse("d60a1a64-de8d-4c8f-b9f2-4ed18b688f99"));
        var channel = Assert.Single(imported.Channels, item => item.Name == "Treating_Pressure_psi");
        var replay = new ReplaySession(imported.Recording, imported.Reader);
        replay.StepForward();
        var position = replay.Position;
        var sampleBefore = imported.Reader.Read(760);
        var findings = new List<ChannelDropoutEvidence>();
        DropoutDetector.DetectChannel(imported.Reader, channel, findings.Add);
        var dropout = Assert.Single(findings, item => item.StartSequence == 760);
        Assert.Equal(789, dropout.EndSequence);
        Assert.Equal(30, dropout.InvalidSampleCount);
        Assert.Equal(790, dropout.RecoverySequence);
        var cadence = RecordingCadenceProfiler.Profile(imported.Reader);
        var gaps = new List<RecordingGapEvidence>();
        DropoutDetector.DetectRecordingGaps(imported.Reader, cadence, new AnomalyScanOptions(), gaps.Add);
        var gap = Assert.Single(gaps, item => item.PreviousSequence == 949);
        Assert.Equal(950, gap.NextSequence);
        Assert.Equal(12, gap.EstimatedMissingSampleCount);
        Assert.Equal(position, replay.Position);
        Assert.Same(sampleBefore, imported.Reader.Read(760));
    }
}
