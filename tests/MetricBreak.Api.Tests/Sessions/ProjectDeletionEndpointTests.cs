using System.Net;
using System.Net.Http.Json;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class ProjectDeletionEndpointTests
{
    [Fact]
    public async Task DeletesOnlySelectedProjectStorage_PreservesOriginalsAndOtherProjects()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Directory.CreateTempSubdirectory("metricbreak-delete-project-").FullName;
        try
        {
            (await client.PutAsJsonAsync("/api/projects/location", new { folder = root })).EnsureSuccessStatusCode();
            var selectedRoot = Path.Combine(root, "Delete me");
            var siblingRoot = Path.Combine(root, "Keep me");
            var selected = await CreateProject(client, selectedRoot);
            var sibling = await CreateProject(client, siblingRoot);
            var original = Path.Combine(selectedRoot, "original.csv");
            await File.WriteAllTextAsync(original, "original data");
            using var upload = new MultipartFormDataContent();
            var csv = new ByteArrayContent(Encoding.UTF8.GetBytes(
                "Timestamp,Pressure\n2026-11-08T10:00:00Z,100\n2026-11-08T10:00:01Z,120\n"));
            csv.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
            upload.Add(csv, "file", "recording.csv");
            using var createdSession = await client.PostAsync("/api/sessions", upload);
            createdSession.EnsureSuccessStatusCode();
            using var sessionJson = JsonDocument.Parse(await createdSession.Content.ReadAsStringAsync());
            var sessionId = sessionJson.RootElement.GetProperty("sessionId").GetGuid();
            using var saved = await client.PostAsync($"/api/sessions/{sessionId}/export?projectId={selected}", null);
            saved.EnsureSuccessStatusCode();
            Assert.NotEmpty(Directory.EnumerateFiles(Path.Combine(selectedRoot, ".metricbreak", "investigations")));

            using var deleted = await Delete(client, selected, selectedRoot);
            Assert.Equal(HttpStatusCode.OK, deleted.StatusCode);
            using var json = JsonDocument.Parse(await deleted.Content.ReadAsStringAsync());
            Assert.True(json.RootElement.GetProperty("projectFolderRetained").GetBoolean());
            Assert.False(Directory.Exists(Path.Combine(selectedRoot, ".metricbreak")));
            Assert.Equal("original data", await File.ReadAllTextAsync(original));
            Assert.True(File.Exists(Path.Combine(siblingRoot, ".metricbreak", "project.mbproj.json")));

            // The immutable in-memory replay and shared recording catalog
            // have independent lifetimes. An explicit session close (or the
            // browser's context transition) releases the session.
            using var replay = await client.PostAsync($"/api/sessions/{sessionId}/step-forward", null);
            replay.EnsureSuccessStatusCode();
            using var staleSave = await client.PostAsync($"/api/sessions/{sessionId}/export?projectId={selected}", null);
            Assert.False(staleSave.IsSuccessStatusCode);
            Assert.False(Directory.Exists(Path.Combine(selectedRoot, ".metricbreak")));

            using var projects = await client.GetAsync("/api/projects/open");
            using var available = await client.GetAsync("/api/projects/available");
            foreach (var response in new[] { projects, available })
            {
                response.EnsureSuccessStatusCode();
                using var list = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
                Assert.Equal(sibling, Assert.Single(list.RootElement.EnumerateArray()).GetProperty("projectId").GetGuid());
            }
            using var repeated = await Delete(client, selected, selectedRoot);
            Assert.Equal(HttpStatusCode.NotFound, repeated.StatusCode);
            using var reopened = await client.PostAsJsonAsync("/api/projects/open", new { rootPath = selectedRoot });
            Assert.Equal(HttpStatusCode.NotFound, reopened.StatusCode);

            // The removed root must also be forgotten by the global reset.
            using var reset = await client.PostAsJsonAsync("/api/workspace/reset", new { confirmation = "DELETE" });
            Assert.Equal(HttpStatusCode.NoContent, reset.StatusCode);
            Assert.Equal("original data", await File.ReadAllTextAsync(original));
        }
        finally { Directory.Delete(root, recursive: true); }
    }

    [Fact]
    public async Task RequiresConfirmationAndMatchingLocation_ThenRemovesEmptyRoot()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Directory.CreateTempSubdirectory("metricbreak-delete-confirm-").FullName;
        try
        {
            var projectRoot = Path.Combine(root, "Project");
            var id = await CreateProject(client, projectRoot);
            using var wrongConfirmation = await Delete(client, id, projectRoot, "delete");
            Assert.Equal(HttpStatusCode.BadRequest, wrongConfirmation.StatusCode);
            using var wrongPath = await Delete(client, id, root);
            Assert.Equal(HttpStatusCode.Conflict, wrongPath.StatusCode);
            Assert.True(File.Exists(Path.Combine(projectRoot, ".metricbreak", "project.mbproj.json")));

            using var deletion = await Delete(client, id, projectRoot);
            Assert.Equal(HttpStatusCode.OK, deletion.StatusCode);
            Assert.False(Directory.Exists(projectRoot));
            var replacement = await CreateProject(client, projectRoot);
            Assert.NotEqual(id, replacement);
        }
        finally { Directory.Delete(root, recursive: true); }
    }

    [Fact]
    public async Task RejectsReplacedManifestWithoutDeletingAnything()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Directory.CreateTempSubdirectory("metricbreak-delete-stale-").FullName;
        try
        {
            var projectRoot = Path.Combine(root, "Project");
            var id = await CreateProject(client, projectRoot);
            var manifest = Path.Combine(projectRoot, ".metricbreak", "project.mbproj.json");
            var contents = await File.ReadAllTextAsync(manifest);
            var changed = contents.Replace(id.ToString(), Guid.NewGuid().ToString(), StringComparison.OrdinalIgnoreCase);
            Assert.NotEqual(contents, changed);
            await File.WriteAllTextAsync(manifest, changed);
            using var response = await Delete(client, id, projectRoot);
            Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
            Assert.Equal(changed, await File.ReadAllTextAsync(manifest));
        }
        finally { Directory.Delete(root, recursive: true); }
    }

    [Fact]
    public async Task RejectsLinkedStorageEntriesWithoutDeletingExternalFiles()
    {
        if (OperatingSystem.IsWindows()) return; // Creating symlinks on Windows may require elevated privileges.
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Directory.CreateTempSubdirectory("metricbreak-delete-link-").FullName;
        try
        {
            var projectRoot = Path.Combine(root, "Project");
            var id = await CreateProject(client, projectRoot);
            var external = Path.Combine(root, "keep.csv");
            await File.WriteAllTextAsync(external, "outside project");
            var link = Path.Combine(projectRoot, ".metricbreak", "recordings", "linked.csv");
            File.CreateSymbolicLink(link, external);
            using var response = await Delete(client, id, projectRoot);
            Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
            Assert.Equal("outside project", await File.ReadAllTextAsync(external));
            Assert.True(File.Exists(Path.Combine(projectRoot, ".metricbreak", "project.mbproj.json")));
        }
        finally { Directory.Delete(root, recursive: true); }
    }

    private static Task<HttpResponseMessage> Delete(HttpClient client, Guid id, string path, string confirmation = "DELETE") =>
        client.PostAsJsonAsync($"/api/projects/{id}/delete", new { confirmation, rootPath = path });

    private static async Task<Guid> CreateProject(HttpClient client, string rootPath)
    {
        using var response = await client.PostAsJsonAsync("/api/projects", new { projectName = Path.GetFileName(rootPath), rootPath });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("projectId").GetGuid();
    }
}
