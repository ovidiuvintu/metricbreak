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

    [Fact]
    public void DuplicateTimestamps_OpensOnTheFirstRepeatedTimestamp()
    {
        var folder = CreateFolder();
        try
        {
            File.WriteAllText(Path.Combine(folder, "repeats.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,1
                2026-11-08T10:00:01Z,2
                2026-11-08T10:00:01Z,3
                2026-11-08T10:00:00Z,4
                """);
            File.WriteAllText(Path.Combine(folder, "steady.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,1
                2026-11-08T10:00:01Z,2
                2026-11-08T10:00:02Z,3
                """);

            var scan = new CsvCatalogScanner().ScanFolder(folder,
            [
                new CsvTriageRule.DuplicateTimestamps(1),
                new CsvTriageRule.DuplicateTimestamps(3),
            ]);

            var repeats = scan.Files.Single(file => file.FileName == "repeats.csv");
            Assert.Equal(1, repeats.MatchedRuleCount);
            Assert.Equal(2, repeats.FirstRuleSampleSequence);
            Assert.Equal("2026-11-08T10:00:01Z", repeats.FirstRuleTimestamp);
            Assert.Equal(CsvTriageRuleEvaluator.MatchedStatus, repeats.RuleResults![0].Status);
            Assert.Equal(2, repeats.RuleResults[0].MatchCount);
            Assert.Equal("2 duplicate timestamp groups", repeats.RuleResults[0].Detail);
            Assert.Equal(CsvTriageRuleEvaluator.UnmatchedStatus, repeats.RuleResults[1].Status);

            var steady = scan.Files.Single(file => file.FileName == "steady.csv");
            Assert.Equal(0, steady.MatchedRuleCount);
            Assert.Equal("0 duplicate timestamp groups", steady.RuleResults![0].Detail);
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public void FrozenChannel_OpensAtTheStartOfAValueThatStaysUnchanged()
    {
        var folder = CreateFolder();
        try
        {
            File.WriteAllText(Path.Combine(folder, "stuck.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,5
                2026-11-08T10:00:01Z,5
                2026-11-08T10:00:02Z,5
                2026-11-08T10:00:03Z,5
                2026-11-08T10:00:04Z,1
                2026-11-08T10:00:05Z,7
                2026-11-08T10:00:06Z,7
                2026-11-08T10:00:07Z,7
                2026-11-08T10:00:08Z,7
                """);
            File.WriteAllText(Path.Combine(folder, "brief.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,5
                2026-11-08T10:00:01Z,5
                2026-11-08T10:00:02Z,5
                """);
            File.WriteAllText(Path.Combine(folder, "split.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,5
                2026-11-08T10:00:01Z,5
                2026-11-08T10:00:02Z,n/a
                2026-11-08T10:00:03Z,5
                2026-11-08T10:00:04Z,5
                2026-11-08T10:00:05Z,5
                2026-11-08T10:00:06Z,5
                """);

            var scan = new CsvCatalogScanner().ScanFolder(folder,
            [
                new CsvTriageRule.FrozenChannel("Pressure", 2),
                new CsvTriageRule.FrozenChannel("Valve", 1),
            ]);

            var stuck = scan.Files.Single(file => file.FileName == "stuck.csv");
            Assert.Equal(1, stuck.MatchedRuleCount);
            Assert.Equal(0, stuck.FirstRuleSampleSequence);
            Assert.Equal("2026-11-08T10:00:00Z", stuck.FirstRuleTimestamp);
            Assert.Equal(2, stuck.RuleResults![0].MatchCount);
            Assert.Equal("Pressure unchanged longer than 2 s", stuck.RuleResults[0].Summary);
            Assert.Equal(CsvTriageRuleEvaluator.NotApplicableStatus, stuck.RuleResults[1].Status);

            var brief = scan.Files.Single(file => file.FileName == "brief.csv");
            Assert.Equal(CsvTriageRuleEvaluator.UnmatchedStatus, brief.RuleResults![0].Status);
            Assert.Equal("Longest unchanged run is 2 s", brief.RuleResults[0].Detail);

            var split = scan.Files.Single(file => file.FileName == "split.csv");
            Assert.Equal(CsvTriageRuleEvaluator.MatchedStatus, split.RuleResults![0].Status);
            Assert.Equal(1, split.RuleResults[0].MatchCount);
            Assert.Equal(3, split.RuleResults[0].FirstSampleSequence);
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public void FrozenRow_MatchesWhenEveryValueStaysTheSameAcrossDifferentTimestamps()
    {
        var folder = CreateFolder();
        try
        {
            File.WriteAllText(Path.Combine(folder, "frozen.csv"), """
                Timestamp,Pressure,Valve
                2026-11-08T10:00:00Z,5,true
                2026-11-08T10:00:01Z,5,true
                2026-11-08T10:00:02Z,5,true
                2026-11-08T10:00:03Z,5,true
                2026-11-08T10:00:04Z,6,false
                2026-11-08T10:00:05Z,7,true
                2026-11-08T10:00:06Z,7,true
                2026-11-08T10:00:07Z,7,true
                2026-11-08T10:00:08Z,7,true
                """);
            File.WriteAllText(Path.Combine(folder, "changed.csv"), """
                Timestamp,Pressure,Valve
                2026-11-08T10:00:00Z,5,true
                2026-11-08T10:00:01Z,5,true
                2026-11-08T10:00:02Z,6,true
                """);
            File.WriteAllText(Path.Combine(folder, "same-time.csv"), """
                Timestamp,Pressure,Valve
                2026-11-08T10:00:00Z,5,true
                2026-11-08T10:00:00Z,5,true
                2026-11-08T10:00:01Z,5,true
                """);

            var scan = new CsvCatalogScanner().ScanFolder(folder,
            [
                new CsvTriageRule.FrozenRow(2),
            ]);

            var frozen = scan.Files.Single(file => file.FileName == "frozen.csv");
            Assert.Equal(CsvTriageRuleEvaluator.MatchedStatus, frozen.RuleResults![0].Status);
            Assert.Equal(2, frozen.RuleResults[0].MatchCount);
            Assert.Equal(0, frozen.FirstRuleSampleSequence);
            Assert.Equal("2026-11-08T10:00:00Z", frozen.FirstRuleTimestamp);
            Assert.Equal("Row unchanged longer than 2 s", frozen.RuleResults[0].Summary);

            var changed = scan.Files.Single(file => file.FileName == "changed.csv");
            Assert.Equal(CsvTriageRuleEvaluator.UnmatchedStatus, changed.RuleResults![0].Status);
            Assert.Equal("Longest unchanged run is 1 s", changed.RuleResults[0].Detail);

            var sameTime = scan.Files.Single(file => file.FileName == "same-time.csv");
            Assert.Equal(CsvTriageRuleEvaluator.UnmatchedStatus, sameTime.RuleResults![0].Status);
            Assert.Equal("Longest unchanged run is 1 s", sameTime.RuleResults[0].Detail);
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
