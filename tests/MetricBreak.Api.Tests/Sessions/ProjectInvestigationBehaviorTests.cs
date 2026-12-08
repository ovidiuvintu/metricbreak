using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class ProjectInvestigationBehaviorTests
{
    private const string Csv = "Timestamp,Pressure,Rate\n2026-11-08T10:00:00Z,8500,40\n2026-11-08T10:00:00Z,8700,42\n2026-11-08T10:00:01Z,9500,45\n";

    [Fact]
    public async Task InvalidBookmarkSaveThenRetry_PreservesSingleProjectInvestigation()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var project = await TestProject.CreateAsync(client);
        using var created = await client.PostAsync("/api/sessions", Upload());
        created.EnsureSuccessStatusCode();
        using var session = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
        var sessionId = session.RootElement.GetProperty("sessionId").GetGuid();
        var investigationId = Guid.NewGuid();
        var bookmarkId = Guid.NewGuid();
        var url = $"/api/sessions/{sessionId}/export?projectId={project.Id}";
        using var failed = await client.PostAsJsonAsync(url, new
        {
            investigationId,
            bookmarks = new[] { new { bookmarkId, sampleSequence = 99L, timestampNanoseconds = 0L, title = "Invalid" } },
        });
        Assert.Equal(HttpStatusCode.BadRequest, failed.StatusCode);
        Assert.Contains("outside the recording", await failed.Content.ReadAsStringAsync(), StringComparison.OrdinalIgnoreCase);
        using var before = await client.GetFromJsonAsync<JsonDocument>($"/api/projects/{project.Id}/investigations");
        Assert.Empty(before!.RootElement.GetProperty("investigations").EnumerateArray());

        var save = new
        {
            investigationId,
            bookmarks = new[] { new { bookmarkId, sampleSequence = 1L, timestampNanoseconds = 10L, title = "Hit" } },
        };
        using var first = await client.PostAsJsonAsync(url, save);
        using var second = await client.PostAsJsonAsync(url, save);
        Assert.Equal(HttpStatusCode.Created, first.StatusCode);
        Assert.Equal(HttpStatusCode.Created, second.StatusCode);
        using var list = await client.GetFromJsonAsync<JsonDocument>($"/api/projects/{project.Id}/investigations");
        Assert.Single(list!.RootElement.GetProperty("investigations").EnumerateArray());
        using var bookmarks = await client.GetFromJsonAsync<JsonDocument>($"/api/investigations/{investigationId}/bookmarks?projectId={project.Id}");
        var bookmark = Assert.Single(bookmarks!.RootElement.GetProperty("bookmarks").EnumerateArray());
        Assert.Equal(bookmarkId, bookmark.GetProperty("bookmarkId").GetGuid());
        Assert.Equal("Hit", bookmark.GetProperty("title").GetString());
    }

    [Theory]
    [InlineData(1)]
    [InlineData(999)]
    public async Task UnsupportedInvestigationSchema_IsRejected(int schemaVersion)
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var project = await TestProject.CreateAsync(client);
        using var created = await client.PostAsync("/api/sessions", Upload());
        created.EnsureSuccessStatusCode();
        using var session = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
        var sessionId = session.RootElement.GetProperty("sessionId").GetGuid();
        using var export = await client.PostAsync($"/api/sessions/{sessionId}/export?projectId={project.Id}", null);
        export.EnsureSuccessStatusCode();
        using var exported = JsonDocument.Parse(await export.Content.ReadAsStringAsync());
        var id = exported.RootElement.GetProperty("investigationId").GetGuid();
        var path = exported.RootElement.GetProperty("filePath").GetString()!;
        var document = JsonNode.Parse(await File.ReadAllTextAsync(path))!;
        document["SchemaVersion"] = schemaVersion;
        await File.WriteAllTextAsync(path, document.ToJsonString());

        using var response = await client.GetAsync($"/api/investigations/{id}?projectId={project.Id}");
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("UnsupportedInvestigationSchema", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task MissingProjectArchive_DoesNotFallBackToCatalog()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var project = await TestProject.CreateAsync(client);
        using var created = await client.PostAsync("/api/sessions", Upload());
        created.EnsureSuccessStatusCode();
        using var session = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
        var sessionId = session.RootElement.GetProperty("sessionId").GetGuid();
        using var export = await client.PostAsync($"/api/sessions/{sessionId}/export?projectId={project.Id}", null);
        export.EnsureSuccessStatusCode();
        using var exported = JsonDocument.Parse(await export.Content.ReadAsStringAsync());
        var id = exported.RootElement.GetProperty("investigationId").GetGuid();
        var path = exported.RootElement.GetProperty("filePath").GetString()!;
        var metadataDirectory = Directory.GetParent(Path.GetDirectoryName(path)!)!.FullName;
        var archive = Assert.Single(Directory.GetFiles(Path.Combine(metadataDirectory, "recordings"), "*.csv"));
        File.Delete(archive);

        using var response = await client.PostAsync($"/api/investigations/{id}/open?projectId={project.Id}", null);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("Project recording file is missing", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task RecordingSampleWindow_ReadsArchivedSpanWithoutASession()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var created = await client.PostAsync("/api/sessions", Upload());
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        using var json = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
        var recordingId = json.RootElement.GetProperty("recordingId").GetGuid();
        using var response = await client.GetAsync($"/api/recordings/{recordingId}/samples?start=1&count=1");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var window = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var root = window.RootElement;
        Assert.Equal(recordingId, root.GetProperty("recordingId").GetGuid());
        Assert.Equal(1, root.GetProperty("count").GetInt32());
        Assert.Equal(3, root.GetProperty("totalSamples").GetInt64());
        var pressure = root.GetProperty("channels").EnumerateArray().Single(channel => channel.GetProperty("name").GetString() == "Pressure");
        var pressureId = pressure.GetProperty("channelId").GetString()!;
        var sample = root.GetProperty("samples")[0];
        Assert.Equal(1, sample.GetProperty("sequence").GetInt64());
        Assert.Equal(8700d, sample.GetProperty("channels").GetProperty(pressureId).GetDouble());
    }

    private static MultipartFormDataContent Upload()
    {
        var content = new MultipartFormDataContent();
        var file = new ByteArrayContent(Encoding.UTF8.GetBytes(Csv));
        file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        content.Add(file, "file", "recording.csv");
        return content;
    }
}
