using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class Stage1WorkspaceEndpointTests
{
    private const string _csvContent =
        "Timestamp,Pressure,Rate\n" +
        "2026-11-08T10:00:00Z,8500,40\n" +
        "2026-11-08T10:00:01Z,8700,42\n";

    [Fact]
    public async Task Import_RegistersRecording_AndReopenCreatesSession()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var sessionId = await CreateSessionAsync(client);

        using (var listResponse = await client.GetAsync("/api/recordings"))
        {
            Assert.Equal(HttpStatusCode.OK, listResponse.StatusCode);

            using var json = await ReadJsonAsync(listResponse);
            var recording = Assert.Single(
                json.RootElement.GetProperty("recordings").EnumerateArray());

            var recordingId = recording.GetProperty("recordingId").GetGuid();

            using var openResponse = await client.PostAsync(
                $"/api/recordings/{recordingId}/open",
                content: null);

            var openBody = await openResponse.Content.ReadAsStringAsync();
            Assert.True(
                openResponse.StatusCode == HttpStatusCode.Created,
                openBody);

            using var openJson = await ReadJsonAsync(openResponse);
            Assert.NotEqual(sessionId, openJson.RootElement.GetProperty("sessionId").GetGuid());
        }
    }

    [Fact]
    public async Task ReExport_PreservesBookmarks_AndUsesSameInvestigationId()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var project = await TestProject.CreateAsync(client);

        var sessionId = await CreateSessionAsync(client);

        Guid investigationId;

        using (var exportResponse = await client.PostAsJsonAsync(
                   $"/api/sessions/{sessionId}/export?projectId={project.Id}",
                   new { name = "Checkout drop" }))
        {
            Assert.Equal(HttpStatusCode.Created, exportResponse.StatusCode);

            using var json = await ReadJsonAsync(exportResponse);
            investigationId = json.RootElement.GetProperty("investigationId").GetGuid();
        }

        using (var createBookmark = await client.PostAsJsonAsync(
                   $"/api/investigations/{investigationId}/bookmarks?projectId={project.Id}",
                   new
                   {
                       sampleSequence = 1,
                       timestampNanoseconds = 1L,
                       title = "Anchor",
                   }))
        {
            Assert.Equal(HttpStatusCode.Created, createBookmark.StatusCode);
        }

        using (var reExport = await client.PostAsJsonAsync(
                   $"/api/sessions/{sessionId}/export?projectId={project.Id}",
                   new
                   {
                       investigationId,
                       name = "Checkout drop",
                       uiState = new
                       {
                           selectedChannelIds = new[] { "Pressure" },
                           rightAxisChannelIds = Array.Empty<string>(),
                       },
                   }))
        {
            Assert.Equal(HttpStatusCode.Created, reExport.StatusCode);

            using var json = await ReadJsonAsync(reExport);
            Assert.Equal(investigationId, json.RootElement.GetProperty("investigationId").GetGuid());
        }

        using var detail = await client.GetAsync($"/api/investigations/{investigationId}?projectId={project.Id}");
        using var detailJson = await ReadJsonAsync(detail);

        Assert.Equal(3, detailJson.RootElement.GetProperty("schemaVersion").GetInt32());
        Assert.Equal("Checkout drop", detailJson.RootElement
            .GetProperty("metadata")
            .GetProperty("name")
            .GetString());

        var bookmark = Assert.Single(
            detailJson.RootElement.GetProperty("bookmarks").EnumerateArray());

        Assert.Equal("Anchor", bookmark.GetProperty("title").GetString());
    }

    [Fact]
    public async Task RetryingTheSameSaveLeavesOneInvestigation()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var project = await TestProject.CreateAsync(client);

        var sessionId = await CreateSessionAsync(client);
        var investigationId = Guid.NewGuid();
        var firstBookmarkId = Guid.NewGuid();
        var secondBookmarkId = Guid.NewGuid();
        var save = new
        {
            investigationId,
            name = "Stage evidence",
            description = "Pressure left the treating range.",
            bookmarks = new object[]
            {
                new
                {
                    bookmarkId = firstBookmarkId,
                    sampleSequence = 0L,
                    timestampNanoseconds = 0L,
                    title = "Start",
                    annotation = "baseline",
                },
                new
                {
                    bookmarkId = secondBookmarkId,
                    sampleSequence = 1L,
                    timestampNanoseconds = 1_000_000_000L,
                    title = "Crossing",
                    annotation = "pressure rose",
                },
            },
            uiState = new
            {
                selectedChannelIds = new[] { "Pressure" },
                rightAxisChannelIds = new[] { "Rate" },
                chartViewport = new
                {
                    pageStart = 0,
                    dataZoomStartPercent = 10.0,
                    dataZoomEndPercent = 40.0,
                },
            },
        };

        for (var attempt = 0; attempt < 2; attempt++)
        {
            using var exportResponse = await client.PostAsJsonAsync(
                $"/api/sessions/{sessionId}/export?projectId={project.Id}",
                save);
            var body = await exportResponse.Content.ReadAsStringAsync();
            Assert.True(exportResponse.StatusCode == HttpStatusCode.Created, body);

            using var exportJson = JsonDocument.Parse(body);
            Assert.Equal(
                investigationId,
                exportJson.RootElement.GetProperty("investigationId").GetGuid());
        }

        using var detail = await client.GetAsync($"/api/investigations/{investigationId}?projectId={project.Id}");
        Assert.Equal(HttpStatusCode.OK, detail.StatusCode);
        using var detailJson = await ReadJsonAsync(detail);
        var root = detailJson.RootElement;

        Assert.Equal("Stage evidence", root.GetProperty("metadata").GetProperty("name").GetString());
        Assert.Equal(
            "Pressure left the treating range.",
            root.GetProperty("metadata").GetProperty("description").GetString());

        var bookmarks = root.GetProperty("bookmarks").EnumerateArray().ToArray();
        Assert.Equal(2, bookmarks.Length);
        Assert.Equal(
            new[] { firstBookmarkId, secondBookmarkId }.OrderBy(id => id).ToArray(),
            bookmarks.Select(bookmark => bookmark.GetProperty("bookmarkId").GetGuid()).OrderBy(id => id).ToArray());
        Assert.Equal("Crossing", bookmarks.Single(bookmark =>
            bookmark.GetProperty("bookmarkId").GetGuid() == secondBookmarkId)
            .GetProperty("title")
            .GetString());

        var viewport = root.GetProperty("uiState").GetProperty("chartViewport");
        Assert.Equal(0, viewport.GetProperty("pageStart").GetInt64());
        Assert.Equal(10.0, viewport.GetProperty("dataZoomStartPercent").GetDouble(), 3);
        Assert.Equal(40.0, viewport.GetProperty("dataZoomEndPercent").GetDouble(), 3);
    }

    [Fact]
    public async Task Export_PersistsChartViewportInUiState()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var project = await TestProject.CreateAsync(client);

        var sessionId = await CreateSessionAsync(client);

        using var exportResponse = await client.PostAsJsonAsync(
            $"/api/sessions/{sessionId}/export?projectId={project.Id}",
            new
            {
                name = "Viewport capture",
                uiState = new
                {
                    selectedChannelIds = new[] { "Pressure" },
                    rightAxisChannelIds = new[] { "Rate" },
                    chartViewport = new
                    {
                        pageStart = 0,
                        dataZoomStartPercent = 12.5,
                        dataZoomEndPercent = 88.0,
                    },
                },
            });

        Assert.Equal(HttpStatusCode.Created, exportResponse.StatusCode);

        using var exportJson = await ReadJsonAsync(exportResponse);
        var investigationId = exportJson.RootElement.GetProperty("investigationId").GetGuid();

        using var detail = await client.GetAsync($"/api/investigations/{investigationId}?projectId={project.Id}");
        using var detailJson = await ReadJsonAsync(detail);

        var viewport = detailJson.RootElement
            .GetProperty("uiState")
            .GetProperty("chartViewport");

        Assert.Equal(0, viewport.GetProperty("pageStart").GetInt64());
        Assert.Equal(12.5, viewport.GetProperty("dataZoomStartPercent").GetDouble(), 3);
        Assert.Equal(88.0, viewport.GetProperty("dataZoomEndPercent").GetDouble(), 3);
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
