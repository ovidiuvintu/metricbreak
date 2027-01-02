
using System.Text.Json;
using System.Text.Json.Nodes;
using MetricBreak.Api.Investigations;
using MetricBreak.Api.Workspaces;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class ProjectWorkspaceConsistencyTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void OpenProject_MissingStorageOrManifest_ReturnsProjectNotFound(bool createStorageFolder)
    {
        var root = Directory.CreateTempSubdirectory("mb-missing-project-").FullName;
        try
        {
            var projectRoot = Path.Combine(root, "Well");
            Directory.CreateDirectory(projectRoot);
            if (createStorageFolder)
                Directory.CreateDirectory(Path.Combine(projectRoot, ".metricbreak"));

            var store = new ProjectWorkspaceStore(Path.Combine(root, "workspace.json"));

            Assert.False(store.TryOpenProject(projectRoot, out var project, out var error));
            Assert.Null(project);
            Assert.Equal("ProjectNotFound", error?.Code);
        }
        finally { Directory.Delete(root, recursive: true); }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void OpenProject_RejectsLinkedStorageOrManifest(bool linkManifest)
    {
        if (OperatingSystem.IsWindows()) return; // Creating symlinks may require elevated privileges.
        var root = Directory.CreateTempSubdirectory("mb-linked-project-").FullName;
        try
        {
            var store = new ProjectWorkspaceStore(Path.Combine(root, "workspace.json"));
            var originalRoot = Path.Combine(root, "Original");
            Assert.True(store.TryCreateProject("Original", originalRoot, out var original, out var createError),
                createError?.Message);
            Assert.NotNull(original);

            var originalStorage = Path.Combine(originalRoot, ".metricbreak");
            var originalManifest = Path.Combine(originalStorage, "project.mbproj.json");
            var contents = File.ReadAllText(originalManifest);
            var linkedRoot = Path.Combine(root, "Linked");
            Directory.CreateDirectory(linkedRoot);
            var linkedStorage = Path.Combine(linkedRoot, ".metricbreak");
            if (linkManifest)
            {
                Directory.CreateDirectory(linkedStorage);
                File.CreateSymbolicLink(Path.Combine(linkedStorage, "project.mbproj.json"), originalManifest);
            }
            else
            {
                Directory.CreateSymbolicLink(linkedStorage, originalStorage);
            }

            Assert.False(store.TryOpenProject(linkedRoot, out var project, out var error));
            Assert.Null(project);
            Assert.Equal("InvalidProjectStoragePath", error?.Code);
            Assert.Equal(contents, File.ReadAllText(originalManifest));
        }
        finally { Directory.Delete(root, recursive: true); }
    }

    [Fact]
    public void OpenProject_DeepOrdinaryStoragePath_CanActivateAndReopen()
    {
        var root = Directory.CreateTempSubdirectory("mb-deep-project-").FullName;
        try
        {
            // Exercise the ordinary directory on a path longer than the
            // traditional Windows MAX_PATH limit without a long component.
            var projectRoot = Path.Combine(root, new string('a', 90), new string('b', 90), new string('c', 90));
            var store = new ProjectWorkspaceStore(Path.Combine(root, "workspace.json"));
            Assert.True(store.TryCreateProject("Deep well", projectRoot, out var project, out var createError),
                createError?.Message);
            Assert.NotNull(project);
            Assert.True(store.TryActivateProject(project.ProjectId, out var activateError), activateError?.Message);
            Assert.True(store.TryCloseProject(project.ProjectId, out var closeError), closeError?.Message);
            Assert.True(store.TryOpenProject(projectRoot, out var reopened, out var openError), openError?.Message);
            Assert.Equal(project.ProjectId, reopened?.ProjectId);
        }
        finally { Directory.Delete(root, recursive: true); }
    }

    [Fact]
    public void WellIdentity_EnforcesRegistrationAndMetadataUpdates()
    {
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-identity-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            var store = new ProjectWorkspaceStore(Path.Combine(root, "workspace.json"));
            Assert.True(store.TryCreateProject("Well A", root, out var project, out _));
            var projectId = project!.ProjectId;
            Assert.True(store.TrySetWellApiUwi(projectId, "01-234-56789", out _));
            Assert.True(store.TryGetWellIdentity(projectId, out var identity, out _));
            Assert.Equal("0123456789", identity!.ApiUwi);
            var source = Path.Combine(root, "source.csv");
            File.WriteAllText(source, "Timestamp,Pressure\n2026-12-26T00:00:00Z,100\n");
            var bytes = File.ReadAllBytes(source);
            var hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes));
            var id = Guid.NewGuid();
            var metadata = new TreatmentMetadataRecord("Stage 01", "01", " well  a ", "0123456789",
                "Manual", false, hash, bytes.Length, DateTimeOffset.UtcNow);
            bool Register(TreatmentMetadataRecord value) => store.TryEnsureRecordingArchive(projectId,
                id, hash, bytes.Length, "source.csv", source, out _, treatmentMetadata: value);
            Assert.False(Register(metadata with { WellName = "Well B" }));
            Assert.False(Register(metadata with { ApiUwi = "1123456789" }));
            Assert.False(Register(metadata with { ApiUwi = "01234567890000" }));
            Assert.True(store.TryListRecordings(projectId, out var items, out _));
            Assert.Empty(items);
            Assert.False(Register(metadata with { DetectedWellName = "Well B", WellConflictConfirmed = true }));
            Assert.True(Register(metadata));
            Assert.True(store.TryListRecordings(projectId, out items, out _));
            Assert.Equal("Unverified", Assert.Single(items).TreatmentMetadata!.IdentityStatus);
            var conflict = metadata with { ApiUwi = "1123456789" };
            Assert.False(store.TryUpdateRecordingMetadata(projectId, id, conflict, out var error));
            Assert.Equal("WellIdentityConflict", error!.Code);
            Assert.False(store.TryUpdateRecordingMetadata(projectId, id, conflict with { WellConflictConfirmed = true }, out error));
            Assert.Equal("OverrideReasonRequired", error!.Code);
            Assert.True(store.TryUpdateRecordingMetadata(projectId, id, conflict with { WellConflictConfirmed = true, OverrideReason = "Reviewed source" }, out _));
            Assert.True(store.TryListRecordings(projectId, out items, out _));
            Assert.Equal("Overridden", Assert.Single(items).TreatmentMetadata!.IdentityStatus);
            Assert.False(store.TrySetWellApiUwi(projectId, "invalid", out _));
            Assert.Equal(bytes, File.ReadAllBytes(source));
        }
        finally { Directory.Delete(root, recursive: true); }
    }

    [Fact]
    public void TreatmentRegistration_FailedCommitLeavesNoEntry_AndRetryIsIdempotent()
    {
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-treatment-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            var fail = true;
            var store = new ProjectWorkspaceStore(Path.Combine(root, "workspace.json"),
                beforeManifestCommit: () => { if (fail) throw new IOException("Injected failure"); });
            Assert.True(store.TryCreateProject("Well A", root, out var project, out _));
            var source = Path.Combine(root, "source.csv");
            File.WriteAllText(source, "Timestamp,Pressure\n2026-12-26T00:00:00Z,100\n");
            var bytes = File.ReadAllBytes(source);
            var hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes));
            var id = Guid.NewGuid();
            var metadata = new TreatmentMetadataRecord("Stage 01", "01", "Well A", null,
                "Manual", true, hash, bytes.Length, DateTimeOffset.UtcNow);
            bool Register(TreatmentMetadataRecord value) => store.TryEnsureRecordingArchive(project!.ProjectId,
                id, hash, bytes.Length, "source.csv", source, out _, treatmentMetadata: value);
            Assert.False(Register(metadata with { TreatmentName = " " }));
            Assert.False(Register(metadata));
            Assert.True(store.TryListRecordings(project!.ProjectId, out var items, out _));
            Assert.Empty(items);
            fail = false;
            Assert.True(Register(metadata));
            Assert.True(Register(metadata with { ConfirmedAtUtc = DateTimeOffset.UtcNow.AddSeconds(1) }));
            Assert.False(Register(metadata with { TreatmentName = "Different" }));
            Assert.True(store.TryListRecordings(project.ProjectId, out items, out _));

            var item = Assert.Single(items);

            Assert.Equal(
                metadata with { IdentityStatus = "Unverified" },
                item.TreatmentMetadata);

            Assert.Equal(bytes, File.ReadAllBytes(source));
        }
        finally { Directory.Delete(root, recursive: true); }
    }

    [Fact]
    public void ManifestCommitFailure_PreservesPreviousInvestigation()
    {
        var rootPath = Path.Combine(
            Path.GetTempPath(),
            "metricbreak-consistency-tests",
            Guid.NewGuid().ToString("N"));

        var workspaceStatePath = Path.Combine(
            rootPath,
            "workspace-state.json");

        Directory.CreateDirectory(rootPath);

        try
        {
            var failNextCommit = false;

            var store = new ProjectWorkspaceStore(
                workspaceStatePath,
                beforeManifestCommit: () =>
                {
                    if (!failNextCommit)
                        return;

                    failNextCommit = false;

                    throw new IOException(
                        "Simulated manifest commit failure.");
                });

            // Create the project.
            Assert.True(
                store.TryCreateProject(
                    "Consistency Test",
                    rootPath,
                    out var project,
                    out var createError),
                createError?.Message);

            Assert.NotNull(project);

            var projectId = project.ProjectId;
            var investigationId = Guid.NewGuid();

            // Save and commit the initial investigation.
            var original = CreateInvestigation(
                investigationId,
                "original-recording.csv");

            Assert.True(
                store.TrySaveInvestigation(
                    projectId,
                    original,
                    out var originalPath,
                    out var firstSaveError),
                firstSaveError?.Message);

            Assert.NotNull(originalPath);
            Assert.True(File.Exists(originalPath));

            var manifestPath = Path.Combine(
                rootPath,
                ".metricbreak",
                "project.mbproj.json");

            var manifestBeforeFailure =
                File.ReadAllText(manifestPath);

            // Prepare a different revision of the same investigation.
            var replacement = CreateInvestigation(
                investigationId,
                "replacement-recording.csv");

            // Force the next manifest publication to fail.
            failNextCommit = true;

            var saved = store.TrySaveInvestigation(
                projectId,
                replacement,
                out var failedSavePath,
                out var saveError);

            Assert.False(saved);
            Assert.Null(failedSavePath);
            Assert.NotNull(saveError);

            Assert.Equal(
                "ManifestWriteFailed",
                saveError.Code);

            // The committed manifest must remain unchanged.
            var manifestAfterFailure =
                File.ReadAllText(manifestPath);

            Assert.Equal(
                manifestBeforeFailure,
                manifestAfterFailure);

            // The original investigation must remain readable.
            Assert.True(
                store.TryLoadInvestigation(
                    projectId,
                    investigationId,
                    out var loaded,
                    out var loadError),
                loadError?.Message);

            Assert.NotNull(loaded);

            Assert.Equal(
                "original-recording.csv",
                loaded.Recording.RecordingName);

            // The manifest must still reference the original revision.
            using var manifestDocument =
                JsonDocument.Parse(manifestAfterFailure);

            var investigations = manifestDocument.RootElement
                .GetProperty("Investigations")
                .EnumerateArray()
                .ToArray();

            var indexedInvestigation =
                Assert.Single(investigations);

            var relativePath = indexedInvestigation
                .GetProperty("RelativePath")
                .GetString();

            Assert.NotNull(relativePath);

            var committedPath = Path.GetFullPath(
                Path.Combine(
                    rootPath,
                    ".metricbreak",
                    relativePath.Replace(
                        '/',
                        Path.DirectorySeparatorChar)));

            Assert.Equal(
                Path.GetFullPath(originalPath),
                committedPath);

            // The failed revision must not become visible
            // through the investigation index.
            Assert.True(
                store.TryListInvestigations(
                    projectId,
                    out var listed,
                    out var listError),
                listError?.Message);

            Assert.NotNull(listed);

            var indexedItem = Assert.Single(listed);

            Assert.Equal(
                "original-recording.csv",
                indexedItem.RecordingName);
        }
        finally
        {
            if (Directory.Exists(rootPath))
            {
                Directory.Delete(
                    rootPath,
                    recursive: true);
            }
        }
    }


    [Fact]
    public void ManifestCommitFailure_SuccessfulRetry_PublishesNewRevision()
    {
        var rootPath = Path.Combine(
            Path.GetTempPath(),
            "metricbreak-consistency-tests",
            Guid.NewGuid().ToString("N"));

        Directory.CreateDirectory(rootPath);

        var workspaceStatePath = Path.Combine(
            rootPath,
            "workspace-state.json");

        try
        {
            var failNextCommit = false;

            var store = new ProjectWorkspaceStore(
                workspaceStatePath,
                beforeManifestCommit: () =>
                {
                    if (!failNextCommit)
                        return;

                    failNextCommit = false;

                    throw new IOException(
                        "Simulated manifest commit failure.");
                });

            // Create project.
            Assert.True(
                store.TryCreateProject(
                    "Retry Test",
                    rootPath,
                    out var project,
                    out var createError),
                createError?.Message);

            Assert.NotNull(project);

            var projectId = project.ProjectId;
            var investigationId = Guid.NewGuid();

            // Save the original revision.
            var original = CreateInvestigation(
                investigationId,
                "original.csv");

            Assert.True(
                store.TrySaveInvestigation(
                    projectId,
                    original,
                    out var originalPath,
                    out var originalError),
                originalError?.Message);

            Assert.NotNull(originalPath);
            Assert.True(File.Exists(originalPath));

            // Prepare replacement revision.
            var replacement = CreateInvestigation(
                investigationId,
                "replacement.csv");

            // Simulate manifest commit failure.
            failNextCommit = true;

            var failed = store.TrySaveInvestigation(
                projectId,
                replacement,
                out var failedPath,
                out var failedError);

            Assert.False(failed);
            Assert.Null(failedPath);
            Assert.NotNull(failedError);

            Assert.Equal(
                "ManifestWriteFailed",
                failedError.Code);

            // Original revision must remain authoritative.
            Assert.True(
                store.TryLoadInvestigation(
                    projectId,
                    investigationId,
                    out var beforeRetry,
                    out var beforeRetryError),
                beforeRetryError?.Message);

            Assert.NotNull(beforeRetry);

            Assert.Equal(
                "original.csv",
                beforeRetry.Recording.RecordingName);

            // Retry without injected failure.
            Assert.True(
                store.TrySaveInvestigation(
                    projectId,
                    replacement,
                    out var retryPath,
                    out var retryError),
                retryError?.Message);

            Assert.NotNull(retryPath);
            Assert.True(File.Exists(retryPath));

            // Retry creates a different immutable revision.
            Assert.NotEqual(originalPath, retryPath);

            // The new revision must now be authoritative.
            Assert.True(
                store.TryLoadInvestigation(
                    projectId,
                    investigationId,
                    out var afterRetry,
                    out var afterRetryError),
                afterRetryError?.Message);

            Assert.NotNull(afterRetry);

            Assert.Equal(
                "replacement.csv",
                afterRetry.Recording.RecordingName);

            // Only the latest revision appears in the index.
            Assert.True(
                store.TryListInvestigations(
                    projectId,
                    out var investigations,
                    out var listError),
                listError?.Message);

            Assert.NotNull(investigations);

            var indexed = Assert.Single(investigations);

            Assert.Equal(investigationId, indexed.InvestigationId);
            Assert.Equal("replacement.csv", indexed.RecordingName);

            // Previous revision remains on disk until cleanup.
            Assert.True(File.Exists(originalPath));
        }
        finally
        {
            if (Directory.Exists(rootPath))
            {
                Directory.Delete(rootPath, recursive: true);
            }
        }
    }



    [Fact]
    public void ManifestPathOutsideProjectStorage_IsRejectedForReadAndDelete()
    {
        var rootPath = Path.Combine(Path.GetTempPath(), "metricbreak-path-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(rootPath);
        var workspaceStatePath = Path.Combine(rootPath, "workspace-state.json");
        var outsidePath = Path.Combine(rootPath, "outside.json");

        try
        {
            var store = new ProjectWorkspaceStore(workspaceStatePath);
            Assert.True(store.TryCreateProject("Path Test", rootPath, out var project, out var createError), createError?.Message);
            Assert.NotNull(project);
            var investigationId = Guid.NewGuid();
            Assert.True(store.TrySaveInvestigation(project.ProjectId, CreateInvestigation(investigationId, "source.csv"), out _, out var saveError), saveError?.Message);
            File.WriteAllText(outsidePath, "must remain untouched");

            var manifestPath = Path.Combine(rootPath, ".metricbreak", "project.mbproj.json");
            var manifest = JsonNode.Parse(File.ReadAllText(manifestPath))!.AsObject();
            manifest["Investigations"]!.AsArray()[0]!["RelativePath"] = "../outside.json";
            File.WriteAllText(manifestPath, manifest.ToJsonString());

            Assert.False(store.TryLoadInvestigation(project.ProjectId, investigationId, out _, out var loadError));
            Assert.Equal("InvalidManifestPath", loadError?.Code);
            Assert.False(store.TryDeleteInvestigation(project.ProjectId, investigationId, out var deleteError));
            Assert.Equal("InvalidManifestPath", deleteError?.Code);
            Assert.Equal("must remain untouched", File.ReadAllText(outsidePath));
        }
        finally
        {
            if (Directory.Exists(rootPath))
                Directory.Delete(rootPath, recursive: true);
        }
    }

    [Fact]
    public void FindOrphanRevisions_IdentifiesUncommittedAndSupersededFiles()
    {
        var rootPath = Path.Combine(
            Path.GetTempPath(),
            "metricbreak-consistency-tests",
            Guid.NewGuid().ToString("N"));

        Directory.CreateDirectory(rootPath);

        var workspaceStatePath = Path.Combine(
            rootPath,
            "workspace-state.json");

        try
        {
            var failNextCommit = false;

            var store = new ProjectWorkspaceStore(
                workspaceStatePath,
                beforeManifestCommit: () =>
                {
                    if (!failNextCommit)
                        return;

                    failNextCommit = false;

                    throw new IOException(
                        "Simulated manifest commit failure.");
                });

            Assert.True(
                store.TryCreateProject(
                    "Orphan Detection Test",
                    rootPath,
                    out var project,
                    out var createError),
                createError?.Message);

            Assert.NotNull(project);

            var investigationId = Guid.NewGuid();

            Assert.True(
                store.TrySaveInvestigation(
                    project.ProjectId,
                    CreateInvestigation(investigationId, "first.csv"),
                    out var firstPath,
                    out var firstError),
                firstError?.Message);

            Assert.NotNull(firstPath);

            // This save writes a revision but fails to commit it.
            failNextCommit = true;

            Assert.False(
                store.TrySaveInvestigation(
                    project.ProjectId,
                    CreateInvestigation(investigationId, "failed.csv"),
                    out _,
                    out var failedError));

            Assert.NotNull(failedError);
            Assert.Equal("ManifestWriteFailed", failedError.Code);

            // Commit a replacement successfully.
            Assert.True(
                store.TrySaveInvestigation(
                    project.ProjectId,
                    CreateInvestigation(investigationId, "latest.csv"),
                    out var latestPath,
                    out var latestError),
                latestError?.Message);

            Assert.NotNull(latestPath);

            var orphans =
                InvestigationRevisionInspector.FindOrphanRevisions(
                    rootPath);

            // The superseded first revision is unreferenced.
            Assert.Contains(firstPath, orphans);

            // The failed revision is also unreferenced.
            // Exactly two orphan revisions should exist.
            Assert.Equal(2, orphans.Count);

            // The committed latest revision is never an orphan.
            Assert.DoesNotContain(latestPath, orphans);

            // Detection must not delete anything.
            Assert.True(File.Exists(firstPath));
            Assert.True(File.Exists(latestPath));
            Assert.All(orphans, path => Assert.True(File.Exists(path)));
        }
        finally
        {
            if (Directory.Exists(rootPath))
            {
                Directory.Delete(rootPath, recursive: true);
            }
        }
    }


    private static ExportedInvestigation CreateInvestigation(
        Guid investigationId,
        string recordingName)
    {
        return new ExportedInvestigation(
            SchemaVersion: InvestigationSchema.CurrentVersion,
            InvestigationId: investigationId,
            ExportedAtUtc: DateTimeOffset.UtcNow,
            Recording: new RecordingExportSnapshot(
                SourceName: recordingName,
                SourceContentHash: "test-content-hash",
                SourceSizeInBytes: 1024,
                RecordingName: recordingName,
                SampleCount: 100,
                RecordingId: Guid.NewGuid()),
            Session: new SessionExportSnapshot(
                SequenceNumber: 1,
                ExecutionState: "Paused",
                PauseReason: "Test"),
            Breakpoints: Array.Empty<BreakpointExportSnapshot>(),
            Bookmarks: Array.Empty<InvestigationBookmarkSnapshot>());
    }
}
