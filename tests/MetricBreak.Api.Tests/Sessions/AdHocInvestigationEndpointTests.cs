using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using MetricBreak.Api.Sessions;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class AdHocInvestigationEndpointTests
{
    private const string _csvContent =
        "Timestamp,Pressure,Rate\n" +
        "2026-11-08T10:00:00Z,8500,40\n" +
        "2026-11-08T10:00:01Z,8700,42\n" +
        "2026-11-08T10:00:02Z,9500,45\n";

    [Fact]
    public async Task SaveWithoutProject_PreservesBreakpointsBookmarksNotesPositionAndChannels()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var sessionId = await CreateSessionAsync(client);

        string pressureId;
        using (var channelsResponse = await client.GetAsync($"/api/sessions/{sessionId}/channels"))
        {
            Assert.Equal(HttpStatusCode.OK, channelsResponse.StatusCode);
            using var channels = await ReadJsonAsync(channelsResponse);
            var pressure = channels.RootElement.EnumerateArray()
                .First(channel => channel.GetProperty("name").GetString() == "Pressure");
            pressureId = pressure.GetProperty("channelId").GetString()!;
        }

        using (var breakpoint = await client.PostAsJsonAsync(
            $"/api/sessions/{sessionId}/breakpoints",
            new { channelId = pressureId, @operator = "GreaterThan", threshold = 8600 }))
        {
            Assert.Equal(HttpStatusCode.Created, breakpoint.StatusCode);
        }

        using (var seek = await client.PostAsJsonAsync(
            $"/api/sessions/{sessionId}/seek",
            new { sequenceNumber = 2 }))
        {
            Assert.Equal(HttpStatusCode.OK, seek.StatusCode);
        }

        var bookmarkId = Guid.NewGuid();
        Guid investigationId;
        using (var export = await client.PostAsJsonAsync(
            $"/api/sessions/{sessionId}/export",
            new
            {
                name = "Ad hoc pressure",
                description = "Pressure rose before the last sample.",
                uiState = new
                {
                    selectedChannelIds = new[] { pressureId },
                    rightAxisChannelIds = Array.Empty<string>(),
                    selectedChannelNames = new[] { "Pressure" },
                    rightAxisChannelNames = Array.Empty<string>(),
                },
                bookmarks = new[]
                {
                    new
                    {
                        bookmarkId,
                        sampleSequence = 2,
                        timestampNanoseconds = 0,
                        title = "Peak pressure",
                        annotation = "9500 psi",
                    },
                },
            }))
        {
            Assert.Equal(HttpStatusCode.Created, export.StatusCode);
            using var exported = await ReadJsonAsync(export);
            investigationId = exported.RootElement.GetProperty("investigationId").GetGuid();
        }

        using (var list = await client.GetAsync("/api/investigations"))
        {
            Assert.Equal(HttpStatusCode.OK, list.StatusCode);
            using var json = await ReadJsonAsync(list);
            var item = Assert.Single(json.RootElement.GetProperty("investigations").EnumerateArray());
            Assert.Equal(investigationId, item.GetProperty("investigationId").GetGuid());
            Assert.Equal("recording", item.GetProperty("recordingName").GetString());
        }

        using var documentResponse = await client.GetAsync($"/api/investigations/{investigationId}");
        Assert.Equal(HttpStatusCode.OK, documentResponse.StatusCode);
        using var document = await ReadJsonAsync(documentResponse);
        var root = document.RootElement;
        Assert.Equal("Pressure rose before the last sample.", root.GetProperty("metadata").GetProperty("description").GetString());
        Assert.Equal(2, root.GetProperty("session").GetProperty("sequenceNumber").GetInt64());
        Assert.Equal(pressureId, root.GetProperty("uiState").GetProperty("selectedChannelIds")[0].GetString());
        Assert.Equal("Pressure", root.GetProperty("uiState").GetProperty("selectedChannelNames")[0].GetString());
        var savedBreakpoint = Assert.Single(root.GetProperty("breakpoints").EnumerateArray());
        Assert.Equal("Pressure", savedBreakpoint.GetProperty("channelName").GetString());
        Assert.Equal("GreaterThan", savedBreakpoint.GetProperty("operator").GetString());
        Assert.Equal(8600, savedBreakpoint.GetProperty("threshold").GetDouble());
        var bookmark = Assert.Single(root.GetProperty("bookmarks").EnumerateArray());
        Assert.Equal(bookmarkId, bookmark.GetProperty("bookmarkId").GetGuid());
        Assert.Equal(2, bookmark.GetProperty("sampleSequence").GetInt64());
        Assert.Equal("Peak pressure", bookmark.GetProperty("title").GetString());
        Assert.Equal("9500 psi", bookmark.GetProperty("annotation").GetString());

        using var closed = await client.DeleteAsync($"/api/sessions/{sessionId}");
        Assert.Equal(HttpStatusCode.NoContent, closed.StatusCode);
        using var staleExport = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/export", new { name = "too late" });
        Assert.Equal(HttpStatusCode.NotFound, staleExport.StatusCode);
        using var staleSession = await client.GetAsync($"/api/sessions/{sessionId}");
        Assert.Equal(HttpStatusCode.NotFound, staleSession.StatusCode);

        using var reopen = await client.PostAsync($"/api/investigations/{investigationId}/open", null);
        Assert.Equal(HttpStatusCode.Created, reopen.StatusCode);
        using var reopened = await ReadJsonAsync(reopen);
        var newSessionId = reopened.RootElement.GetProperty("sessionId").GetGuid();
        Assert.NotEqual(sessionId, newSessionId);
        Assert.Equal(2, reopened.RootElement.GetProperty("sequenceNumber").GetInt64());
        using var stillGone = await client.GetAsync($"/api/sessions/{sessionId}");
        Assert.Equal(HttpStatusCode.NotFound, stillGone.StatusCode);

        using var restoredBreakpoints = await client.GetAsync($"/api/sessions/{newSessionId}/breakpoints");
        using var restoredJson = await ReadJsonAsync(restoredBreakpoints);
        Assert.Equal(1, restoredJson.RootElement.GetProperty("breakpoints").GetArrayLength());
    }

    [Fact]
    public async Task FailedOpenMetadataSave_ReleasesCandidateAndKeepsPreviousSession()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var sessionId = await CreateSessionAsync(client);
        using var export = await client.PostAsJsonAsync(
            $"/api/sessions/{sessionId}/export",
            new { name = "Keep original" });
        Assert.True(export.IsSuccessStatusCode);
        using var document = await ReadJsonAsync(export);
        var investigationId = document.RootElement.GetProperty("investigationId").GetGuid();
        var before = factory.SessionManager.ActiveSessionCount;
        factory.Investigations.FailNextSave();

        using var failed = await client.PostAsync(
            $"/api/investigations/{investigationId}/open?closeSessionId={sessionId}", null);
        Assert.Equal(HttpStatusCode.BadRequest, failed.StatusCode);
        Assert.Equal(before, factory.SessionManager.ActiveSessionCount);
        Assert.True(factory.SessionManager.TryGetSnapshot(sessionId, out _));

        using var reopened = await client.PostAsync(
            $"/api/investigations/{investigationId}/open?closeSessionId={sessionId}", null);
        Assert.Equal(HttpStatusCode.Created, reopened.StatusCode);
        Assert.False(factory.SessionManager.TryGetSnapshot(sessionId, out _));
        Assert.Equal(before, factory.SessionManager.ActiveSessionCount);
    }

    [Fact]
    public async Task FailedSave_DoesNotPublishTheInvestigation()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var sessionId = await CreateSessionAsync(client);
        factory.Investigations.FailNextSave();

        using var failed = await client.PostAsJsonAsync(
            $"/api/sessions/{sessionId}/export",
            new { name = "Unpublished", description = "Should not be listed." });
        Assert.Equal(HttpStatusCode.BadRequest, failed.StatusCode);
        Assert.Contains("InvestigationIndexWriteFailed", await failed.Content.ReadAsStringAsync());

        using var list = await client.GetAsync("/api/investigations");
        using var listed = await ReadJsonAsync(list);
        Assert.Equal(0, listed.RootElement.GetProperty("investigations").GetArrayLength());

        using var retry = await client.PostAsJsonAsync(
            $"/api/sessions/{sessionId}/export",
            new { name = "Published" });
        Assert.Equal(HttpStatusCode.Created, retry.StatusCode);
        using var after = await client.GetAsync("/api/investigations");
        using var afterJson = await ReadJsonAsync(after);
        Assert.Equal(1, afterJson.RootElement.GetProperty("investigations").GetArrayLength());
    }

    [Fact]
    public async Task SaveWithoutProject_ThenSaveIntoProject_MovesTheInvestigation()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var sessionId = await CreateSessionAsync(client);
        var bookmarkId = Guid.NewGuid();

        Guid investigationId;
        using (var export = await client.PostAsJsonAsync(
            $"/api/sessions/{sessionId}/export",
            new
            {
                name = "Ad hoc pressure",
                description = "Keep these notes.",
                bookmarks = new[]
                {
                    new { bookmarkId, sampleSequence = 2L, timestampNanoseconds = 0L, title = "Peak" },
                },
            }))
        {
            Assert.Equal(HttpStatusCode.Created, export.StatusCode);
            using var exported = await ReadJsonAsync(export);
            investigationId = exported.RootElement.GetProperty("investigationId").GetGuid();
        }

        using var project = await TestProject.CreateAsync(client);
        using (var moved = await client.PostAsJsonAsync(
            $"/api/sessions/{sessionId}/export?projectId={project.Id}",
            new { investigationId, name = "Ad hoc pressure" }))
        {
            Assert.Equal(HttpStatusCode.Created, moved.StatusCode);
        }

        using (var workspaceList = await client.GetAsync("/api/investigations"))
        {
            using var listed = await ReadJsonAsync(workspaceList);
            Assert.Equal(0, listed.RootElement.GetProperty("investigations").GetArrayLength());
        }

        using (var projectList = await client.GetFromJsonAsync<JsonDocument>($"/api/projects/{project.Id}/investigations"))
        {
            var item = Assert.Single(projectList!.RootElement.GetProperty("investigations").EnumerateArray());
            Assert.Equal(investigationId, item.GetProperty("investigationId").GetGuid());
        }

        using var missingWorkspace = await client.GetAsync($"/api/investigations/{investigationId}");
        Assert.Equal(HttpStatusCode.NotFound, missingWorkspace.StatusCode);

        using var documentResponse = await client.GetAsync($"/api/investigations/{investigationId}?projectId={project.Id}");
        Assert.Equal(HttpStatusCode.OK, documentResponse.StatusCode);
        using var document = await ReadJsonAsync(documentResponse);
        Assert.Equal("Keep these notes.", document.RootElement.GetProperty("metadata").GetProperty("description").GetString());
        var bookmark = Assert.Single(document.RootElement.GetProperty("bookmarks").EnumerateArray());
        Assert.Equal(bookmarkId, bookmark.GetProperty("bookmarkId").GetGuid());
        Assert.Equal("Peak", bookmark.GetProperty("title").GetString());

        using var reopen = await client.PostAsync($"/api/investigations/{investigationId}/open?projectId={project.Id}", null);
        Assert.Equal(HttpStatusCode.Created, reopen.StatusCode);
    }

    [Fact]
    public async Task Open_ClosesThePreviousSession()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var sessionId = await CreateSessionAsync(client);
        using var export = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/export", new { name = "Replace session" });
        Assert.Equal(HttpStatusCode.Created, export.StatusCode);
        using var exported = await ReadJsonAsync(export);
        var investigationId = exported.RootElement.GetProperty("investigationId").GetGuid();

        using var reopen = await client.PostAsync(
            $"/api/investigations/{investigationId}/open?closeSessionId={sessionId}",
            null);
        Assert.Equal(HttpStatusCode.Created, reopen.StatusCode);
        using var closed = await client.GetAsync($"/api/sessions/{sessionId}");
        Assert.Equal(HttpStatusCode.NotFound, closed.StatusCode);
    }

    [Fact]
    public async Task TemporaryRecording_IsRemovedAfterUseCancellationAndFailure()
    {
        var parent = Path.Combine(Path.GetTempPath(), "metricbreak-temp-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(parent);
        try
        {
            string? usedDirectory = null;
            var value = await CsvSessionImportService.UseTemporaryCsvAsync(
                new MemoryStream(Encoding.UTF8.GetBytes("a,b\n1,2\n")),
                "recording.csv",
                path =>
                {
                    usedDirectory = Path.GetDirectoryName(path);
                    Assert.True(File.Exists(path));
                    return Task.FromResult(7);
                },
                CancellationToken.None,
                parent);
            Assert.Equal(7, value);
            Assert.NotNull(usedDirectory);
            Assert.False(Directory.Exists(usedDirectory));

            using var cancelled = new CancellationTokenSource();
            cancelled.Cancel();
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
                CsvSessionImportService.UseTemporaryCsvAsync(
                    new MemoryStream(Encoding.UTF8.GetBytes("a,b\n1,2\n")),
                    "recording.csv",
                    _ => Task.FromResult(0),
                    cancelled.Token,
                    parent));

            await Assert.ThrowsAsync<InvalidOperationException>(() =>
                CsvSessionImportService.UseTemporaryCsvAsync<int>(
                    new MemoryStream(Encoding.UTF8.GetBytes("a,b\n1,2\n")),
                    "recording.csv",
                    _ => Task.FromException<int>(new InvalidOperationException("import failed")),
                    CancellationToken.None,
                    parent));

            Assert.Empty(Directory.GetDirectories(parent));
            Assert.Empty(Directory.GetFiles(parent));
        }
        finally
        {
            if (Directory.Exists(parent))
                Directory.Delete(parent, recursive: true);
        }
    }

    private static async Task<Guid> CreateSessionAsync(HttpClient client)
    {
        using var response = await client.PostAsync("/api/sessions", CreateCsvUploadContent(_csvContent, "recording.csv"));
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == HttpStatusCode.Created, body);
        using var json = JsonDocument.Parse(body);
        return json.RootElement.GetProperty("sessionId").GetGuid();
    }

    private static MultipartFormDataContent CreateCsvUploadContent(string csv, string fileName)
    {
        var content = new MultipartFormDataContent();
        var fileContent = new ByteArrayContent(Encoding.UTF8.GetBytes(csv));
        fileContent.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        content.Add(fileContent, "file", fileName);
        return content;
    }

    private static async Task<JsonDocument> ReadJsonAsync(HttpResponseMessage response)
    {
        await using var stream = await response.Content.ReadAsStreamAsync();
        return await JsonDocument.ParseAsync(stream);
    }
}
