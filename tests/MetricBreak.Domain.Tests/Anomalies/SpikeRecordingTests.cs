using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Replay;
using MetricBreak.Ingestion;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class SpikeRecordingTests
{
    [Fact]
    public void GeneratedRegressionRecordingFindsNegativePressureGlitchWithoutMovingReplay()
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (root is not null && !File.Exists(Path.Combine(root.FullName, "MetricBreak.slnx")))
            root = root.Parent;
        Assert.NotNull(root);
        var path = Path.Combine(root.FullName, "tests", "fixtures", "recordings", "anomaly-regression.csv");
        using var source = File.OpenText(path);
        var parsed = new IndexedCsvTelemetryParser().Parse(source);
        var recordingId = Guid.Parse("d60a1a64-de8d-4c8f-b9f2-4ed18b688f99");
        var reader = new IndexedTelemetryReader(recordingId, parsed.Samples);
        var recording = new Recording(recordingId, "anomaly-regression", new RecordingSource(Path.GetFileName(path), "test-hash", new FileInfo(path).Length), DateTimeOffset.UtcNow);
        var channel = Assert.Single(parsed.Channels, item => item.Name == "Treating_Pressure_psi");
        var replay = new ReplaySession(recording, reader);
        replay.StepForward();
        var position = replay.Position;
        var original = reader.Read(600);
        var candidates = new List<SpikeEvidence>();
        SpikeDetector.DetectChannel(reader, channel, new AnomalyScanOptions(), candidates.Add);
        var glitch = Assert.Single(candidates, item => item.StartSequence <= 600 && item.EndSequence >= 604);
        Assert.Equal((600L, 604L, 604L), (glitch.StartSequence, glitch.EndSequence, glitch.PeakSequence));
        Assert.Equal(SpikeDirection.BelowBaseline, glitch.Direction);
        Assert.True(glitch.PeakValue < 0);
        Assert.Equal(position, replay.Position);
        Assert.Same(original, reader.Read(600));
    }
}
