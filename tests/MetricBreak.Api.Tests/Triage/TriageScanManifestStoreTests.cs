using MetricBreak.Api.Triage;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Tests.Triage;

public sealed class TriageScanManifestStoreTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void LegacyManifestMovesNextToInvestigationsAndKeepsAnExistingCopy(bool alreadyMigrated)
    {
        var root = Directory.CreateTempSubdirectory();
        try
        {
            var legacyPath = Path.Combine(root.FullName, "legacy");
            var storagePath = Path.Combine(root.FullName, "durable");
            var scan = new CsvCatalogScan(
                "C:/telemetry",
                DateTimeOffset.Parse("2026-11-22T08:00:00Z"),
                [],
                Truncated: false,
                OmittedFileCount: 0);

            Assert.True(new TriageScanManifestStore(legacyPath).TrySave(scan, [], out var info));
            var manifestId = info.ManifestId!.Value;
            var legacyFile = Path.Combine(legacyPath, $"{manifestId:N}.json");
            Assert.True(File.Exists(legacyFile));

            if (alreadyMigrated)
            {
                var existing = File.ReadAllText(legacyFile).Replace("C:/telemetry", "C:/kept", StringComparison.Ordinal);
                Directory.CreateDirectory(storagePath);
                File.WriteAllText(Path.Combine(storagePath, $"{manifestId:N}.json"), existing);
            }

            var store = new TriageScanManifestStore(storagePath, legacyPath);

            Assert.False(File.Exists(legacyFile));
            Assert.True(store.TryGetScan(manifestId, out var loaded));
            Assert.Equal(alreadyMigrated ? "C:/kept" : "C:/telemetry", loaded!.FolderPath);
        }
        finally
        {
            root.Delete(recursive: true);
        }
    }
}
