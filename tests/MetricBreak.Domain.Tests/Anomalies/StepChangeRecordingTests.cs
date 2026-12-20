using MetricBreak.Domain.Anomalies;
using MetricBreak.Ingestion;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Anomalies;

public sealed class StepChangeRecordingTests
{
    [Fact]
    public void BundledFracRecordingFindsDocumentedPumpCountReduction()
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (root is not null && !File.Exists(Path.Combine(root.FullName, "MetricBreak.slnx")))
            root = root.Parent;
        Assert.NotNull(root);
        var path = Path.Combine(root.FullName, "tests", "fixtures", "recordings", "fracturing", "extended", "synthetic_frac_job_log_multi_faults_8hr.csv");
        using var source = File.OpenText(path);
        var parsed = new IndexedCsvTelemetryParser().Parse(source);
        var recordingId = Guid.Parse("d60a1a64-de8d-4c8f-b9f2-4ed18b688f99");
        var reader = new IndexedTelemetryReader(recordingId, parsed.Samples);
        var channel = Assert.Single(parsed.Channels, item => item.Name == "Active_Pump_Count");
        var findings = new List<StepChangeEvidence>();
        StepChangeDetector.DetectChannel(reader, channel, new AnomalyScanOptions(), findings.Add);
        var trip = Assert.Single(findings, item => item.TransitionSequence is >= 9700 and <= 9720);
        Assert.Equal(StepChangeDirection.Downward, trip.Direction);
        Assert.InRange(trip.PreviousBaseline, 15.9, 16.1);
        Assert.InRange(trip.NewBaseline, 12.9, 13.1);
    }
}
