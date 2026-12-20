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
        var path = Path.Combine(root.FullName, "tests", "fixtures", "recordings", "fracturing", "synthetic_frac_job_log_3hr_anomalies.csv");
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

    [Fact]
    public void SynchronizedFreezeDemoContainsGroupedAndChannelSpecificEvents()
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (root is not null && !File.Exists(Path.Combine(root.FullName, "MetricBreak.slnx")))
            root = root.Parent;
        Assert.NotNull(root);
        var path = Path.Combine(root.FullName, "tests", "fixtures", "recordings", "diagnostics", "synchronized_freeze_demo.csv");
        var imported = new CsvRecordingImporter().Import(path, null,
            Guid.Parse("d60a1a64-de8d-4c8f-b9f2-4ed18b688f99"));

        var result = new AnomalyScanner().Scan(imported.Reader, imported.Channels);
        var synchronized = result.Suggestions
            .Where(item => item.AnomalyType == AnomalyType.Flatline &&
                item.StartSequence == 40 && item.EndSequence == 59)
            .ToArray();
        Assert.Equal(4, synchronized.Length);
        Assert.Equal(imported.Channels.Select(channel => channel.Id).Order(),
            synchronized.Select(item => item.ChannelId!.Value).Order());

        var pressure = Assert.Single(imported.Channels, channel => channel.Name == "Pressure_psi");
        var rate = Assert.Single(imported.Channels, channel => channel.Name == "Rate_bpm");
        Assert.Contains(result.Suggestions, item => item.AnomalyType == AnomalyType.Dropout &&
            item.ChannelId == pressure.Id && item.StartSequence == 70 && item.EndSequence == 74);
        Assert.Contains(result.Suggestions, item => item.AnomalyType == AnomalyType.Flatline &&
            item.ChannelId == rate.Id && item.StartSequence == 85 && item.EndSequence == 104);
    }
}
