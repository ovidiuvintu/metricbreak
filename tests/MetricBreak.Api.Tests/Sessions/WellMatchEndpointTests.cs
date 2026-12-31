using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using MetricBreak.Api.Workspaces;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class WellMatchEndpointTests
{
    private const string Csv = "Timestamp,Pressure\n2026-11-08T10:00:00Z,8500\n2026-11-08T10:00:01Z,8600\n";
    private const string Filename = "Pad_WrongWell_9912345678_Stg1_20261108_Frac_Complete.csv";

    [Fact]
    public async Task PreviewAndImportedLookup_FindClosedAndDiscoveredWellsWithoutChangingProjects()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-well-match", Guid.NewGuid().ToString("N"));
        try
        {
            var configured = Path.Combine(root, "configured");
            var knownRoot = Path.Combine(root, "outside");
            using var settings = await client.PutAsJsonAsync("/api/projects/location", new { folder = configured });
            settings.EnsureSuccessStatusCode();
            using var created = await client.PostAsJsonAsync("/api/projects",
                new { projectName = "Smith 12H", rootPath = knownRoot, apiUwi = "01-123-45678" });
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            using var project = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
            var knownId = project.RootElement.GetProperty("projectId").GetGuid();
            using var closed = await client.PostAsync($"/api/projects/{knownId}/close", null);
            Assert.Equal(HttpStatusCode.NoContent, closed.StatusCode);

            // A valid project in the configured directory that this API has never opened.
            var otherStore = new ProjectWorkspaceStore(Path.Combine(root, "external-state", "workspace.json"));
            var discoveredRoot = Path.Combine(configured, "Jones");
            Assert.True(otherStore.TryCreateProject("Jones 4H", discoveredRoot, out var discovered, out _, "9912345678"));
            var knownManifest = Path.Combine(knownRoot, ".metricbreak", "project.mbproj.json");
            var discoveredManifest = Path.Combine(discoveredRoot, ".metricbreak", "project.mbproj.json");
            var knownBytes = File.ReadAllBytes(knownManifest);
            var discoveredBytes = File.ReadAllBytes(discoveredManifest);

            using var form = Upload("Well_Name,Smith 12H\nWell_API,0112345678\n");
            using var previewResponse = await client.PostAsync("/api/sessions/timestamp-preview", form);
            Assert.Equal(HttpStatusCode.OK, previewResponse.StatusCode);
            using var preview = JsonDocument.Parse(await previewResponse.Content.ReadAsStringAsync());
            var wellMatch = preview.RootElement.GetProperty("wellMatch").Deserialize<WellMatchResult>(new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
            Assert.Equal("Matched", wellMatch.Status);
            Assert.Equal(knownId, wellMatch.SuggestedWell!.ProjectId);
            Assert.Single(wellMatch.Candidates);

            using var discoveredForm = Upload("Well_API,9912345678\n");
            using var discoveredResponse = await client.PostAsync("/api/sessions/timestamp-preview", discoveredForm);
            discoveredResponse.EnsureSuccessStatusCode();
            using var discoveredJson = JsonDocument.Parse(await discoveredResponse.Content.ReadAsStringAsync());
            var discoveredMatch = discoveredJson.RootElement.GetProperty("wellMatch");
            Assert.Equal("Matched", discoveredMatch.GetProperty("status").GetString());
            Assert.Equal(discovered!.ProjectId, discoveredMatch.GetProperty("suggestedWell").GetProperty("projectId").GetGuid());

            using var upload = Upload("Well_Name,Smith 12H\nWell_API,0112345678\n");
            using var import = await client.PostAsync("/api/sessions", upload);
            Assert.Equal(HttpStatusCode.Created, import.StatusCode);
            using var imported = JsonDocument.Parse(await import.Content.ReadAsStringAsync());
            var recordingId = imported.RootElement.GetProperty("recordingId").GetGuid();
            var afterImport = await client.GetFromJsonAsync<WellMatchResult>($"/api/recordings/{recordingId}/well-match");
            Assert.NotNull(afterImport);
            Assert.Equal(wellMatch.Status, afterImport!.Status);
            Assert.Equal(wellMatch.SuggestedWell, afterImport.SuggestedWell);
            Assert.Equal(wellMatch.Candidates.ToArray(), afterImport.Candidates.ToArray());
            using var notFound = await client.GetAsync($"/api/recordings/{Guid.NewGuid()}/well-match");
            Assert.Equal(HttpStatusCode.NotFound, notFound.StatusCode);

            using var open = await client.GetFromJsonAsync<JsonDocument>("/api/projects/open");
            Assert.Empty(open!.RootElement.EnumerateArray());
            Assert.Equal(knownBytes, File.ReadAllBytes(knownManifest));
            Assert.Equal(discoveredBytes, File.ReadAllBytes(discoveredManifest));
        }
        finally { if (Directory.Exists(root)) Directory.Delete(root, recursive: true); }
    }

    [Fact]
    public async Task UnreadableCatalogDoesNotBlockGenericCsvPreviewOrSuggestCreatingADuplicate()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-unreadable-well-match", Guid.NewGuid().ToString("N"));
        try
        {
            var corrupt = Path.Combine(root, "broken", ".metricbreak");
            Directory.CreateDirectory(corrupt);
            File.WriteAllText(Path.Combine(corrupt, "project.mbproj.json"), "not json");
            using var settings = await client.PutAsJsonAsync("/api/projects/location", new { folder = root });
            settings.EnsureSuccessStatusCode();

            using var form = Upload("Well_API,0112345678\n");
            using var response = await client.PostAsync("/api/sessions/timestamp-preview", form);
            response.EnsureSuccessStatusCode();
            using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var result = json.RootElement.GetProperty("wellMatch");
            Assert.Equal("Unavailable", result.GetProperty("status").GetString());
            Assert.Equal("WellCatalogUnavailable", Assert.Single(result.GetProperty("issues").EnumerateArray()).GetProperty("code").GetString());

            using var generic = Upload("");
            using var genericResponse = await client.PostAsync("/api/sessions/timestamp-preview", generic);
            genericResponse.EnsureSuccessStatusCode();
            using var genericJson = JsonDocument.Parse(await genericResponse.Content.ReadAsStringAsync());
            Assert.Equal("Unassigned", genericJson.RootElement.GetProperty("wellMatch").GetProperty("status").GetString());
            Assert.Contains(genericJson.RootElement.GetProperty("metadata").EnumerateArray(),
                item => item.GetProperty("source").GetString() == "filename");
        }
        finally { if (Directory.Exists(root)) Directory.Delete(root, recursive: true); }
    }

    private static MultipartFormDataContent Upload(string preamble)
    {
        var form = new MultipartFormDataContent();
        form.Add(new StringContent(preamble.Length == 0 ? Csv : preamble + "\n" + Csv), "file", Filename);
        return form;
    }
}
