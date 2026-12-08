using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using MetricBreak.Api.Recordings;
using MetricBreak.Api.Triage;
using MetricBreak.Api.Workspaces;
using Microsoft.Extensions.DependencyInjection;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class WorkspaceResetEndpointTests
{
    private const string _csv = "Timestamp,Pressure\n2026-11-08T10:00:00Z,100\n2026-11-08T10:00:01Z,120\n";

    [Fact]
    public async Task Reset_RequiresConfirmationAndDeletesAllKnownProjectData()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Directory.CreateTempSubdirectory("metricbreak-reset-").FullName;
        try
        {
            var openRoot = Path.Combine(root, "open-project");
            var closedRoot = Path.Combine(root, "closed-project");
            Directory.CreateDirectory(openRoot);
            var original = Path.Combine(openRoot, "original.csv");
            await File.WriteAllTextAsync(original, _csv);
            var openProject = await CreateProject(client, openRoot);
            var closedProject = await CreateProject(client, closedRoot);
            using var close = await client.PostAsync($"/api/projects/{closedProject}/close", null);
            Assert.Equal(HttpStatusCode.NoContent, close.StatusCode);

            var metadata = Path.Combine(openRoot, ".metricbreak");
            var userFile = Path.Combine(metadata, "investigations", "personal-notes.json");
            await File.WriteAllTextAsync(userFile, "Project data to remove.");
            using var upload = CsvUpload("original.csv");
            using var session = await client.PostAsync("/api/sessions", upload);
            session.EnsureSuccessStatusCode();
            var sessionId = await ReadId(session, "sessionId");
            using var project = await client.PostAsync($"/api/sessions/{sessionId}/export?projectId={openProject}", null);
            project.EnsureSuccessStatusCode();

            using var triageUpload = CsvUpload("triage.csv");
            using var scan = await client.PostAsync("/api/triage/scans/files", triageUpload);
            scan.EnsureSuccessStatusCode();
            var scanId = await ReadId(scan, "manifestId");
            var triage = factory.Services.GetRequiredService<TriageScanManifestStore>();
            Assert.True(triage.TryGetUpload(scanId, "triage.csv", out var triageArchive));

            var catalog = factory.Services.GetRequiredService<RecordingCatalogStore>();
            var workspace = factory.Services.GetRequiredService<ProjectWorkspaceStore>();
            var recording = Assert.Single(catalog.List());
            Assert.True(catalog.TryGet(recording.RecordingId, out var catalogEntry));
            var recordingArchive = catalog.GetArchiveFilePath(catalogEntry!);
            Assert.Single(workspace.GetOpenProjects());

            using var rejected = await client.PostAsJsonAsync("/api/workspace/reset", new { confirmation = "delete" });
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
            Assert.True(File.Exists(recordingArchive));
            Assert.Single(workspace.GetOpenProjects());

            using var reset = await client.PostAsJsonAsync("/api/workspace/reset", new { confirmation = "DELETE" });
            Assert.Equal(HttpStatusCode.NoContent, reset.StatusCode);
            Assert.Empty(catalog.List());
            Assert.Empty(workspace.GetOpenProjects());
            Assert.False(File.Exists(recordingArchive));
            Assert.False(File.Exists(triageArchive));
            Assert.False(Directory.Exists(openRoot));
            Assert.False(Directory.Exists(closedRoot));
            Assert.False(File.Exists(original));
            Assert.False(File.Exists(userFile));

            using var replay = await client.PostAsync($"/api/sessions/{sessionId}/step-forward", null);
            Assert.Equal(HttpStatusCode.NotFound, replay.StatusCode);
            using var repeat = await client.PostAsJsonAsync("/api/workspace/reset", new { confirmation = "DELETE" });
            Assert.Equal(HttpStatusCode.NoContent, repeat.StatusCode);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Reset_RemovesLegacyEmptyProjectFoldersAndAllowsRecreation(bool tracked)
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Directory.CreateTempSubdirectory("metricbreak-reset-legacy-").FullName;
        try
        {
            using var location = await client.PutAsJsonAsync("/api/projects/location", new { folder = root });
            Assert.Equal(HttpStatusCode.OK, location.StatusCode);
            var legacyRoot = Path.Combine(root, "Condition");
            if (tracked)
            {
                await CreateProject(client, legacyRoot);
                File.Delete(Path.Combine(legacyRoot, ".metricbreak", "project.mbproj.json"));
            }
            else
            {
                Directory.CreateDirectory(Path.Combine(legacyRoot, ".metricbreak", "investigations"));
                Directory.CreateDirectory(Path.Combine(legacyRoot, ".metricbreak", "recordings"));
            }
            var unrelated = Directory.CreateDirectory(Path.Combine(root, "unrelated")).FullName;
            var nonempty = Path.Combine(root, "nonempty");
            Directory.CreateDirectory(Path.Combine(nonempty, ".metricbreak", "investigations"));
            Directory.CreateDirectory(Path.Combine(nonempty, ".metricbreak", "recordings"));
            var original = Path.Combine(nonempty, ".metricbreak", "recordings", "original.csv");
            await File.WriteAllTextAsync(original, _csv);

            using var reset = await client.PostAsJsonAsync("/api/workspace/reset", new { confirmation = "DELETE" });
            Assert.Equal(HttpStatusCode.NoContent, reset.StatusCode);
            Assert.False(Directory.Exists(legacyRoot));
            Assert.True(Directory.Exists(unrelated));
            Assert.Equal(_csv, await File.ReadAllTextAsync(original));

            using var recreate = await client.PostAsJsonAsync("/api/projects", new { projectName = "Condition" });
            Assert.Equal(HttpStatusCode.Created, recreate.StatusCode);
            Assert.True(File.Exists(Path.Combine(legacyRoot, ".metricbreak", "project.mbproj.json")));
            using var repeat = await client.PostAsJsonAsync("/api/workspace/reset", new { confirmation = "DELETE" });
            Assert.Equal(HttpStatusCode.NoContent, repeat.StatusCode);
            Assert.False(Directory.Exists(legacyRoot));
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    private static async Task<Guid> CreateProject(HttpClient client, string rootPath)
    {
        using var response = await client.PostAsJsonAsync("/api/projects", new { projectName = Path.GetFileName(rootPath), rootPath });
        response.EnsureSuccessStatusCode();
        return await ReadId(response, "projectId");
    }

    private static async Task<Guid> ReadId(HttpResponseMessage response, string property)
    {
        using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return document.RootElement.GetProperty(property).GetGuid();
    }

    private static MultipartFormDataContent CsvUpload(string name)
    {
        var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(Encoding.UTF8.GetBytes(_csv));
        file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        form.Add(file, "file", name);
        return form;
    }
}
