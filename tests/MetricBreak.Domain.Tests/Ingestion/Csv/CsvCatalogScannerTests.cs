using MetricBreak.Ingestion.Csv;
using MetricBreak.Domain.Breakpoints;

namespace MetricBreak.Domain.Tests.Ingestion.Csv;

public sealed class CsvCatalogScannerTests
{
    [Fact]
    public void FolderScan_ReadsMetadataAndKeepsABadFileInTheCatalog()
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
                2026-11-08T10:00:01Z,n/a
                2026-11-08T10:00:02Z,12
                2026-11-08T10:00:05Z,14
                """);
            File.WriteAllText(Path.Combine(folder, "broken.csv"), "this is not a csv\n");
            File.WriteAllText(Path.Combine(folder, "notes.txt"), "ignore me\n");
            Directory.CreateDirectory(Path.Combine(folder, "nested"));
            File.WriteAllText(Path.Combine(folder, "nested", "hidden.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,1
                """);

            var scan = new CsvCatalogScanner().ScanFolder(folder);

            Assert.Equal(Path.GetFullPath(folder), scan.FolderPath);
            Assert.False(scan.Truncated);
            Assert.Equal(0, scan.OmittedFileCount);
            Assert.Equal(["broken.csv", "gap.csv", "steady.csv"], scan.Files.Select(file => file.FileName));

            var broken = scan.Files[0];
            Assert.Equal(CsvCatalogScanner.FailedStatus, broken.Status);
            Assert.False(string.IsNullOrWhiteSpace(broken.Error));
            Assert.Null(broken.SampleCount);
            Assert.NotNull(broken.LastWriteTimeUtc);

            var gap = scan.Files[1];
            Assert.Equal(CsvCatalogScanner.ScannedStatus, gap.Status);
            Assert.Equal(4, gap.SampleCount);
            Assert.Equal("2026-11-08T10:00:00Z", gap.TimestampStart);
            Assert.Equal("2026-11-08T10:00:05Z", gap.TimestampEnd);
            Assert.Equal("Unix", gap.TimestampOrigin);
            var pressure = Assert.Single(gap.Channels);
            Assert.Equal("Pressure", pressure.Name);
            Assert.Equal("Numeric", pressure.ValueType);
            Assert.Equal(1, pressure.MissingCount);
            Assert.NotNull(gap.MissingData);
            Assert.Equal(1, gap.MissingData.MissingValueCount);
            Assert.Equal(1, gap.MissingData.ChannelsWithMissingValues);
            Assert.NotNull(gap.TimestampQuality);
            Assert.Null(gap.TimestampQuality.CadenceSource);
            Assert.Equal(1, gap.TimestampQuality.GapCount);
            Assert.Contains(gap.ImportIssues, issue => issue.Contains("Pressure", StringComparison.Ordinal));

            var steady = scan.Files[2];
            Assert.Equal(3, steady.SampleCount);
            Assert.Equal(["Pressure", "Valve"], steady.Channels.Select(channel => channel.Name));
            Assert.Equal(["Numeric", "Boolean"], steady.Channels.Select(channel => channel.ValueType));
            Assert.NotNull(steady.TimestampQuality);
            Assert.Equal("confirmed", steady.TimestampQuality.CadenceSource);
            Assert.Equal(1_000_000_000L, steady.TimestampQuality.CadenceNanoseconds);
            Assert.Equal(0, steady.TimestampQuality.GapCount);
            Assert.Equal(0, steady.MissingData!.MissingValueCount);
            var steadyPreview = Assert.Single(steady.Preview!);
            Assert.Equal("Pressure", steadyPreview.Name);
            Assert.Equal([10d, 11d, 12d], steadyPreview.Values);
            var gapPreview = Assert.Single(gap.Preview!);
            Assert.Equal("Pressure", gapPreview.Name);
            Assert.Equal([10d, null, 12d, 14d], gapPreview.Values);
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public void Preview_PreservesGapEndpointsAndSkippedMissingRuns()
    {
        var folder = CreateFolder();
        try
        {
            var rows = Enumerable.Range(0, 200).Select(index =>
                $"{DateTimeOffset.UnixEpoch.AddSeconds(index + (index >= 101 ? 10 : 0) - (index == 151 ? 2 : 0)):O},{(index == 77 ? "" : index.ToString())},{(index is 80 or 101 ? "" : (index * 2).ToString())}");
            File.WriteAllText(Path.Combine(folder, "recording.csv"), "Timestamp,Pressure,Rate\n" + string.Join("\n", rows));
            var scan = new CsvCatalogScanner().ScanFolder(folder);
            var options = new System.Text.Json.JsonSerializerOptions { PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase };
            var json = System.Text.Json.JsonSerializer.Serialize(scan, options);
            var restored = System.Text.Json.JsonSerializer.Deserialize<CsvCatalogScan>(json, options)!;
            var previews = Assert.Single(restored.Files).Preview!;
            Assert.Equal(2, previews.Count);
            foreach (var preview in previews)
            {
                var points = preview.Points!;
                Assert.Equal(points.Count, points.Select(point => point.Sequence).Distinct().Count());
                Assert.Equal(points.Select(point => point.Sequence).Order(), points.Select(point => point.Sequence));
                Assert.All(points, point => Assert.InRange(point.Sequence, 0, 199));
                Assert.Equal(points.Select(point => point.Value), preview.Values);
                Assert.Equal(new long[] { 101, 151 }, points.Where(point => point.BreakBefore).Select(point => point.Sequence));
                Assert.Contains(points, point => point.Sequence == 100);
                Assert.Contains(points, point => point.Sequence == 150);
            }
            var pressure = previews[0].Points!;
            Assert.All(pressure, point => Assert.Equal(point.Sequence == 77 ? null : (double?)point.Sequence, point.Value));
            Assert.Contains(pressure, point => point.Sequence == 101 && point.Value == 101 && point.BreakBefore);
            Assert.Contains(pressure, point => point.Sequence == 151 && point.Value == 151 && point.BreakBefore);
            Assert.Contains(pressure, point => point.Sequence == 77 && point.Value is null && !point.BreakBefore);
            Assert.Contains(pressure, point => point.Sequence == 76 && point.Value == 76);
            Assert.Contains(pressure, point => point.Sequence == 78 && point.Value == 78);
            var rate = previews[1].Points!;
            Assert.All(rate, point => Assert.Equal(point.Sequence is 80 or 101 ? null : (double?)(point.Sequence * 2), point.Value));
            Assert.Contains(rate, point => point.Sequence == 101 && point.Value is null && point.BreakBefore);
            Assert.Contains(rate, point => point.Sequence == 80 && point.Value is null && !point.BreakBefore);
            Assert.Contains(rate, point => point.Sequence == 79 && point.Value == 158);
            Assert.Contains(rate, point => point.Sequence == 81 && point.Value == 162);
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public void AuditEvidence_PreservesActualMissingValuesAndGapBoundariesWithinBoundedWindow()
    {
        var folder = CreateFolder();
        try
        {
            var rows = Enumerable.Range(0, 200).Select(index =>
                $"{DateTimeOffset.UnixEpoch.AddSeconds(index + (index >= 101 ? 10 : 0)):O},{(index == 100 ? "" : index.ToString())},{index * 2}");
            File.WriteAllText(Path.Combine(folder, "recording.csv"), "Timestamp,Pressure,Rate\n,[psi],[bpm]\n" + string.Join("\n", rows));
            var scan = new CsvCatalogScanner().ScanFolder(folder,
                [new CsvTriageRule.Condition("Pressure", ComparisonOperator.GreaterThan, 94, null)]);
            var finding = Assert.Single(Assert.Single(scan.Files).RuleResults!);
            Assert.Equal(CsvTriageRuleEvaluator.MatchedStatus, finding.Status);
            Assert.NotNull(finding.MatchedValueRange);
            Assert.Equal(95d, finding.MatchedValueRange.Minimum);
            Assert.Equal(199d, finding.MatchedValueRange.Maximum);
            Assert.Equal(finding.MatchCount, finding.MatchedValueRange.ReadingCount);
            var window = finding.Evidence;
            Assert.NotNull(window);
            Assert.Equal(95L, window.FocusSequence);
            Assert.Equal(61, window.Rows.Count);
            Assert.Equal(65L, window.Rows[0].Sequence);
            Assert.Equal(125L, window.Rows[^1].Sequence);
            Assert.Equal("Pressure", window.Channels[0].Name);
            Assert.Equal("psi", window.Channels[0].Unit);
            Assert.Null(window.Rows.Single(row => row.Sequence == 100).Values[0]);
            Assert.True(window.Rows.Single(row => row.Sequence == 101).BreakBefore);
            Assert.Equal(101d, window.Rows.Single(row => row.Sequence == 101).Values[0]!.Numeric);
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public void PreviewPoint_DeserializesLegacyJsonWithoutBoundaryFlag()
    {
        var point = System.Text.Json.JsonSerializer.Deserialize<CsvCatalogPreviewPoint>("{\"Sequence\":11,\"Value\":2}");
        Assert.Equal(new CsvCatalogPreviewPoint(11, 2), point);
        Assert.False(point!.BreakBefore);
    }

    [Fact]
    public void FolderScan_StopsAfterTheFileLimit()
    {
        var folder = CreateFolder();
        try
        {
            File.WriteAllText(Path.Combine(folder, "b.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,1
                """);
            File.WriteAllText(Path.Combine(folder, "a.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,2
                """);

            var scan = new CsvCatalogScanner(maxFiles: 1).ScanFolder(folder);

            Assert.True(scan.Truncated);
            Assert.Equal(1, scan.OmittedFileCount);
            var only = Assert.Single(scan.Files);
            Assert.Equal("a.csv", only.FileName);
            Assert.Equal(CsvCatalogScanner.ScannedStatus, only.Status);
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public void MissingFolder_NamesThePath()
    {
        var missing = Path.Combine(Path.GetTempPath(), "metricbreak-missing-" + Guid.NewGuid().ToString("N"));

        var error = Assert.Throws<DirectoryNotFoundException>(() =>
            new CsvCatalogScanner().ScanFolder(missing));

        Assert.Contains(Path.GetFullPath(missing), error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void UploadedPaths_ReportEachFileWithoutAFolder()
    {
        var folder = CreateFolder();
        try
        {
            var good = Path.Combine(folder, "stored.csv");
            var empty = Path.Combine(folder, "empty.csv");
            File.WriteAllText(good, """
                elapsed,Pressure
                0,1
                1,2
                """);
            File.WriteAllText(empty, "");

            var scan = new CsvCatalogScanner().ScanPaths(
            [
                new CsvCatalogSource(good, "batch/stored.csv", ReadLastWriteTime: false),
                new CsvCatalogSource(empty, "batch/empty.csv", ReadLastWriteTime: false),
            ]);

            Assert.Null(scan.FolderPath);
            Assert.Equal("stored.csv", scan.Files[0].FileName);
            Assert.Equal("batch/stored.csv", scan.Files[0].FilePath);
            Assert.Null(scan.Files[0].LastWriteTimeUtc);
            Assert.Equal(CsvCatalogScanner.ScannedStatus, scan.Files[0].Status);
            Assert.Equal("Elapsed", scan.Files[0].TimestampOrigin);
            Assert.Equal("0 s", scan.Files[0].TimestampStart);
            Assert.Equal("1 s", scan.Files[0].TimestampEnd);
            Assert.Equal(CsvCatalogScanner.FailedStatus, scan.Files[1].Status);
            Assert.Contains("empty", scan.Files[1].Error, StringComparison.OrdinalIgnoreCase);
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
            "metricbreak-catalog-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(folder);
        return folder;
    }
}
