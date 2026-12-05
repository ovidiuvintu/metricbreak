using MetricBreak.Domain.Breakpoints;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Domain.Tests.Ingestion.Csv;

public sealed class CsvTriageRuleTests
{
    [Fact]
    public void Rules_CountBreakpointHitsAndFileChecks()
    {
        var folder = CreateFolder();
        try
        {
            File.WriteAllText(Path.Combine(folder, "steady.csv"), """
                Timestamp,Pressure,Valve
                2026-11-08T10:00:00Z,10,true
                2026-11-08T10:00:01Z,11,true
                2026-11-08T10:00:02Z,12,false
                """);
            File.WriteAllText(Path.Combine(folder, "gap.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,10
                2026-11-08T10:00:01Z,11
                2026-11-08T10:00:02Z,12
                2026-11-08T10:00:05Z,9
                """);

            var scan = new CsvCatalogScanner().ScanFolder(folder,
            [
                new CsvTriageRule.Condition("pressure", ComparisonOperator.GreaterThan, 11, null),
                new CsvTriageRule.Condition("Valve", ComparisonOperator.Equal, 0, "false"),
                new CsvTriageRule.Condition("Pressure", ComparisonOperator.RisingEdge, 11, null),
                new CsvTriageRule.MissingData(null, 2),
                new CsvTriageRule.ChannelPresence("Valve", Required: true),
                new CsvTriageRule.SampleCount(4, AtLeast: true),
                new CsvTriageRule.Duration(2, AtLeast: true),
            ]);

            var gap = scan.Files.Single(file => file.FileName == "gap.csv");
            Assert.Equal(5, gap.MatchedRuleCount);
            Assert.Equal(2, gap.FirstRuleSampleSequence);
            Assert.Equal("2026-11-08T10:00:02Z", gap.FirstRuleTimestamp);
            Assert.Equal(1, gap.RuleResults![0].MatchCount);
            Assert.Equal(CsvTriageRuleEvaluator.NotApplicableStatus, gap.RuleResults[1].Status);
            Assert.Contains("not found", gap.RuleResults[1].Detail, StringComparison.OrdinalIgnoreCase);
            Assert.Equal(1, gap.RuleResults[2].MatchCount);
            Assert.Equal(3, gap.RuleResults[3].FirstSampleSequence);
            Assert.Equal(CsvTriageRuleEvaluator.UnmatchedStatus, gap.RuleResults[4].Status);
            Assert.Equal(CsvTriageRuleEvaluator.MatchedStatus, gap.RuleResults[5].Status);
            Assert.Equal(CsvTriageRuleEvaluator.MatchedStatus, gap.RuleResults[6].Status);

            var steady = scan.Files.Single(file => file.FileName == "steady.csv");
            Assert.Equal(5, steady.MatchedRuleCount);
            Assert.Equal(2, steady.FirstRuleSampleSequence);
            Assert.Equal(1, steady.RuleResults![0].MatchCount);
            Assert.Equal(CsvTriageRuleEvaluator.MatchedStatus, steady.RuleResults[1].Status);
            Assert.Equal("Valve == false", steady.RuleResults[1].Summary);
            Assert.Equal(1, steady.RuleResults[1].MatchCount);
            Assert.Equal(2, steady.RuleResults[1].FirstSampleSequence);
            Assert.Equal(CsvTriageRuleEvaluator.UnmatchedStatus, steady.RuleResults[3].Status);
            Assert.Equal(CsvTriageRuleEvaluator.MatchedStatus, steady.RuleResults[4].Status);
            Assert.Equal(CsvTriageRuleEvaluator.UnmatchedStatus, steady.RuleResults[5].Status);
            Assert.Contains("3 samples", steady.RuleResults[5].Detail, StringComparison.Ordinal);
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public void AbsentChannelAndMaximumDuration_MatchTheShorterFile()
    {
        var folder = CreateFolder();
        try
        {
            File.WriteAllText(Path.Combine(folder, "short.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,1
                2026-11-08T10:00:01Z,2
                """);

            var scan = new CsvCatalogScanner().ScanFolder(folder,
            [
                new CsvTriageRule.ChannelPresence("Valve", Required: false),
                new CsvTriageRule.Duration(1, AtLeast: false),
            ]);

            var file = Assert.Single(scan.Files);
            Assert.Equal(2, file.MatchedRuleCount);
            Assert.Null(file.FirstRuleSampleSequence);
            Assert.Equal(CsvTriageRuleEvaluator.MatchedStatus, file.RuleResults![0].Status);
            Assert.Equal(CsvTriageRuleEvaluator.MatchedStatus, file.RuleResults[1].Status);
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public void MissingRows_MatchesWhenTheCadenceImpliesAtLeastThatMany()
    {
        var folder = CreateFolder();
        try
        {
            File.WriteAllText(Path.Combine(folder, "holes.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,1
                2026-11-08T10:00:01Z,1
                2026-11-08T10:00:02Z,1
                2026-11-08T10:00:03Z,1
                2026-11-08T10:00:04Z,1
                2026-11-08T10:00:07Z,1
                """);
            File.WriteAllText(Path.Combine(folder, "steady.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,1
                2026-11-08T10:00:01Z,1
                2026-11-08T10:00:02Z,1
                """);
            File.WriteAllText(Path.Combine(folder, "irregular.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,1
                2026-11-08T10:00:01Z,1
                2026-11-08T10:00:02Z,1
                2026-11-08T10:00:05Z,1
                """);

            var scan = new CsvCatalogScanner().ScanFolder(folder,
            [
                new CsvTriageRule.MissingRows(2),
                new CsvTriageRule.MissingRows(3),
            ]);

            var holes = scan.Files.Single(file => file.FileName == "holes.csv");
            Assert.Equal(1, holes.MatchedRuleCount);
            Assert.Equal(5, holes.FirstRuleSampleSequence);
            Assert.Equal("2026-11-08T10:00:07Z", holes.FirstRuleTimestamp);
            Assert.Equal(CsvTriageRuleEvaluator.MatchedStatus, holes.RuleResults![0].Status);
            Assert.Equal(2, holes.RuleResults[0].MatchCount);
            Assert.Equal("At least 2 missing rows", holes.RuleResults[0].Summary);
            Assert.Equal(CsvTriageRuleEvaluator.UnmatchedStatus, holes.RuleResults[1].Status);
            Assert.Equal("2 missing rows", holes.RuleResults[1].Detail);

            var steady = scan.Files.Single(file => file.FileName == "steady.csv");
            Assert.Equal(0, steady.MatchedRuleCount);
            Assert.Equal(CsvTriageRuleEvaluator.UnmatchedStatus, steady.RuleResults![0].Status);
            Assert.Equal("0 missing rows", steady.RuleResults[0].Detail);

            var irregular = scan.Files.Single(file => file.FileName == "irregular.csv");
            Assert.Equal(CsvTriageRuleEvaluator.NotApplicableStatus, irregular.RuleResults![0].Status);
            Assert.Contains("cadence", irregular.RuleResults[0].Detail, StringComparison.OrdinalIgnoreCase);
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    private static string CreateFolder()
    {
        var folder = Path.Combine(
            Path.GetTempPath(),
            "metricbreak-rules-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(folder);
        return folder;
    }
}
