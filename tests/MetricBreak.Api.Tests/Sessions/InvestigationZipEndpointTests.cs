using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class InvestigationZipEndpointTests
{
    private const string Csv = "Timestamp,Pressure,Rate\n" +
        "2026-11-08T10:00:00Z,8500,40\n" +
        "2026-11-08T10:00:01Z,8700,42\n" +
        "2026-11-08T10:00:02Z,9500,45\n" +
        "\nTimestamp,Type,Name,Description\n" +
        "2026-11-08T10:00:01Z,Event,Pumps online,Example\n";

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ZipRestoresIndependentInvestigationInAnotherWorkspace(bool useProject)
    {
        using var sender = new MetricBreakApiFactory();
        using var senderClient = sender.CreateClient();
        using var senderProject = useProject ? await TestProject.CreateAsync(senderClient) : null;
        var (original, recordingId, archive) = await ExportExample(senderClient, senderProject?.Id);

        // A project ZIP must be exportable from its project archive, without the sender catalog.
        if (senderProject is not null)
        {
            sender.ClearRecordingCatalog();
            using var downloaded = await senderClient.GetAsync($"/api/investigations/{original}/investigation.zip?projectId={senderProject.Id}");
            downloaded.EnsureSuccessStatusCode();
            archive = await downloaded.Content.ReadAsByteArrayAsync();
        }

        using (var zip = new ZipArchive(new MemoryStream(archive), ZipArchiveMode.Read))
        {
            Assert.Equal(2, zip.Entries.Count);
            using var reader = new StreamReader(zip.GetEntry("recording.csv")!.Open());
            Assert.Equal(Csv, await reader.ReadToEndAsync());
        }

        using var recipient = new MetricBreakApiFactory();
        using var client = recipient.CreateClient();
        using var project = useProject ? await TestProject.CreateAsync(client) : null;
        var query = project is not null ? $"?projectId={project.Id}" : "";
        using var import = await Upload(client, archive, project?.Id);
        Assert.True(import.StatusCode == HttpStatusCode.Created, await import.Content.ReadAsStringAsync());
        using var response = await ReadJson(import);
        var id = response.RootElement.GetProperty("investigationId").GetGuid();
        Assert.NotEqual(original, id);
        Assert.Equal(0, recipient.SessionManager.ActiveSessionCount);

        using var documentResponse = await client.GetAsync($"/api/investigations/{id}{query}");
        documentResponse.EnsureSuccessStatusCode();
        using var document = await ReadJson(documentResponse);
        var root = document.RootElement;
        Assert.NotEqual(recordingId, root.GetProperty("recording").GetProperty("recordingId").GetGuid());
        Assert.Equal("Pressure review", root.GetProperty("metadata").GetProperty("name").GetString());
        Assert.Equal("Investigate the observed pressure.", root.GetProperty("metadata").GetProperty("description").GetString());
        if (project is not null)
            Assert.Equal(project.Id, root.GetProperty("metadata").GetProperty("projectId").GetGuid());
        else
            Assert.Equal(JsonValueKind.Null, root.GetProperty("metadata").GetProperty("projectId").ValueKind);
        Assert.Equal("Peak", Assert.Single(root.GetProperty("bookmarks").EnumerateArray()).GetProperty("title").GetString());
        Assert.Equal("Rate", root.GetProperty("uiState").GetProperty("rightAxisChannelNames")[0].GetString());
        Assert.Equal("frac", root.GetProperty("uiState").GetProperty("presentation").GetString());
        Assert.Single(root.GetProperty("breakpoints").EnumerateArray());
        Assert.Single(root.GetProperty("timeline").GetProperty("events").EnumerateArray());
        Assert.Single(root.GetProperty("recording").GetProperty("calculatedChannels").EnumerateArray());

        using var opened = await client.PostAsync($"/api/investigations/{id}/open{query}", null);
        Assert.True(opened.StatusCode == HttpStatusCode.Created, await opened.Content.ReadAsStringAsync());
        using var openResponse = await ReadJson(opened);
        Assert.Equal(2, openResponse.RootElement.GetProperty("sequenceNumber").GetInt64());
        var sessionId = openResponse.RootElement.GetProperty("sessionId").GetGuid();
        using var channels = await client.GetAsync($"/api/sessions/{sessionId}/channels");
        using var channelJson = await ReadJson(channels);
        Assert.Contains(channelJson.RootElement.EnumerateArray(), channel => channel.GetProperty("name").GetString() == "Power");
        using var report = await client.GetAsync($"/api/investigations/{id}/report.html{query}");
        Assert.Equal(HttpStatusCode.OK, report.StatusCode);
        Assert.Contains("Frac treatment investigation report", await report.Content.ReadAsStringAsync());

        using var repeated = await Upload(client, archive, project?.Id);
        repeated.EnsureSuccessStatusCode();
        using var second = await ReadJson(repeated);
        Assert.NotEqual(id, second.RootElement.GetProperty("investigationId").GetGuid());
        var listing = project is null ? "/api/investigations" : $"/api/projects/{project.Id}/investigations";
        using var list = await client.GetAsync(listing);
        using var listJson = await ReadJson(list);
        Assert.Equal(2, listJson.RootElement.GetProperty("investigations").GetArrayLength());
        Assert.Equal(1, recipient.SessionManager.ActiveSessionCount);
    }

    [Theory]
    [InlineData("tampered")]
    [InlineData("extra")]
    [InlineData("future")]
    [InlineData("invalid-breakpoint")]
    [InlineData("unknown-project")]
    public async Task InvalidPackageDoesNotPublishInvestigationOrSession(string variant)
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var (_, _, archive) = await ExportExample(client, null);
        using var originalZip = new ZipArchive(new MemoryStream(archive), ZipArchiveMode.Read);
        using var jsonReader = new StreamReader(originalZip.GetEntry("investigation.json")!.Open());
        var json = JsonNode.Parse(await jsonReader.ReadToEndAsync())!;
        if (variant == "future") json["schemaVersion"] = 999;
        if (variant == "invalid-breakpoint") json["breakpoints"]![0]!["channelName"] = "Missing channel";
        using var result = new MemoryStream();
        using (var zip = new ZipArchive(result, ZipArchiveMode.Create, leaveOpen: true))
        {
            using (var writer = new StreamWriter(zip.CreateEntry("investigation.json").Open()))
                writer.Write(json.ToJsonString());
            using (var writer = new StreamWriter(zip.CreateEntry("recording.csv").Open()))
                writer.Write(variant == "tampered" ? Csv.Replace("9500", "9501") : Csv);
            if (variant == "extra") zip.CreateEntry("../outside.csv");
        }
        var before = factory.SessionManager.ActiveSessionCount;
        using var response = await Upload(client, result.ToArray(), variant == "unknown-project" ? Guid.NewGuid() : null);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(before, factory.SessionManager.ActiveSessionCount);
        using var list = await client.GetAsync("/api/investigations");
        using var listJson = await ReadJson(list);
        Assert.Single(listJson.RootElement.GetProperty("investigations").EnumerateArray());
        using var recordings = await client.GetAsync("/api/recordings");
        using var catalog = await ReadJson(recordings);
        Assert.Single(catalog.RootElement.GetProperty("recordings").EnumerateArray());
    }

    private static async Task<(Guid InvestigationId, Guid RecordingId, byte[] Archive)> ExportExample(HttpClient client, Guid? projectId)
    {
        using var form = new MultipartFormDataContent();
        form.Add(new ByteArrayContent(Encoding.UTF8.GetBytes(Csv)), "file", "original.csv");
        form.Add(new StringContent("""[{"name":"Power","unit":"hhp","operation":"Multiply","leftChannel":"Pressure","rightChannel":"Rate","scale":0.02450980392156863}]"""), "calculatedChannels");
        using var created = await client.PostAsync("/api/sessions", form);
        created.EnsureSuccessStatusCode();
        using var session = await ReadJson(created);
        var sessionId = session.RootElement.GetProperty("sessionId").GetGuid();
        var recordingId = session.RootElement.GetProperty("recordingId").GetGuid();
        using var channelsResponse = await client.GetAsync($"/api/sessions/{sessionId}/channels");
        using var channels = await ReadJson(channelsResponse);
        string Id(string name) => channels.RootElement.EnumerateArray().Single(c => c.GetProperty("name").GetString() == name)
            .GetProperty("channelId").GetString()!;
        using var breakpoint = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/breakpoints",
            new { channelId = Id("Pressure"), @operator = "GreaterThan", threshold = 8600 });
        breakpoint.EnsureSuccessStatusCode();
        using var seek = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/seek", new { sequenceNumber = 2 });
        seek.EnsureSuccessStatusCode();
        var query = projectId is null ? "" : $"?projectId={projectId}";
        using var exported = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/export{query}", new
        {
            name = "Pressure review", description = "Investigate the observed pressure.",
            uiState = new
            {
                selectedChannelIds = new[] { Id("Pressure"), Id("Rate") }, selectedChannelNames = new[] { "Pressure", "Rate" },
                rightAxisChannelIds = new[] { Id("Rate") }, rightAxisChannelNames = new[] { "Rate" },
                presentation = "frac",
            },
            bookmarks = new[] { new { bookmarkId = Guid.NewGuid(), sampleSequence = 2, timestampNanoseconds = 0L, title = "Peak", annotation = "9500 psi" } },
        });
        exported.EnsureSuccessStatusCode();
        using var doc = await ReadJson(exported);
        var id = doc.RootElement.GetProperty("investigationId").GetGuid();
        using var downloaded = await client.GetAsync($"/api/investigations/{id}/investigation.zip{query}");
        Assert.True(downloaded.StatusCode == HttpStatusCode.OK, await ErrorBody(downloaded));
        Assert.Equal("application/zip", downloaded.Content.Headers.ContentType?.MediaType);
        using var closed = await client.DeleteAsync($"/api/sessions/{sessionId}");
        closed.EnsureSuccessStatusCode();
        return (id, recordingId, await downloaded.Content.ReadAsByteArrayAsync());
    }

    private static async Task<string> ErrorBody(HttpResponseMessage response) =>
        response.IsSuccessStatusCode ? "" : await response.Content.ReadAsStringAsync();

    private static async Task<HttpResponseMessage> Upload(HttpClient client, byte[] archive, Guid? projectId)
    {
        using var form = new MultipartFormDataContent();
        var part = new ByteArrayContent(archive);
        part.Headers.ContentType = new MediaTypeHeaderValue("application/zip");
        form.Add(part, "file", "investigation.zip");
        if (projectId is not null) form.Add(new StringContent(projectId.ToString()!), "projectId");
        return await client.PostAsync("/api/investigations/import-zip", form);
    }

    private static async Task<JsonDocument> ReadJson(HttpResponseMessage response) =>
        JsonDocument.Parse(await response.Content.ReadAsStringAsync());
}
