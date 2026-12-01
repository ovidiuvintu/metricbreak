using MetricBreak.Api.Investigations;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class SessionInvestigationStoreTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void LegacySaveSurvivesMigrationAndDoesNotReappearAfterDeletion(bool alreadyMigrated)
    {
        var root = Directory.CreateTempSubdirectory();
        try
        {
            var legacyPath = Path.Combine(root.FullName, "legacy");
            var storagePath = Path.Combine(root.FullName, "durable");
            var investigation = new ExportedInvestigation(
                InvestigationSchema.CurrentVersion,
                Guid.NewGuid(),
                DateTimeOffset.UtcNow,
                new RecordingExportSnapshot("sample.csv", "hash", 42, "sample", 12),
                new SessionExportSnapshot(5, "Paused", "None"),
                []);

            var legacyFile = new SessionInvestigationStore(legacyPath).Save(investigation);

            if (alreadyMigrated)
            {
                new SessionInvestigationStore(storagePath).Save(investigation with
                {
                    Session = investigation.Session with { SequenceNumber = 8 }
                });
            }

            var store = new SessionInvestigationStore(storagePath, legacyPath);

            Assert.False(File.Exists(legacyFile));
            Assert.Equal(investigation.InvestigationId, Assert.Single(store.List()).InvestigationId);
            Assert.True(store.TryLoad(investigation.InvestigationId, out var loaded));
            Assert.Equal(alreadyMigrated ? 8L : 5L, loaded!.Session.SequenceNumber);

            store.Save(loaded! with { Session = loaded!.Session with { SequenceNumber = 9 } });
            store = new SessionInvestigationStore(storagePath, legacyPath);
            Assert.True(store.TryLoad(investigation.InvestigationId, out loaded));
            Assert.Equal(9L, loaded!.Session.SequenceNumber);
            Assert.Single(Directory.GetFiles(storagePath));

            Assert.True(store.TryDelete(investigation.InvestigationId));
            Assert.Empty(new SessionInvestigationStore(storagePath, legacyPath).List());
        }
        finally
        {
            root.Delete(recursive: true);
        }
    }
}
