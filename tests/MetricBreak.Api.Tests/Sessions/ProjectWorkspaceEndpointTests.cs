using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class ProjectWorkspaceEndpointTests
{
    private const string _csvContent =
        "Timestamp,Pressure,Rate\n" +
        "2026-11-08T10:00:00Z,8500,40\n" +
        "2026-11-08T10:00:01Z,8700,42\n" +
        "2026-11-08T10:00:02Z,9500,45\n";

    [Fact]
    public async Task ActivateProject_ClosesOtherProjectsAndKeepsIndependentRecordingArchives()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-single-project-tests", Guid.NewGuid().ToString("N"));
        var firstRoot = Path.Combine(root, "Well A");
        var secondRoot = Path.Combine(root, "Well B");
        try
        {
            async Task<Guid> Create(string name, string path)
            {
                using var response = await client.PostAsJsonAsync("/api/projects", new { projectName = name, rootPath = path });
                Assert.Equal(HttpStatusCode.Created, response.StatusCode);
                using var json = await ReadJsonAsync(response);
                return json.RootElement.GetProperty("projectId").GetGuid();
            }

            var first = await Create("Well A", firstRoot);
            using var import = await client.PostAsync("/api/sessions", CreateCsvUploadContent(_csvContent, "treatment-01.csv"));
            Assert.Equal(HttpStatusCode.Created, import.StatusCode);
            using var imported = await ReadJsonAsync(import);
            var recordingId = imported.RootElement.GetProperty("recordingId").GetGuid();
            var attach = $"/api/projects/{first}/recordings/{recordingId}";
            Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsync(attach, null)).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsync(attach, null)).StatusCode);
            var sourceBytes = Encoding.UTF8.GetBytes(_csvContent);
            var sourceHash = Convert.ToHexString(SHA256.HashData(sourceBytes)).ToLowerInvariant();
            Assert.Equal(HttpStatusCode.NoContent, (await client.PutAsJsonAsync($"{attach}/metadata", new
            {
                treatmentName = "Stage 01",
                stageNumber = "01",
                wellName = "Well A",
                apiUwi = "42-123-456",
                detectionSource = "Filename",
                wellConflictConfirmed = true,
                sourceContentHash = sourceHash,
                sourceSizeInBytes = (long)sourceBytes.Length,
            })).StatusCode);
            using var empty = await client.GetAsync($"/api/projects/{first}/investigations");
            using var emptyJson = await ReadJsonAsync(empty);
            Assert.Empty(emptyJson.RootElement.GetProperty("investigations").EnumerateArray());

            var second = await Create("Well B", secondRoot);
            Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsync($"/api/projects/{second}/activate", null)).StatusCode);
            using var open = await client.GetAsync("/api/projects/open");
            using var openJson = await ReadJsonAsync(open);
            Assert.Equal(second, Assert.Single(openJson.RootElement.EnumerateArray()).GetProperty("projectId").GetGuid());
            Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/projects/{first}/recordings")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsync($"/api/projects/{second}/recordings/{recordingId}/open", null)).StatusCode);
            Assert.True(Directory.Exists(firstRoot));

            // The project archive, including import metadata, must be enough to reopen.
            factory.ClearRecordingCatalog();
            Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/projects/open", new { rootPath = firstRoot })).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsync($"/api/projects/{first}/activate", null)).StatusCode);
            using var list = await client.GetAsync($"/api/projects/{first}/recordings");
            using var listJson = await ReadJsonAsync(list);
            var reopenedRecording = Assert.Single(listJson.RootElement.GetProperty("recordings").EnumerateArray());
            Assert.Equal(recordingId, reopenedRecording.GetProperty("recordingId").GetGuid());
            var persistedMetadata = reopenedRecording.GetProperty("treatmentMetadata");
            Assert.Equal("Stage 01", persistedMetadata.GetProperty("treatmentName").GetString());
            Assert.Equal("01", persistedMetadata.GetProperty("stageNumber").GetString());
            Assert.Equal("Well A", persistedMetadata.GetProperty("wellName").GetString());
            Assert.Equal("42-123-456", persistedMetadata.GetProperty("apiUwi").GetString());
            using var replay = await client.PostAsync($"/api/projects/{first}/recordings/{recordingId}/open", null);
            Assert.Equal(HttpStatusCode.Created, replay.StatusCode);
            using var replayJson = await ReadJsonAsync(replay);
            Assert.Equal(recordingId, replayJson.RootElement.GetProperty("recordingId").GetGuid());
            Assert.Equal(3, replayJson.RootElement.GetProperty("sampleCount").GetInt64());
            Assert.Equal("treatment-01", replayJson.RootElement.GetProperty("recordingName").GetString());
        }
        finally
        {
            if (Directory.Exists(root)) Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public async Task CreateOpenExportAndImport_ThroughProjectWorkspace_Works()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var rootPath = Path.Combine(
            Path.GetTempPath(),
            "metricbreak-project-tests",
            Guid.NewGuid().ToString("N"));

        Directory.CreateDirectory(rootPath);

        try
        {
            Guid projectId;

            using (var createProjectResponse = await client.PostAsJsonAsync(
                       "/api/projects",
                       new
                       {
                           projectName = "Workspace Test",
                           rootPath
                       }))
            {
                Assert.Equal(HttpStatusCode.Created, createProjectResponse.StatusCode);

                using var json = await ReadJsonAsync(createProjectResponse);
                projectId = json.RootElement.GetProperty("projectId").GetGuid();
            }

            using (var openResponse = await client.PostAsJsonAsync(
                       "/api/projects/open",
                       new { rootPath }))
            {
                Assert.Equal(HttpStatusCode.OK, openResponse.StatusCode);
            }

            Guid sessionId;

            using (var createSessionResponse = await client.PostAsync(
                       "/api/sessions",
                       CreateCsvUploadContent(_csvContent, "recording.csv")))
            {
                Assert.Equal(HttpStatusCode.Created, createSessionResponse.StatusCode);

                using var json = await ReadJsonAsync(createSessionResponse);
                sessionId = json.RootElement.GetProperty("sessionId").GetGuid();
            }

            Guid investigationId;

            using (var exportResponse = await client.PostAsync(
                       $"/api/sessions/{sessionId}/export?projectId={projectId}",
                       content: null))
            {
                Assert.Equal(HttpStatusCode.Created, exportResponse.StatusCode);

                using var json = await ReadJsonAsync(exportResponse);
                investigationId = json.RootElement.GetProperty("investigationId").GetGuid();
            }

            using (var listResponse = await client.GetAsync(
                       $"/api/projects/{projectId}/investigations"))
            {
                Assert.Equal(HttpStatusCode.OK, listResponse.StatusCode);

                using var json = await ReadJsonAsync(listResponse);

                var investigations = json.RootElement
                    .GetProperty("investigations")
                    .EnumerateArray()
                    .ToArray();

                Assert.Single(investigations);
                Assert.Equal(
                    investigationId,
                    investigations[0].GetProperty("investigationId").GetGuid());
            }

            using var importResponse = await client.PostAsync(
                "/api/sessions/import",
                CreateImportContent(
                    projectId,
                    investigationId,
                    _csvContent,
                    "recording.csv"));

            Assert.Equal(HttpStatusCode.Created, importResponse.StatusCode);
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
    public async Task OpenProjectInvestigation_WorksAfterWorkspaceCatalogCleared()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var rootPath = Path.Combine(
            Path.GetTempPath(),
            "metricbreak-project-recording-archive",
            Guid.NewGuid().ToString("N"));

        Directory.CreateDirectory(rootPath);

        try
        {
            Guid projectId;

            using (var createProjectResponse = await client.PostAsJsonAsync(
                       "/api/projects",
                       new
                       {
                           projectName = "Archive Test",
                           rootPath,
                       }))
            {
                Assert.Equal(HttpStatusCode.Created, createProjectResponse.StatusCode);
                using var json = await ReadJsonAsync(createProjectResponse);
                projectId = json.RootElement.GetProperty("projectId").GetGuid();
            }

            using (var openResponse = await client.PostAsJsonAsync(
                       "/api/projects/open",
                       new { rootPath }))
            {
                Assert.Equal(HttpStatusCode.OK, openResponse.StatusCode);
            }

            var sessionId = await CreateSessionAsync(client);

            Guid investigationId;

            using (var exportResponse = await client.PostAsync(
                       $"/api/sessions/{sessionId}/export?projectId={projectId}",
                       content: null))
            {
                Assert.Equal(HttpStatusCode.Created, exportResponse.StatusCode);
                using var json = await ReadJsonAsync(exportResponse);
                investigationId = json.RootElement.GetProperty("investigationId").GetGuid();
            }

            var recordingsDir = Path.Combine(rootPath, ".metricbreak", "recordings");
            Assert.True(Directory.Exists(recordingsDir));
            Assert.NotEmpty(Directory.GetFiles(recordingsDir, "*.csv"));

            factory.ClearRecordingCatalog();

            using var preview = await client.GetAsync(
                $"/api/investigations/{investigationId}/channel-overview?projectId={projectId}");
            Assert.Equal(HttpStatusCode.OK, preview.StatusCode);
            using var previewJson = await ReadJsonAsync(preview);
            Assert.Equal(3, previewJson.RootElement.GetProperty("totalSamples").GetInt64());
            Assert.NotEmpty(previewJson.RootElement.GetProperty("channels").EnumerateArray());
            using var currentSession = await client.GetAsync($"/api/sessions/{sessionId}");
            Assert.Equal(HttpStatusCode.OK, currentSession.StatusCode);

            using var openInvestigation = await client.PostAsync(
                $"/api/investigations/{investigationId}/open?projectId={projectId}&closeSessionId={sessionId}",
                content: null);

            var openBody = await openInvestigation.Content.ReadAsStringAsync();
            Assert.Equal(HttpStatusCode.Created, openInvestigation.StatusCode);
            Assert.Contains("sessionId", openBody, StringComparison.OrdinalIgnoreCase);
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
    public async Task OpenProjects_CloseProject_UpdatesOpenProjectList()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var rootPath = Path.Combine(
            Path.GetTempPath(),
            "metricbreak-project-tests",
            Guid.NewGuid().ToString("N"));

        Directory.CreateDirectory(rootPath);

        try
        {
            Guid projectId;

            using (var createProjectResponse = await client.PostAsJsonAsync(
                       "/api/projects",
                       new
                       {
                           projectName = "Open List Test",
                           rootPath
                       }))
            {
                Assert.Equal(HttpStatusCode.Created, createProjectResponse.StatusCode);

                using var json = await ReadJsonAsync(createProjectResponse);
                projectId = json.RootElement.GetProperty("projectId").GetGuid();
            }

            using (var openListResponse = await client.GetAsync("/api/projects/open"))
            {
                Assert.Equal(HttpStatusCode.OK, openListResponse.StatusCode);

                using var json = await ReadJsonAsync(openListResponse);

                var projectIds = json.RootElement
                    .EnumerateArray()
                    .Select(item => item.GetProperty("projectId").GetGuid())
                    .ToArray();

                Assert.Contains(projectId, projectIds);
            }

            using (var closeResponse = await client.PostAsync(
                       $"/api/projects/{projectId}/close",
                       content: null))
            {
                Assert.Equal(HttpStatusCode.NoContent, closeResponse.StatusCode);
            }

            using var afterCloseResponse = await client.GetAsync("/api/projects/open");

            Assert.Equal(HttpStatusCode.OK, afterCloseResponse.StatusCode);

            using var afterCloseJson = await ReadJsonAsync(afterCloseResponse);

            var remainingProjectIds = afterCloseJson.RootElement
                .EnumerateArray()
                .Select(item => item.GetProperty("projectId").GetGuid())
                .ToArray();

            Assert.DoesNotContain(projectId, remainingProjectIds);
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
    public async Task ExportInvestigation_CreatesRevisionReferencedByManifest()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var rootPath = Path.Combine(
            Path.GetTempPath(),
            "metricbreak-project-tests",
            Guid.NewGuid().ToString("N"));

        Directory.CreateDirectory(rootPath);

        try
        {
            Guid projectId;

            using (var response = await client.PostAsJsonAsync(
                "/api/projects",
                new
                {
                    projectName = "Revision Test",
                    rootPath
                }))
            {
                Assert.Equal(
                    HttpStatusCode.Created,
                    response.StatusCode);

                using var json = await ReadJsonAsync(response);

                projectId = json.RootElement
                    .GetProperty("projectId")
                    .GetGuid();
            }

            Guid sessionId;

            using (var response = await client.PostAsync(
                "/api/sessions",
                CreateCsvUploadContent(
                    _csvContent,
                    "recording.csv")))
            {
                Assert.Equal(
                    HttpStatusCode.Created,
                    response.StatusCode);

                using var json = await ReadJsonAsync(response);

                sessionId = json.RootElement
                    .GetProperty("sessionId")
                    .GetGuid();
            }

            Guid investigationId;

            using (var response = await client.PostAsync(
                $"/api/sessions/{sessionId}/export?projectId={projectId}",
                content: null))
            {
                Assert.Equal(
                    HttpStatusCode.Created,
                    response.StatusCode);

                using var json = await ReadJsonAsync(response);

                investigationId = json.RootElement
                    .GetProperty("investigationId")
                    .GetGuid();
            }

            var manifestPath = Path.Combine(
                rootPath,
                ".metricbreak",
                "project.mbproj.json");

            using var manifest = JsonDocument.Parse(
                await File.ReadAllTextAsync(manifestPath));

            var investigations = manifest.RootElement
                .GetProperty("Investigations")
                .EnumerateArray()
                .ToArray();

            var indexItem = Assert.Single(investigations);

            Assert.Equal(
                investigationId,
                indexItem.GetProperty("InvestigationId").GetGuid());

            var relativePath = indexItem
                .GetProperty("RelativePath")
                .GetString();

            Assert.NotNull(relativePath);

            var revisionPath = Path.Combine(
                rootPath,
                ".metricbreak",
                relativePath.Replace(
                    '/',
                    Path.DirectorySeparatorChar));

            Assert.True(File.Exists(revisionPath));

            Assert.StartsWith(
                investigationId.ToString("N") + "-",
                Path.GetFileName(revisionPath),
                StringComparison.OrdinalIgnoreCase);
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
    public async Task Startup_RestoresLastOpenedProject()
    {
        var rootPath = Path.Combine(
            Path.GetTempPath(),
            "metricbreak-project-tests",
            Guid.NewGuid().ToString("N"));

        Directory.CreateDirectory(rootPath);

        // Both application instances must share the same
        // workspace-state file to simulate an application restart.
        var workspaceStatePath = Path.Combine(
            rootPath,
            "test-workspace-state.json");

        Guid projectId;

        try
        {
            // First application instance:
            // Create a project and persist its location.
            using (var firstFactory =
                       new MetricBreakApiFactory(workspaceStatePath))
            using (var firstClient = firstFactory.CreateClient())
            {
                using var createProjectResponse =
                    await firstClient.PostAsJsonAsync(
                        "/api/projects",
                        new
                        {
                            projectName = "Restore Startup Test",
                            rootPath
                        });

                Assert.Equal(
                    HttpStatusCode.Created,
                    createProjectResponse.StatusCode);

                using var json =
                    await ReadJsonAsync(createProjectResponse);

                projectId = json.RootElement
                    .GetProperty("projectId")
                    .GetGuid();

                // Verify that the first application instance
                // persisted its workspace state.
                Assert.True(
                    File.Exists(workspaceStatePath),
                    $"Workspace state file was not created: " +
                    workspaceStatePath);

                var stateJson =
                    await File.ReadAllTextAsync(workspaceStatePath);

                using var stateDocument =
                    JsonDocument.Parse(stateJson);

                var savedRootPath = stateDocument.RootElement
                    .GetProperty("LastProjectRootPath")
                    .GetString();

                Assert.NotNull(savedRootPath);

                Assert.Equal(
                    Path.GetFullPath(rootPath),
                    Path.GetFullPath(savedRootPath),
                    StringComparer.OrdinalIgnoreCase);
            }

            // Second application instance:
            // Simulate restarting MetricBreak.
            using var secondFactory =
                new MetricBreakApiFactory(workspaceStatePath);

            using var secondClient =
                secondFactory.CreateClient();

            using var openListResponse =
                await secondClient.GetAsync("/api/projects/open");

            Assert.Equal(
                HttpStatusCode.OK,
                openListResponse.StatusCode);

            using var openListJson =
                await ReadJsonAsync(openListResponse);

            var projectIds = openListJson.RootElement
                .EnumerateArray()
                .Select(item =>
                    item.GetProperty("projectId").GetGuid())
                .ToArray();

            // The project created by the first instance
            // must be restored by the second instance.
            Assert.Contains(projectId, projectIds);

            // Closing the restored project should succeed.
            using var closeResponse =
                await secondClient.PostAsync(
                    $"/api/projects/{projectId}/close",
                    content: null);

            Assert.Equal(
                HttpStatusCode.NoContent,
                closeResponse.StatusCode);

            // Closing the last project clears workspace state.
            Assert.False(File.Exists(workspaceStatePath));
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
    public async Task OpenProject_CorruptManifest_ReturnsStructuredErrorCode()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var rootPath = Path.Combine(
            Path.GetTempPath(),
            "metricbreak-project-tests",
            Guid.NewGuid().ToString("N"));

        Directory.CreateDirectory(Path.Combine(rootPath, ".metricbreak"));

        var manifestPath = Path.Combine(
            rootPath,
            ".metricbreak",
            "project.mbproj.json");

        try
        {
            await File.WriteAllTextAsync(manifestPath, "{ not valid json }");

            using var response = await client.PostAsJsonAsync(
                "/api/projects/open",
                new { rootPath });

            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);

            using var json = await ReadJsonAsync(response);

            Assert.Equal(
                "ManifestCorrupt",
                json.RootElement.GetProperty("errorCode").GetString());
        }
        finally
        {
            if (Directory.Exists(rootPath))
            {
                Directory.Delete(rootPath, recursive: true);
            }
        }
    }

    [Theory]
    [InlineData(1)]
    [InlineData(999)]
    public async Task OpenProject_UnsupportedSchema_ReturnsStructuredErrorCode(int schemaVersion)
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var rootPath = Path.Combine(
            Path.GetTempPath(),
            "metricbreak-project-tests",
            Guid.NewGuid().ToString("N"));

        Directory.CreateDirectory(Path.Combine(rootPath, ".metricbreak"));

        var manifestPath = Path.Combine(
            rootPath,
            ".metricbreak",
            "project.mbproj.json");

        try
        {
            await File.WriteAllTextAsync(
                manifestPath,
                $$"""
                {
                  "SchemaVersion": {{schemaVersion}},
                  "ProjectId": "00000000-0000-0000-0000-000000000001",
                  "ProjectName": "Unsupported",
                  "CreatedAtUtc": "2026-01-01T00:00:00+00:00",
                  "UpdatedAtUtc": "2026-01-01T00:00:00+00:00",
                  "Investigations": [],
                  "Recordings": []
                }
                """);

            using var response = await client.PostAsJsonAsync(
                "/api/projects/open",
                new { rootPath });

            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);

            using var json = await ReadJsonAsync(response);

            Assert.Equal(
                "UnsupportedManifestSchema",
                json.RootElement.GetProperty("errorCode").GetString());
        }
        finally
        {
            if (Directory.Exists(rootPath))
            {
                Directory.Delete(rootPath, recursive: true);
            }
        }
    }

    private static async Task<Guid> CreateSessionAsync(HttpClient client)
    {
        using var createSessionResponse = await client.PostAsync(
            "/api/sessions",
            CreateCsvUploadContent(_csvContent, "recording.csv"));

        Assert.Equal(HttpStatusCode.Created, createSessionResponse.StatusCode);

        using var json = await ReadJsonAsync(createSessionResponse);
        return json.RootElement.GetProperty("sessionId").GetGuid();
    }

    private static MultipartFormDataContent CreateImportContent(
        Guid projectId,
        Guid investigationId,
        string csv,
        string fileName)
    {
        var content = new MultipartFormDataContent();

        content.Add(
            new StringContent(projectId.ToString()),
            "projectId");

        content.Add(
            new StringContent(investigationId.ToString()),
            "investigationId");

        var fileContent = new ByteArrayContent(
            Encoding.UTF8.GetBytes(csv));

        fileContent.Headers.ContentType =
            new MediaTypeHeaderValue("text/csv");

        content.Add(fileContent, "file", fileName);

        return content;
    }

    private static MultipartFormDataContent CreateCsvUploadContent(
        string csv,
        string fileName)
    {
        var content = new MultipartFormDataContent();

        var fileContent = new ByteArrayContent(
            Encoding.UTF8.GetBytes(csv));

        fileContent.Headers.ContentType =
            new MediaTypeHeaderValue("text/csv");

        content.Add(fileContent, "file", fileName);

        return content;
    }

    private static async Task<JsonDocument> ReadJsonAsync(
        HttpResponseMessage response)
    {
        await using var stream =
            await response.Content.ReadAsStreamAsync();

        return await JsonDocument.ParseAsync(stream);
    }
}
