using System.Net;
using System.Net.Http.Json;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using MetricBreak.Api.CsvMappings;
using MetricBreak.Ingestion.Csv;
using System.IO.Compression;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class CsvMappingEndpointTests
{
    private const string Csv = "time,TR_PRESS,SLRY_RATE\n,[psi],[bpm]\n0,100,80\n1,101,80\n";
    private static SaveCsvMappingRequest Mapping => new("Treatment logger", [
        new("time", null), new("TR_PRESS", "psi"), new("SLRY_RATE", "bpm")
    ], 0, "RelativeElapsedSeconds");

    [Fact]
    public async Task SavedMapping_AppliesOnPreview_AndExplicitOverrideWins()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var saved = await client.PutAsJsonAsync("/api/csv-mappings", Mapping);
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        var profile = await saved.Content.ReadFromJsonAsync<CsvMappingProfile>();
        Assert.NotNull(profile);

        using var preview = await Preview(client, Csv);
        Assert.Equal(profile.Id, preview.RootElement.GetProperty("savedMapping").GetProperty("id").GetGuid());
        Assert.Equal("Elapsed", preview.RootElement.GetProperty("timestampOrigin").GetString());
        Assert.Equal("psi", preview.RootElement.GetProperty("columns")[1].GetProperty("unit").GetString());
        Assert.Equal("RelativeElapsedSeconds", preview.RootElement.GetProperty("appliedFormat").GetString());

        using var overridden = await Preview(client, Csv, "UnixEpochSeconds");
        Assert.Equal("UnixEpochSeconds", overridden.RootElement.GetProperty("appliedFormat").GetString());
        Assert.Equal("Unix", overridden.RootElement.GetProperty("timestampOrigin").GetString());

        using var import = await client.PostAsync("/api/sessions", Upload(Csv, "RelativeElapsedSeconds"));
        Assert.Equal(HttpStatusCode.Created, import.StatusCode);
        using var created = JsonDocument.Parse(await import.Content.ReadAsStringAsync());
        var sessionId = created.RootElement.GetProperty("sessionId").GetGuid();
        using var state = await client.GetAsync($"/api/sessions/{sessionId}");
        using var document = JsonDocument.Parse(await state.Content.ReadAsStringAsync());
        Assert.Equal("Elapsed", document.RootElement.GetProperty("timestampOrigin").GetString());
    }

    [Fact]
    public async Task ChangedHeadersOrderOrUnits_DoNotMatch_AndIncompatibleTimestampFallsBack()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var saved = await client.PutAsJsonAsync("/api/csv-mappings", Mapping);
        saved.EnsureSuccessStatusCode();
        foreach (var csv in new[] {
            Csv.Replace("TR_PRESS", "PRESSURE", StringComparison.Ordinal),
            Csv.Replace("TR_PRESS,SLRY_RATE", "SLRY_RATE,TR_PRESS", StringComparison.Ordinal),
            Csv.Replace("[psi]", "[bar]", StringComparison.Ordinal)
        })
        {
            using var preview = await Preview(client, csv);
            Assert.Equal(JsonValueKind.Null, preview.RootElement.GetProperty("savedMapping").ValueKind);
        }

        using var fallback = await Preview(client,
            "time,TR_PRESS,SLRY_RATE\n,[psi],[bpm]\n2026-12-20T10:00:00Z,100,80\n2026-12-20T10:00:01Z,101,80\n");
        Assert.True(fallback.RootElement.GetProperty("savedMappingRejected").GetBoolean());
        Assert.Equal("Iso8601", fallback.RootElement.GetProperty("appliedFormat").GetString());
    }

    [Fact]
    public async Task UpdateDeleteAndInvalidRequests_AreSafe()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var original = await client.PutAsJsonAsync("/api/csv-mappings", Mapping);
        var first = await original.Content.ReadFromJsonAsync<CsvMappingProfile>();
        Assert.NotNull(first);
        using var updated = await client.PutAsJsonAsync("/api/csv-mappings", Mapping with { Name = "New name" });
        var second = await updated.Content.ReadFromJsonAsync<CsvMappingProfile>();
        Assert.NotNull(second);
        Assert.Equal(first.Id, second.Id);

        using var invalid = await client.PutAsJsonAsync("/api/csv-mappings", Mapping with { TimestampColumnIndex = 3 });
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        using var invalidFormat = await client.PutAsJsonAsync("/api/csv-mappings", Mapping with { TimestampFormat = "123" });
        Assert.Equal(HttpStatusCode.BadRequest, invalidFormat.StatusCode);
        var remaining = await client.GetFromJsonAsync<CsvMappingProfile[]>("/api/csv-mappings");
        Assert.Equal("New name", Assert.Single(remaining!).Name);

        using var removed = await client.DeleteAsync($"/api/csv-mappings/{first.Id}");
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
        using var preview = await Preview(client, Csv);
        Assert.Equal(JsonValueKind.Null, preview.RootElement.GetProperty("savedMapping").ValueKind);
    }

    [Fact]
    public async Task UnknownHeader_CanBeMappedManuallyAndReused()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        const string csv = "opaque_counter,TR_PRESS,SLRY_RATE\n,[psi],[bpm]\n0,100,80\n1,101,80\n";
        using var unresolved = await Preview(client, csv);
        Assert.Equal("", unresolved.RootElement.GetProperty("appliedFormat").GetString());
        Assert.Empty(unresolved.RootElement.GetProperty("preview").EnumerateArray());
        using var manual = await Preview(client, csv, "RelativeElapsedSeconds");
        Assert.Equal("RelativeElapsedSeconds", manual.RootElement.GetProperty("appliedFormat").GetString());
        using var saved = await client.PutAsJsonAsync("/api/csv-mappings", Mapping with
        {
            Columns = [new("opaque_counter", null), new("TR_PRESS", "psi"), new("SLRY_RATE", "bpm")]
        });
        saved.EnsureSuccessStatusCode();
        using var reused = await Preview(client, csv);
        Assert.Equal("RelativeElapsedSeconds", reused.RootElement.GetProperty("appliedFormat").GetString());
        Assert.NotEqual(JsonValueKind.Null, reused.RootElement.GetProperty("savedMapping").ValueKind);
    }

    [Fact]
    public void StoreSurvivesRestart_AndPreservesIndependentSignatures()
    {
        var root = Path.Combine(Path.GetTempPath(), $"metricbreak-csv-mappings-{Guid.NewGuid():N}");
        try
        {
            var path = Path.Combine(root, "csv-mappings.json");
            var first = new CsvMappingStore(path).Save(Mapping);
            var reopened = new CsvMappingStore(path);
            Assert.Equal(first.Id, Assert.Single(reopened.List()).Id);
            Assert.Equal(first.Id, reopened.Find(["time", "TR_PRESS", "SLRY_RATE"], [null, "psi", "bpm"])!.Id);
            Assert.Null(reopened.Find(["time", "TR_PRESS", "SLRY_RATE"], [null, "bar", "bpm"]));
            var alternate = reopened.Save(Mapping with { Columns = [new("time", null), new("PRESS", "psi")] });
            Assert.NotEqual(first.Id, alternate.Id);
            Assert.Equal(2, reopened.List().Count);
            reopened.DeleteAll();
            Assert.Empty(new CsvMappingStore(path).List());
        }
        finally
        {
            if (Directory.Exists(root)) Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public async Task CanonicalMapping_IsSavedAndRestoredFromZipWithoutProfile()
    {
        using var sender = new MetricBreakApiFactory();
        using var client = sender.CreateClient();
        CsvChannelMapping[] mappings = [new("TR_PRESS", "psi", "Treating pressure", "kPa")];
        using var saved = await client.PutAsJsonAsync("/api/csv-mappings", Mapping with { ChannelMappings = mappings });
        saved.EnsureSuccessStatusCode();
        var profile = await saved.Content.ReadFromJsonAsync<CsvMappingProfile>();
        Assert.NotNull(profile);
        using var preview = await Preview(client, Csv);
        Assert.Equal("Treating pressure", preview.RootElement.GetProperty("savedMapping").GetProperty("channelMappings")[0].GetProperty("name").GetString());

        using var form = Upload(Csv, "RelativeElapsedSeconds");
        form.Add(new StringContent(JsonSerializer.Serialize(mappings, new JsonSerializerOptions(JsonSerializerDefaults.Web))), "channelMappings");
        using var created = await client.PostAsync("/api/sessions", form);
        created.EnsureSuccessStatusCode();
        using var session = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
        var sessionId = session.RootElement.GetProperty("sessionId").GetGuid();
        using var channels = JsonDocument.Parse(await client.GetStringAsync($"/api/sessions/{sessionId}/channels"));
        var channel = channels.RootElement.EnumerateArray().Single(c => c.GetProperty("name").GetString() == "Treating pressure");
        Assert.Equal("kPa", channel.GetProperty("unit").GetString());
        Assert.Equal("TR_PRESS", channel.GetProperty("sourceMapping").GetProperty("sourceName").GetString());
        using var breakpoint = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/breakpoints",
            new { channelId = channel.GetProperty("channelId").GetGuid(), @operator = "GreaterThan", threshold = 693 });
        breakpoint.EnsureSuccessStatusCode();
        using var exported = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/export", new { name = "Mapped pressure" });
        exported.EnsureSuccessStatusCode();
        using var document = JsonDocument.Parse(await exported.Content.ReadAsStringAsync());
        var id = document.RootElement.GetProperty("investigationId").GetGuid();
        using var detail = JsonDocument.Parse(await client.GetStringAsync($"/api/investigations/{id}"));
        Assert.Equal(4, detail.RootElement.GetProperty("schemaVersion").GetInt32());
        using var removed = await client.DeleteAsync($"/api/csv-mappings/{profile.Id}");
        removed.EnsureSuccessStatusCode();
        using var download = await client.GetAsync($"/api/investigations/{id}/investigation.zip");
        download.EnsureSuccessStatusCode();
        var archive = await download.Content.ReadAsByteArrayAsync();
        using (var zip = new ZipArchive(new MemoryStream(archive), ZipArchiveMode.Read))
        using (var reader = new StreamReader(zip.GetEntry("recording.csv")!.Open()))
            Assert.Equal(Csv, await reader.ReadToEndAsync());

        using var recipient = new MetricBreakApiFactory();
        using var destination = recipient.CreateClient();
        using var zipForm = new MultipartFormDataContent();
        var part = new ByteArrayContent(archive);
        part.Headers.ContentType = new MediaTypeHeaderValue("application/zip");
        zipForm.Add(part, "file", "investigation.zip");
        using var restored = await destination.PostAsync("/api/investigations/import-zip", zipForm);
        restored.EnsureSuccessStatusCode();
        using var restoredDoc = JsonDocument.Parse(await restored.Content.ReadAsStringAsync());
        var restoredId = restoredDoc.RootElement.GetProperty("investigationId").GetGuid();
        using var opened = await destination.PostAsync($"/api/investigations/{restoredId}/open", null);
        opened.EnsureSuccessStatusCode();
        using var openedDoc = JsonDocument.Parse(await opened.Content.ReadAsStringAsync());
        var openedSession = openedDoc.RootElement.GetProperty("sessionId").GetGuid();
        using var reopenedChannels = JsonDocument.Parse(await destination.GetStringAsync($"/api/sessions/{openedSession}/channels"));
        Assert.Contains(reopenedChannels.RootElement.EnumerateArray(), c =>
            c.GetProperty("name").GetString() == "Treating pressure" && c.GetProperty("unit").GetString() == "kPa");
        using var continued = await destination.PostAsync($"/api/sessions/{openedSession}/continue", null);
        continued.EnsureSuccessStatusCode();
        using var hit = JsonDocument.Parse(await continued.Content.ReadAsStringAsync());
        Assert.True(hit.RootElement.GetProperty("hitBreakpoint").GetBoolean());
        var stop = hit.RootElement.GetProperty("stop");
        Assert.Equal(1, stop.GetProperty("sequence").GetInt64());
        Assert.Equal(696.370486609968, stop.GetProperty("hits")[0].GetProperty("observedValue").GetDouble(), 8);
        using var report = await destination.GetAsync($"/api/investigations/{restoredId}/report.html");
        report.EnsureSuccessStatusCode();
        Assert.Contains("TR_PRESS", await report.Content.ReadAsStringAsync());
    }

    private static async Task<JsonDocument> Preview(HttpClient client, string csv, string? format = null)
    {
        using var response = await client.PostAsync("/api/sessions/timestamp-preview", Upload(csv, format));
        response.EnsureSuccessStatusCode();
        return JsonDocument.Parse(await response.Content.ReadAsStringAsync());
    }

    private static MultipartFormDataContent Upload(string csv, string? format = null)
    {
        var content = new MultipartFormDataContent();
        var file = new ByteArrayContent(Encoding.UTF8.GetBytes(csv));
        file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        content.Add(file, "file", "mapping-test.csv");
        if (format is not null)
        {
            content.Add(new StringContent("0"), "timestampColumn");
            content.Add(new StringContent(format), "timestampFormat");
        }
        return content;
    }
}
