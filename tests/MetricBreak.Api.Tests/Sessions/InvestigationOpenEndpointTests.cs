using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class InvestigationOpenEndpointTests
{
    private const string _csvContent =
        "Timestamp,Pressure,Rate\n" +
        "2026-11-08T10:00:00Z,8500,40\n" +
        "2026-11-08T10:00:01Z,8700,42\n" +
        "2026-11-08T10:00:02Z,9500,45\n";

    [Fact]
    public async Task ProjectIsRequiredForInvestigationOperations()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var id = Guid.NewGuid();
        var sessionId = await CreateSessionAsync(client);

        using var export = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/export", new { name = "No project" });
        Assert.Equal(HttpStatusCode.BadRequest, export.StatusCode);
        Assert.Contains("ProjectRequired", await export.Content.ReadAsStringAsync());

        foreach (var path in new[]
        {
            $"/api/investigations/{id}",
            $"/api/investigations/{id}/channel-overview",
            $"/api/investigations/{id}/samples?start=0&count=100",
            $"/api/investigations/{id}/bookmarks",
            $"/api/investigations/{id}/report.html",
            $"/api/investigations/{id}/bookmarks.xlsx",
            $"/api/investigations/{id}/channels.xlsx",
        })
        {
            using var response = await client.GetAsync(path);
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Contains("ProjectRequired", await response.Content.ReadAsStringAsync());
        }

        using var open = await client.PostAsync($"/api/investigations/{id}/open", null);
        using var delete = await client.DeleteAsync($"/api/investigations/{id}");
        using var bookmark = await client.PostAsJsonAsync($"/api/investigations/{id}/bookmarks", new { sampleSequence = 0, timestampNanoseconds = 0 });
        using var updateBookmark = await client.PutAsJsonAsync($"/api/investigations/{id}/bookmarks/{Guid.NewGuid()}", new { title = "test" });
        using var deleteBookmark = await client.DeleteAsync($"/api/investigations/{id}/bookmarks/{Guid.NewGuid()}");
        using var importContent = CreateCsvUploadContent(_csvContent, "recording.csv");
        importContent.Add(new StringContent(id.ToString()), "investigationId");
        using var import = await client.PostAsync("/api/sessions/import", importContent);
        using var list = await client.GetAsync("/api/investigations");
        using var move = await client.PostAsync($"/api/investigations/{id}/move-to-project?projectId={Guid.NewGuid()}", null);
        foreach (var response in new[] { open, delete, bookmark, updateBookmark, deleteBookmark, import })
        {
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Contains("ProjectRequired", await response.Content.ReadAsStringAsync());
        }
        Assert.Equal(HttpStatusCode.NotFound, list.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, move.StatusCode);
    }

    [Fact]
    public async Task ProjectChannelOverview_UsesArchivedRecording()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-preview-tests", Guid.NewGuid().ToString("N"));
        try
        {
            using var create = await client.PostAsJsonAsync("/api/projects", new { projectName = "Preview test", rootPath = root });
            Assert.Equal(HttpStatusCode.Created, create.StatusCode);
            using var project = await ReadJsonAsync(create);
            var projectId = project.RootElement.GetProperty("projectId").GetGuid();
            var sessionId = await CreateSessionAsync(client);
            using var export = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/export?projectId={projectId}", new { name = "Preview" });
            Assert.Equal(HttpStatusCode.Created, export.StatusCode);
            using var document = await ReadJsonAsync(export);
            var id = document.RootElement.GetProperty("investigationId").GetGuid();
            factory.ClearRecordingCatalog();
            using var preview = await client.GetAsync($"/api/investigations/{id}/channel-overview?projectId={projectId}&includeSamples=true");
            Assert.Equal(HttpStatusCode.OK, preview.StatusCode);
            using var json = await ReadJsonAsync(preview);
            Assert.Equal(3, json.RootElement.GetProperty("channels")[0].GetProperty("values").GetArrayLength());
            using var opened = await client.PostAsync($"/api/investigations/{id}/open?projectId={projectId}", null);
            Assert.Equal(HttpStatusCode.Created, opened.StatusCode);
            using var openedJson = await ReadJsonAsync(opened);
            var reopenedSessionId = openedJson.RootElement.GetProperty("sessionId").GetGuid();
            using var resave = await client.PostAsJsonAsync($"/api/sessions/{reopenedSessionId}/export?projectId={projectId}", new { investigationId = id });
            Assert.Equal(HttpStatusCode.Created, resave.StatusCode);
        }
        finally
        {
            if (Directory.Exists(root)) Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public async Task SourceSamples_ReadProjectArchiveWithoutChangingInvestigationOrActiveSession()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var project = await TestProject.CreateAsync(client);
        var sessionId = await CreateSessionAsync(client);
        using var export = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/export?projectId={project.Id}", new { name = "Source" });
        Assert.Equal(HttpStatusCode.Created, export.StatusCode);
        using var exported = await ReadJsonAsync(export);
        var id = exported.RootElement.GetProperty("investigationId").GetGuid();
        var before = await client.GetStringAsync($"/api/investigations/{id}?projectId={project.Id}");
        var sessionBefore = await client.GetStringAsync($"/api/sessions/{sessionId}");
        factory.ClearRecordingCatalog();
        var url = $"/api/investigations/{id}/samples?projectId={project.Id}";
        using var response = await client.GetAsync($"{url}&start=1&count=1");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = await ReadJsonAsync(response);
        Assert.Equal(3, json.RootElement.GetProperty("totalSamples").GetInt64());
        Assert.Equal(1, json.RootElement.GetProperty("start").GetInt64());
        var channels = json.RootElement.GetProperty("channels");
        Assert.Equal(new[] { "Pressure", "Rate" }, channels.EnumerateArray().Select(c => c.GetProperty("name").GetString()).ToArray());
        var sample = Assert.Single(json.RootElement.GetProperty("samples").EnumerateArray());
        Assert.Equal(1, sample.GetProperty("sequence").GetInt64());
        var pressureId = channels[0].GetProperty("channelId").GetString()!;
        Assert.Equal(8700, sample.GetProperty("channels").GetProperty(pressureId).GetDouble());
        Assert.Equal(before, await client.GetStringAsync($"/api/investigations/{id}?projectId={project.Id}"));
        Assert.Equal(sessionBefore, await client.GetStringAsync($"/api/sessions/{sessionId}"));
        foreach (var query in new[] { "start=-1&count=1", "start=0&count=0", "start=0&count=5001" })
        {
            using var invalid = await client.GetAsync($"{url}&{query}");
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        }
        using var beyond = await client.GetAsync($"{url}&start=3&count=100");
        Assert.Equal(HttpStatusCode.OK, beyond.StatusCode);
        using var empty = await ReadJsonAsync(beyond);
        Assert.Empty(empty.RootElement.GetProperty("samples").EnumerateArray());
    }

    [Fact]
    public async Task ChannelOverview_DoesNotOpenOrTouchSavedInvestigation()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var project = await TestProject.CreateAsync(client);
        var sessionId = await CreateSessionAsync(client);
        using var export = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/export?projectId={project.Id}", new { name = "Preview" });
        Assert.Equal(HttpStatusCode.Created, export.StatusCode);
        using var exported = await ReadJsonAsync(export);
        var investigationId = exported.RootElement.GetProperty("investigationId").GetGuid();
        var before = await client.GetStringAsync($"/api/investigations/{investigationId}?projectId={project.Id}");

        using var preview = await client.GetAsync($"/api/investigations/{investigationId}/channel-overview?projectId={project.Id}");
        Assert.Equal(HttpStatusCode.OK, preview.StatusCode);
        using var json = await ReadJsonAsync(preview);
        Assert.Equal(3, json.RootElement.GetProperty("totalSamples").GetInt64());
        Assert.Equal(2, json.RootElement.GetProperty("channels").GetArrayLength());
        Assert.Equal(before, await client.GetStringAsync($"/api/investigations/{investigationId}?projectId={project.Id}"));
        using var session = await client.GetAsync($"/api/sessions/{sessionId}");
        Assert.Equal(HttpStatusCode.OK, session.StatusCode);
    }

    [Fact]
    public async Task OpenInvestigation_RestoresSequenceFromCatalog()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var project = await TestProject.CreateAsync(client);

        var sessionId = await CreateSessionAsync(client);

        using (var seekResponse = await client.PostAsJsonAsync(
                   $"/api/sessions/{sessionId}/seek",
                   new { sequenceNumber = 2L }))
        {
            Assert.Equal(HttpStatusCode.OK, seekResponse.StatusCode);
        }

        Guid investigationId;

        using (var exportResponse = await client.PostAsJsonAsync(
                   $"/api/sessions/{sessionId}/export?projectId={project.Id}",
                   new { name = "Pressure sweep" }))
        {
            Assert.Equal(HttpStatusCode.Created, exportResponse.StatusCode);

            using var json = await ReadJsonAsync(exportResponse);
            investigationId = json.RootElement.GetProperty("investigationId").GetGuid();
        }

        using var openResponse = await client.PostAsync(
            $"/api/investigations/{investigationId}/open?projectId={project.Id}&closeSessionId={sessionId}",
            content: null);

        var openBody = await openResponse.Content.ReadAsStringAsync();
        Assert.True(
            openResponse.StatusCode == HttpStatusCode.Created,
            openBody);

        using var openJson = await ReadJsonAsync(openResponse);
        Assert.Equal(2, openJson.RootElement.GetProperty("sequenceNumber").GetInt64());

        var newSessionId = openJson.RootElement.GetProperty("sessionId").GetGuid();

        using var sessionState = await client.GetAsync($"/api/sessions/{newSessionId}");
        using var stateJson = await ReadJsonAsync(sessionState);
        Assert.Equal(
            2,
            stateJson.RootElement
                .GetProperty("currentSample")
                .GetProperty("sequence")
                .GetInt64());
    }

    [Fact]
    public async Task OpenInvestigation_UpdatesLastOpenedInProject()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var project = await TestProject.CreateAsync(client);

        var sessionId = await CreateSessionAsync(client);
        using var export = await client.PostAsJsonAsync(
            $"/api/sessions/{sessionId}/export?projectId={project.Id}",
            new { name = "Last-opened probe" });
        Assert.Equal(HttpStatusCode.Created, export.StatusCode);
        using var exported = await ReadJsonAsync(export);
        var investigationId = exported.RootElement.GetProperty("investigationId").GetGuid();
        var documentPath = $"/api/investigations/{investigationId}?projectId={project.Id}";
        using var before = await client.GetAsync(documentPath);
        using var beforeJson = await ReadJsonAsync(before);
        var lastOpenedBefore = beforeJson.RootElement.GetProperty("metadata").GetProperty("lastOpenedAtUtc").GetDateTimeOffset();

        using var openResponse = await client.PostAsync(
            $"/api/investigations/{investigationId}/open?projectId={project.Id}&closeSessionId={sessionId}",
            content: null);
        Assert.Equal(HttpStatusCode.Created, openResponse.StatusCode);

        using var after = await client.GetAsync(documentPath);
        using var afterJson = await ReadJsonAsync(after);
        var lastOpenedAfter = afterJson.RootElement.GetProperty("metadata").GetProperty("lastOpenedAtUtc").GetDateTimeOffset();
        Assert.True(lastOpenedAfter >= lastOpenedBefore);
    }

    [Fact]
    public async Task OpenInvestigation_RestoresBreakpointsOnNewSession()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var project = await TestProject.CreateAsync(client);

        var sessionId = await CreateSessionAsync(client);

        using (var channelResponse = await client.GetAsync(
                   $"/api/sessions/{sessionId}/channels"))
        {
            using var channels = await ReadJsonAsync(channelResponse);
            var channelId = channels.RootElement
                .EnumerateArray()
                .First()
                .GetProperty("channelId")
                .GetString();

            using var breakpointResponse = await client.PostAsJsonAsync(
                $"/api/sessions/{sessionId}/breakpoints",
                new
                {
                    channelId,
                    @operator = "GreaterThan",
                    threshold = 8600,
                });
            Assert.Equal(HttpStatusCode.Created, breakpointResponse.StatusCode);
        }

        Guid investigationId;

        using (var exportResponse = await client.PostAsJsonAsync(
                   $"/api/sessions/{sessionId}/export?projectId={project.Id}",
                   new { name = "Breakpoint carryover" }))
        {
            Assert.Equal(HttpStatusCode.Created, exportResponse.StatusCode);
            using var json = await ReadJsonAsync(exportResponse);
            investigationId = json.RootElement.GetProperty("investigationId").GetGuid();
        }

        using var openResponse = await client.PostAsync(
            $"/api/investigations/{investigationId}/open?projectId={project.Id}&closeSessionId={sessionId}",
            content: null);
        Assert.Equal(HttpStatusCode.Created, openResponse.StatusCode);

        using var openJson = await ReadJsonAsync(openResponse);
        var newSessionId = openJson.RootElement.GetProperty("sessionId").GetGuid();

        using var breakpointsResponse = await client.GetAsync(
            $"/api/sessions/{newSessionId}/breakpoints");
        using var breakpointsJson = await ReadJsonAsync(breakpointsResponse);

        Assert.Equal(
            1,
            breakpointsJson.RootElement
                .GetProperty("breakpoints")
                .GetArrayLength());
    }

    [Fact]
    public async Task OpenInvestigation_ReusesTheTimestampMappingFromImport()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var project = await TestProject.CreateAsync(client);

        const string csv =
            "time,Pressure\n" +
            "0,10\n" +
            "1,11\n";

        using var upload = CreateCsvUploadContent(csv, "elapsed.csv");
        upload.Add(new StringContent("0"), "timestampColumn");
        upload.Add(new StringContent("RelativeElapsedSeconds"), "timestampFormat");

        using var createSessionResponse = await client.PostAsync("/api/sessions", upload);
        var createBody = await createSessionResponse.Content.ReadAsStringAsync();
        Assert.True(createSessionResponse.StatusCode == HttpStatusCode.Created, createBody);

        using var created = JsonDocument.Parse(createBody);
        var sessionId = created.RootElement.GetProperty("sessionId").GetGuid();
        var recordingId = created.RootElement.GetProperty("recordingId").GetGuid();

        using (var state = await client.GetAsync($"/api/sessions/{sessionId}"))
        {
            using var json = await ReadJsonAsync(state);
            Assert.Equal("Elapsed", json.RootElement.GetProperty("timestampOrigin").GetString());
        }

        Guid investigationId;
        using (var exportResponse = await client.PostAsJsonAsync(
                   $"/api/sessions/{sessionId}/export?projectId={project.Id}",
                   new { name = "Elapsed mapping" }))
        {
            Assert.Equal(HttpStatusCode.Created, exportResponse.StatusCode);
            using var exported = await ReadJsonAsync(exportResponse);
            investigationId = exported.RootElement.GetProperty("investigationId").GetGuid();
        }

        using (var saved = await client.GetAsync($"/api/investigations/{investigationId}?projectId={project.Id}"))
        {
            using var json = await ReadJsonAsync(saved);
            var mapping = json.RootElement
                .GetProperty("recording")
                .GetProperty("timestampMapping");
            Assert.Equal(0, mapping.GetProperty("columnIndex").GetInt32());
            Assert.Equal("RelativeElapsedSeconds", mapping.GetProperty("format").GetString());
        }

        using var reopen = await client.PostAsync(
            $"/api/investigations/{investigationId}/open?projectId={project.Id}&closeSessionId={sessionId}",
            content: null);
        var reopenBody = await reopen.Content.ReadAsStringAsync();
        Assert.True(reopen.StatusCode == HttpStatusCode.Created, reopenBody);

        using var reopenJson = JsonDocument.Parse(reopenBody);
        var reopenedSessionId = reopenJson.RootElement.GetProperty("sessionId").GetGuid();
        using var reopenedState = await client.GetAsync($"/api/sessions/{reopenedSessionId}");
        using var reopenedJson = await ReadJsonAsync(reopenedState);
        Assert.Equal("Elapsed", reopenedJson.RootElement.GetProperty("timestampOrigin").GetString());

        using var catalogOpen = await client.PostAsync(
            $"/api/recordings/{recordingId}/open",
            content: null);
        var catalogBody = await catalogOpen.Content.ReadAsStringAsync();
        Assert.True(catalogOpen.StatusCode == HttpStatusCode.Created, catalogBody);
        using var catalogJson = JsonDocument.Parse(catalogBody);
        var catalogSessionId = catalogJson.RootElement.GetProperty("sessionId").GetGuid();
        using var catalogState = await client.GetAsync($"/api/sessions/{catalogSessionId}");
        using var catalogStateJson = await ReadJsonAsync(catalogState);
        Assert.Equal("Elapsed", catalogStateJson.RootElement.GetProperty("timestampOrigin").GetString());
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

    private static MultipartFormDataContent CreateCsvUploadContent(
        string csv,
        string fileName)
    {
        var content = new MultipartFormDataContent();
        var fileContent = new ByteArrayContent(Encoding.UTF8.GetBytes(csv));
        fileContent.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        content.Add(fileContent, "file", fileName);
        return content;
    }

    private static async Task<JsonDocument> ReadJsonAsync(
        HttpResponseMessage response)
    {
        await using var stream = await response.Content.ReadAsStreamAsync();
        return await JsonDocument.ParseAsync(stream);
    }
}
