using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using MetricBreak.Api.Recordings;
using MetricBreak.Domain.Calculations;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class RecordingMetadataEndpointTests
{
    private const string Csv = "Timestamp,Pressure,Rate\n2026-11-08T10:00:00Z,4080,10\n2026-11-08T10:00:01Z,4080,20\n";
    // A structured filename deliberately disagrees with the header: only
    // content-derived metadata belongs in the recording's persisted metadata.
    private const string Filename = "Pad_WrongWell_9912345678_Stg1_20261108_Frac_Complete.csv";

    [Theory]
    [InlineData("Well_Name,Smith 12H\nWell_API,01-123-45678\n", "Smith 12H", "01-123-45678")]
    [InlineData("Well_Name,Smith 12H\n", "Smith 12H", null)]
    [InlineData("Well_API,0012345678\n", null, "0012345678")]
    [InlineData("", null, null)]
    public async Task ImportCatalogAndReopen_ReturnOnlyCsvMetadata(string preamble, string? name, string? api)
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var expected = new List<RecordingMetadataValue>();
        if (name is not null) expected.Add(new("wellName", name, "csvHeader"));
        if (api is not null) expected.Add(new("apiUwi", api, "csvHeader"));

        using var form = Upload(preamble);
        using var import = await client.PostAsync("/api/sessions", form);
        Assert.Equal(HttpStatusCode.Created, import.StatusCode);
        using var imported = await Read(import);
        AssertMetadata(imported.RootElement, expected);
        var recordingId = imported.RootElement.GetProperty("recordingId").GetGuid();

        using var list = await client.GetAsync("/api/recordings");
        using var catalog = await Read(list);
        var recording = Assert.Single(catalog.RootElement.GetProperty("recordings").EnumerateArray());
        AssertMetadata(recording, expected);
        Assert.Equal(recordingId, recording.GetProperty("recordingId").GetGuid());

        using var reopen = await client.PostAsync($"/api/recordings/{recordingId}/open", null);
        Assert.Equal(HttpStatusCode.Created, reopen.StatusCode);
        using var reopened = await Read(reopen);
        AssertMetadata(reopened.RootElement, expected);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ProjectArchiveAndInvestigation_PreserveConflictingSourceMetadataWithCalculatedChannels(bool registerTreatment)
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-metadata-tests", Guid.NewGuid().ToString("N"));
        var preamble = "Well_Name,Smith 12H\nWell_API,0012345678\nAPI,0012345679\n";
        RecordingMetadataValue[] expected =
        [
            new("wellName", "Smith 12H", "csvHeader"),
            new("apiUwi", "0012345678", "csvHeader"),
            new("apiUwi", "0012345679", "csvHeader"),
        ];
        try
        {
            using var create = await client.PostAsJsonAsync("/api/projects", new { projectName = "Test project", rootPath = root });
            Assert.Equal(HttpStatusCode.Created, create.StatusCode);
            using var project = await Read(create);
            var projectId = project.RootElement.GetProperty("projectId").GetGuid();

            using var form = Upload(preamble);
            var definition = new CalculatedChannel("HHP", "hp", "Multiply", "Pressure", "Rate", 1d / 40.8);
            form.Add(new StringContent(JsonSerializer.Serialize(new[] { definition }, new JsonSerializerOptions(JsonSerializerDefaults.Web))), "calculatedChannels");
            using var response = await client.PostAsync("/api/sessions", form);
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            using var imported = await Read(response);
            AssertMetadata(imported.RootElement, expected);
            var recordingId = imported.RootElement.GetProperty("recordingId").GetGuid();
            var sessionId = imported.RootElement.GetProperty("sessionId").GetGuid();
            var route = $"/api/projects/{projectId}/recordings";

            // Exercise both registration paths. Reviewed treatment identity is
            // separate from the immutable CSV candidates, even when it differs.
            using var attach = registerTreatment
                ? await client.PostAsJsonAsync($"{route}/{recordingId}/treatment", new
                {
                    treatmentName = "Reviewed treatment", wellName = "Test project",
                    apiUwi = "9999999999", detectionSource = "Manual",
                })
                : await client.PostAsync($"{route}/{recordingId}", null);
            Assert.Equal(HttpStatusCode.NoContent, attach.StatusCode);
            using var export = await client.PostAsync($"/api/sessions/{sessionId}/export?projectId={projectId}", null);
            Assert.Equal(HttpStatusCode.Created, export.StatusCode);
            using var exported = await Read(export);
            var investigationId = exported.RootElement.GetProperty("investigationId").GetGuid();

            using var close = await client.PostAsync($"/api/projects/{projectId}/close", null);
            Assert.Equal(HttpStatusCode.NoContent, close.StatusCode);
            factory.ClearRecordingCatalog();
            using var openProject = await client.PostAsJsonAsync("/api/projects/open", new { rootPath = root });
            Assert.Equal(HttpStatusCode.OK, openProject.StatusCode);

            using var list = await client.GetAsync(route);
            using var catalog = await Read(list);
            var recording = Assert.Single(catalog.RootElement.GetProperty("recordings").EnumerateArray());
            AssertMetadata(recording, expected);
            var treatment = recording.GetProperty("treatmentMetadata");
            if (registerTreatment)
            {
                Assert.Equal("Test project", treatment.GetProperty("wellName").GetString());
                Assert.Equal("9999999999", treatment.GetProperty("apiUwi").GetString());
            }
            else
                Assert.Equal(JsonValueKind.Null, treatment.ValueKind);

            using var reopen = await client.PostAsync($"{route}/{recordingId}/open", null);
            Assert.Equal(HttpStatusCode.Created, reopen.StatusCode);
            using var reopened = await Read(reopen);
            AssertMetadata(reopened.RootElement, expected);
            var reopenedSession = reopened.RootElement.GetProperty("sessionId").GetGuid();
            using var channels = await client.GetAsync($"/api/sessions/{reopenedSession}/channels");
            using var channelJson = await Read(channels);
            Assert.Contains(channelJson.RootElement.EnumerateArray(), channel => channel.GetProperty("name").GetString() == "HHP");

            using var detail = await client.GetAsync($"/api/investigations/{investigationId}?projectId={projectId}");
            using var investigation = await Read(detail);
            AssertMetadata(investigation.RootElement.GetProperty("recording"), expected);
            using var open = await client.PostAsync($"/api/investigations/{investigationId}/open?projectId={projectId}", null);
            Assert.Equal(HttpStatusCode.Created, open.StatusCode);
            using var opened = await Read(open);
            AssertMetadata(opened.RootElement, expected);
        }
        finally
        {
            if (Directory.Exists(root)) Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void CatalogWithoutMetadataProperty_RemainsReadable()
    {
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-legacy-metadata-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            var file = Path.Combine(root, "recording.csv");
            File.WriteAllText(file, Csv);
            var path = Path.Combine(root, "catalog.json");
            var archive = Path.Combine(root, "archive");
            var store = new RecordingCatalogStore(path, archive);
            var imported = new CsvRecordingImporter().Import(file);
            store.RegisterImportedRecording(imported, file);
            var legacyJson = JsonNode.Parse(File.ReadAllText(path))!;
            legacyJson["Recordings"]![0]!.AsObject().Remove("Metadata");
            File.WriteAllText(path, legacyJson.ToJsonString());

            var persisted = Assert.Single(new RecordingCatalogStore(path, archive).List());
            Assert.Equal(imported.Recording.Id, persisted.RecordingId);
            Assert.Null(persisted.Metadata);
        }
        finally { Directory.Delete(root, recursive: true); }
    }

    private static MultipartFormDataContent Upload(string preamble)
    {
        var form = new MultipartFormDataContent();
        form.Add(new StringContent(preamble.Length == 0 ? Csv : preamble + "\n" + Csv), "file", Filename);
        return form;
    }

    private static async Task<JsonDocument> Read(HttpResponseMessage response)
    {
        response.EnsureSuccessStatusCode();
        return JsonDocument.Parse(await response.Content.ReadAsStringAsync());
    }

    private static void AssertMetadata(JsonElement response, IReadOnlyList<RecordingMetadataValue> expected)
    {
        var actual = response.GetProperty("metadata").EnumerateArray().Select(item =>
            new RecordingMetadataValue(item.GetProperty("field").GetString()!,
                item.GetProperty("value").GetString()!, item.GetProperty("source").GetString()!)).ToArray();
        Assert.Equal(expected.ToArray(), actual);
    }
}
