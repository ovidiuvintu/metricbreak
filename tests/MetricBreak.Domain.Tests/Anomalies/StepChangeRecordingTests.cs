using MetricBreak.Domain.Anomalies;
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
        var path = Path.Combine(root.FullName, "samples", "synthetic_frac_job_log_multi_faults_8hr.csv");
        var imported = new CsvRecordingImporter().Import(path, null,
            Guid.Parse("d60a1a64-de8d-4c8f-b9f2-4ed18b688f99"));
        var channel = Assert.Single(imported.Channels, item => item.Name == "Active_Pump_Count");
        var findings = new List<StepChangeEvidence>();
        StepChangeDetector.DetectChannel(imported.Reader, channel, new AnomalyScanOptions(), findings.Add);
        var trip = Assert.Single(findings, item => item.TransitionSequence is >= 9700 and <= 9720);
        Assert.Equal(StepChangeDirection.Downward, trip.Direction);
        Assert.InRange(trip.PreviousBaseline, 15.9, 16.1);
        Assert.InRange(trip.NewBaseline, 12.9, 13.1);
    }
}
