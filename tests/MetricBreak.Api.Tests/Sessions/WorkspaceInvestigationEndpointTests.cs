using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class WorkspaceInvestigationEndpointTests
{
    private const string _csvContent =
        "Timestamp,Pressure,Rate\n" +
        "2026-11-08T10:00:00Z,8500,40\n" +
        "2026-11-08T10:00:00Z,8700,42\n" +
        "2026-11-08T10:00:01Z,9500,45\n";

    [Fact]
    public async Task ExportWithoutProject_ListsAndBookmarksPersist()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var sessionId = await CreateSessionAsync(client);

        Guid investigationId;

        using (var exportResponse = await client.PostAsync(
                   $"/api/sessions/{sessionId}/export",
                   content: null))
        {
            Assert.Equal(HttpStatusCode.Created, exportResponse.StatusCode);

            using var json = await ReadJsonAsync(exportResponse);
            investigationId = json.RootElement.GetProperty("investigationId").GetGuid();
        }

        using (var listResponse = await client.GetAsync("/api/investigations"))
        {
            Assert.Equal(HttpStatusCode.OK, listResponse.StatusCode);

            using var json = await ReadJsonAsync(listResponse);
            var items = json.RootElement
                .GetProperty("investigations")
                .EnumerateArray()
                .ToArray();

            var match = items.Single(
                item => item.GetProperty("investigationId").GetGuid() == investigationId);
            Assert.Equal("recording", match.GetProperty("recordingName").GetString());
        }

        using (var createBookmark = await client.PostAsJsonAsync(
                   $"/api/investigations/{investigationId}/bookmarks",
                   new
                   {
                       sampleSequence = 1,
                       timestampNanoseconds = 42L,
                       title = "Second duplicate-timestamp row",
                   }))
        {
            Assert.Equal(HttpStatusCode.Created, createBookmark.StatusCode);
        }

        using var listBookmarks = await client.GetAsync(
            $"/api/investigations/{investigationId}/bookmarks");

        using (var bookmarkJson = await ReadJsonAsync(listBookmarks))
        {
            var bookmark = Assert.Single(
                bookmarkJson.RootElement.GetProperty("bookmarks").EnumerateArray());

            Assert.Equal(1, bookmark.GetProperty("sampleSequence").GetInt64());
            Assert.Equal(
                "Second duplicate-timestamp row",
                bookmark.GetProperty("title").GetString());
        }
    }

    [Fact]
    public async Task ListWorkspaceInvestigations_FiltersByRecordingName()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var sessionA = await CreateSessionAsync(client, _csvContent, "alpha.csv");
        var sessionB = await CreateSessionAsync(client, _csvContent, "beta.csv");

        using (var exportA = await client.PostAsync(
                   $"/api/sessions/{sessionA}/export",
                   content: null))
        {
            Assert.Equal(HttpStatusCode.Created, exportA.StatusCode);
        }

        using (var exportB = await client.PostAsync(
                   $"/api/sessions/{sessionB}/export",
                   content: null))
        {
            Assert.Equal(HttpStatusCode.Created, exportB.StatusCode);
        }

        using var filtered = await client.GetAsync(
            "/api/investigations?recordingName=beta");

        using var json = await ReadJsonAsync(filtered);
        var items = json.RootElement
            .GetProperty("investigations")
            .EnumerateArray()
            .ToArray();

        var match = Assert.Single(items);
        Assert.Equal("beta", match.GetProperty("recordingName").GetString());
    }

    [Fact]
    public async Task DeleteWorkspaceInvestigation_RemovesFromList()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        var sessionId = await CreateSessionAsync(client);

        Guid investigationId;

        using (var exportResponse = await client.PostAsync(
                   $"/api/sessions/{sessionId}/export",
                   content: null))
        {
            Assert.Equal(HttpStatusCode.Created, exportResponse.StatusCode);
            using var json = await ReadJsonAsync(exportResponse);
            investigationId = json.RootElement.GetProperty("investigationId").GetGuid();
        }

        using var deleteResponse = await client.DeleteAsync(
            $"/api/investigations/{investigationId}");
        Assert.Equal(HttpStatusCode.NoContent, deleteResponse.StatusCode);

        using var list = await client.GetAsync("/api/investigations");
        using var listJson = await ReadJsonAsync(list);
        Assert.DoesNotContain(
            listJson.RootElement.GetProperty("investigations").EnumerateArray(),
            item => item.GetProperty("investigationId").GetGuid() == investigationId);
    }

    [Fact]
    public async Task ExportWithBookmarks_FailedSaveThenRetry_WritesOneInvestigation()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var sessionId = await CreateSessionAsync(client);

        var investigationId = Guid.NewGuid();
        var firstBookmarkId = Guid.NewGuid();
        var secondBookmarkId = Guid.NewGuid();

        var invalid = new
        {
            investigationId,
            name = "Pressure crossings",
            bookmarks = new object[]
            {
                Bookmark(firstBookmarkId, 1, "Hit"),
                Bookmark(secondBookmarkId, 99, "Out of range"),
            },
        };

        using (var failed = await client.PostAsJsonAsync(
                   $"/api/sessions/{sessionId}/export",
                   invalid))
        {
            Assert.Equal(HttpStatusCode.BadRequest, failed.StatusCode);
            var body = await failed.Content.ReadAsStringAsync();
            Assert.Contains("outside the recording", body, StringComparison.OrdinalIgnoreCase);
        }

        Assert.Empty(await ListInvestigationIdsAsync(client, investigationId));

        var intended = new
        {
            investigationId,
            name = "Pressure crossings",
            bookmarks = new object[]
            {
                Bookmark(firstBookmarkId, 1, "Hit"),
                Bookmark(secondBookmarkId, 2, "Later"),
            },
        };

        await ExportAndAssertCreatedAsync(client, sessionId, intended, investigationId);
        await ExportAndAssertCreatedAsync(client, sessionId, intended, investigationId);

        var savedIds = await ListInvestigationIdsAsync(client, investigationId);
        Assert.Single(savedIds);

        await AssertBookmarksAsync(
            client,
            investigationId,
            (firstBookmarkId, 1, "Hit"),
            (secondBookmarkId, 2, "Later"));

        using (var renamed = await client.PostAsJsonAsync(
                   $"/api/sessions/{sessionId}/export",
                   new { investigationId, name = "Pressure crossings" }))
        {
            Assert.Equal(HttpStatusCode.Created, renamed.StatusCode);
        }

        await AssertBookmarksAsync(
            client,
            investigationId,
            (firstBookmarkId, 1, "Hit"),
            (secondBookmarkId, 2, "Later"));

        var corrected = new
        {
            investigationId,
            name = "Pressure crossings",
            bookmarks = new object[]
            {
                Bookmark(firstBookmarkId, 1, "Kept"),
            },
        };

        await ExportAndAssertCreatedAsync(client, sessionId, corrected, investigationId);
        await ExportAndAssertCreatedAsync(client, sessionId, corrected, investigationId);

        Assert.Single(await ListInvestigationIdsAsync(client, investigationId));
        await AssertBookmarksAsync(
            client,
            investigationId,
            (firstBookmarkId, 1, "Kept"));
    }

    private static object Bookmark(Guid bookmarkId, long sampleSequence, string title) =>
        new
        {
            bookmarkId,
            sampleSequence,
            timestampNanoseconds = sampleSequence * 10,
            title,
        };

    private static async Task ExportAndAssertCreatedAsync(
        HttpClient client,
        Guid sessionId,
        object body,
        Guid investigationId)
    {
        using var response = await client.PostAsJsonAsync(
            $"/api/sessions/{sessionId}/export",
            body);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = await ReadJsonAsync(response);
        Assert.Equal(investigationId, json.RootElement.GetProperty("investigationId").GetGuid());
    }

    private static async Task<Guid[]> ListInvestigationIdsAsync(
        HttpClient client,
        Guid investigationId)
    {
        using var list = await client.GetAsync("/api/investigations");
        Assert.Equal(HttpStatusCode.OK, list.StatusCode);
        using var json = await ReadJsonAsync(list);
        return json.RootElement
            .GetProperty("investigations")
            .EnumerateArray()
            .Where(item => item.GetProperty("investigationId").GetGuid() == investigationId)
            .Select(item => item.GetProperty("investigationId").GetGuid())
            .ToArray();
    }

    private static async Task AssertBookmarksAsync(
        HttpClient client,
        Guid investigationId,
        params (Guid BookmarkId, long SampleSequence, string Title)[] expected)
    {
        using var response = await client.GetAsync(
            $"/api/investigations/{investigationId}/bookmarks");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = await ReadJsonAsync(response);
        var bookmarks = json.RootElement.GetProperty("bookmarks").EnumerateArray().ToArray();
        Assert.Equal(expected.Length, bookmarks.Length);

        for (var index = 0; index < expected.Length; index++)
        {
            Assert.Equal(expected[index].BookmarkId, bookmarks[index].GetProperty("bookmarkId").GetGuid());
            Assert.Equal(expected[index].SampleSequence, bookmarks[index].GetProperty("sampleSequence").GetInt64());
            Assert.Equal(expected[index].Title, bookmarks[index].GetProperty("title").GetString());
        }
    }

    [Fact]
    public async Task RecordingSampleWindow_ReadsArchivedSpanWithoutASession()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        Guid recordingId;
        using (var created = await client.PostAsync(
                   "/api/sessions",
                   CreateCsvUploadContent(_csvContent, "recording.csv")))
        {
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            using var json = await ReadJsonAsync(created);
            recordingId = json.RootElement.GetProperty("recordingId").GetGuid();
        }

        using var response = await client.GetAsync(
            $"/api/recordings/{recordingId}/samples?start=1&count=1");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var window = await ReadJsonAsync(response);
        var root = window.RootElement;
        Assert.Equal(recordingId, root.GetProperty("recordingId").GetGuid());
        Assert.Equal(1, root.GetProperty("count").GetInt32());
        Assert.Equal(3, root.GetProperty("totalSamples").GetInt64());

        var pressure = root.GetProperty("channels")
            .EnumerateArray()
            .Single(channel => channel.GetProperty("name").GetString() == "Pressure");
        var pressureId = pressure.GetProperty("channelId").GetString()!;
        var sample = root.GetProperty("samples")[0];
        Assert.Equal(1, sample.GetProperty("sequence").GetInt64());
        Assert.Equal(8700d, sample.GetProperty("channels").GetProperty(pressureId).GetDouble());
    }

    private static async Task<Guid> CreateSessionAsync(
        HttpClient client,
        string csvContent = _csvContent,
        string fileName = "recording.csv")
    {
        using var createSessionResponse = await client.PostAsync(
            "/api/sessions",
            CreateCsvUploadContent(csvContent, fileName));

        using var json = await ReadJsonAsync(createSessionResponse);
        Assert.Equal(HttpStatusCode.Created, createSessionResponse.StatusCode);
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