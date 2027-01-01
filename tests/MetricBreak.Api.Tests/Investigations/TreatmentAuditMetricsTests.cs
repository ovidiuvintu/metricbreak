using MetricBreak.Api.Investigations;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Tests.Investigations;

public sealed class TreatmentAuditMetricsTests
{
    [Fact]
    public void UsesCompatibleRecordedUnitsAndDoesNotEstimateMissingOrResetCounters()
    {
        var csv = """
            Timestamp,Treating_Pressure_kPa,Slurry_Rate_bpm,Cumulative_Clean_Volume_bbl,Cumulative_Slurry_Volume_bbl,Cumulative_Proppant_lb
            ,[kPa],,[bbl],[bbl],[lb]
            2026-11-08T10:00:00Z,2000,40,100,200,1000
            2026-11-08T10:00:01Z,,45,102,,1100
            2026-11-08T10:00:02Z,3000,50,104,204,2
            """;
        var metrics = Measure(csv);
        Assert.Equal("3000 kPa", metrics["Peak treating pressure"].Value);
        Assert.Contains("2 / 3 valid samples", metrics["Peak treating pressure"].Detail);
        Assert.Equal("Not available", metrics["Peak slurry rate"].Value);
        Assert.Equal("4 bbl", metrics["Recorded clean fluid volume"].Value);
        Assert.Equal("Not available", metrics["Recorded slurry volume"].Value);
        Assert.Equal("Not available", metrics["Recorded proppant mass"].Value);
    }

    [Fact]
    public void AmbiguousChannelsAndWrongDimensionsAreNotSilentlySelected()
    {
        var csv = """
            Timestamp,Treating Pressure,Treating_Pressure_psi,Slurry Rate,Cumulative_Proppant_lb
            ,[psi],[psi],[psi],[bbl]
            2026-11-08T10:00:00Z,2000,4000,40,1
            2026-11-08T10:00:01Z,2100,4100,45,2
            """;
        var metrics = Measure(csv);
        Assert.Equal("Not available", metrics["Peak treating pressure"].Value);
        Assert.Equal("Not available", metrics["Peak slurry rate"].Value);
        Assert.Equal("Not available", metrics["Recorded proppant mass"].Value);
    }

    [Fact]
    public void DiscontinuityPreventsACompleteCounterTotal()
    {
        var epoch = DateTimeOffset.Parse("2026-11-08T10:00:00Z");
        var csv = "Timestamp,Cumulative_Proppant_lb\n,[lb]\n" +
            string.Join("\n", Enumerable.Range(0, 31).Select(i => $"{epoch.AddSeconds(i + (i >= 15 ? 100 : 0)):O},{i * 100}"));
        var metrics = Measure(csv);
        Assert.Equal("Not available", metrics["Recorded proppant mass"].Value);
    }

    [Fact]
    public void UsesConfirmedCanonicalMappingAndMappedUnit()
    {
        var csv = """
            Timestamp,TR_PRESS
            ,[kPa]
            2026-11-08T10:00:00Z,1000
            2026-11-08T10:00:01Z,2000
            """;
        var metrics = Measure(csv, [new CsvChannelMapping("TR_PRESS", "kPa", "Treating Pressure", "kPa")]);
        Assert.Equal("2000 kPa", metrics["Peak treating pressure"].Value);
        Assert.Contains("Treating Pressure (kPa)", metrics["Peak treating pressure"].Detail);
    }

    private static Dictionary<string, InvestigationAuditMetric> Measure(string csv, IReadOnlyList<CsvChannelMapping>? mappings = null)
    {
        var path = Path.Combine(Path.GetTempPath(), $"metricbreak-audit-{Guid.NewGuid():N}.csv");
        try
        {
            File.WriteAllText(path, csv);
            var recording = new CsvRecordingImporter().Import(path, mapping: null, channelMappings: mappings);
            return TreatmentAuditMetrics.Measure(recording).ToDictionary(metric => metric.Label);
        }
        finally
        {
            File.Delete(path);
        }
    }
}
