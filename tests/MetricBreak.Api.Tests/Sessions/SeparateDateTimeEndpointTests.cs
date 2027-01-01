using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using MetricBreak.Api.CsvMappings;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class SeparateDateTimeEndpointTests
{
    private const string Csv = "Date,Time,Pressure\n05/06/2026,09:05:00,8500\n05/06/2026,09:05:01,8510\n";

    [Fact]
    public async Task SplitClock_RequiresDateChoice_AndSurvivesCatalogAndInvestigationReopen()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var project = await TestProject.CreateAsync(client);

        using var unresolved = await client.PostAsync("/api/sessions/timestamp-preview", Upload());
        unresolved.EnsureSuccessStatusCode();
        using var preview = JsonDocument.Parse(await unresolved.Content.ReadAsStringAsync());
        Assert.True(preview.RootElement.GetProperty("ambiguous").GetBoolean());
        Assert.Equal(1, preview.RootElement.GetProperty("appliedTimeColumnIndex").GetInt32());
        Assert.Equal("", preview.RootElement.GetProperty("appliedFormat").GetString());
        Assert.Empty(preview.RootElement.GetProperty("preview").EnumerateArray());
        using var rejected = await client.PostAsync("/api/sessions", Upload());
        Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);

        using var selected = await client.PostAsync("/api/sessions/timestamp-preview", Upload(1));
        selected.EnsureSuccessStatusCode();
        using var confirmed = JsonDocument.Parse(await selected.Content.ReadAsStringAsync());
        Assert.Equal("2026-06-05T09:05:00Z", confirmed.RootElement.GetProperty("preview")[0].GetProperty("normalized").GetString());

        using var imported = await client.PostAsync("/api/sessions", Upload(1));
        Assert.Equal(HttpStatusCode.Created, imported.StatusCode);
        using var created = JsonDocument.Parse(await imported.Content.ReadAsStringAsync());
        var sessionId = created.RootElement.GetProperty("sessionId").GetGuid();
        var recordingId = created.RootElement.GetProperty("recordingId").GetGuid();
        await AssertClock(sessionId);

        using var exported = await client.PostAsJsonAsync(
            $"/api/sessions/{sessionId}/export?projectId={project.Id}", new { name = "Split clock" });
        Assert.Equal(HttpStatusCode.Created, exported.StatusCode);
        using var export = JsonDocument.Parse(await exported.Content.ReadAsStringAsync());
        var investigationId = export.RootElement.GetProperty("investigationId").GetGuid();
        using var saved = await client.GetAsync($"/api/investigations/{investigationId}?projectId={project.Id}");
        saved.EnsureSuccessStatusCode();
        using var document = JsonDocument.Parse(await saved.Content.ReadAsStringAsync());
        var mapping = document.RootElement.GetProperty("recording").GetProperty("timestampMapping");
        Assert.Equal(0, mapping.GetProperty("columnIndex").GetInt32());
        Assert.Equal(1, mapping.GetProperty("timeColumnIndex").GetInt32());
        Assert.Equal("CalendarDayFirst", mapping.GetProperty("format").GetString());

        using var reopened = await client.PostAsync($"/api/investigations/{investigationId}/open?projectId={project.Id}&closeSessionId={sessionId}", null);
        Assert.Equal(HttpStatusCode.Created, reopened.StatusCode);
        using var reopenedSession = JsonDocument.Parse(await reopened.Content.ReadAsStringAsync());
        await AssertClock(reopenedSession.RootElement.GetProperty("sessionId").GetGuid());

        using var catalog = await client.PostAsync($"/api/recordings/{recordingId}/open", null);
        Assert.Equal(HttpStatusCode.Created, catalog.StatusCode);
        using var catalogSession = JsonDocument.Parse(await catalog.Content.ReadAsStringAsync());
        await AssertClock(catalogSession.RootElement.GetProperty("sessionId").GetGuid());

        async Task AssertClock(Guid id)
        {
            using var state = await client.GetAsync($"/api/sessions/{id}");
            state.EnsureSuccessStatusCode();
            using var json = JsonDocument.Parse(await state.Content.ReadAsStringAsync());
            Assert.Equal("Unix", json.RootElement.GetProperty("timestampOrigin").GetString());
            Assert.Equal(new DateTimeOffset(2026, 6, 5, 9, 5, 0, TimeSpan.Zero).ToUnixTimeMilliseconds() * 1_000_000L,
                json.RootElement.GetProperty("currentSample").GetProperty("timestampNanoseconds").GetInt64());
            using var channels = await client.GetAsync($"/api/sessions/{id}/channels");
            channels.EnsureSuccessStatusCode();
            using var list = JsonDocument.Parse(await channels.Content.ReadAsStringAsync());
            Assert.Single(list.RootElement.EnumerateArray());
        }
    }

    [Fact]
    public async Task SavedProfile_PreservesSecondColumnAndRejectsInvalidChoices()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var request = new SaveCsvMappingRequest("Split date and time", [
            new("Date", null), new("Time", null), new("Pressure", null)
        ], 0, "CalendarDayFirst", TimestampTimeColumnIndex: 1);
        using var saved = await client.PutAsJsonAsync("/api/csv-mappings", request);
        saved.EnsureSuccessStatusCode();
        var profile = await saved.Content.ReadFromJsonAsync<CsvMappingProfile>();
        Assert.NotNull(profile);
        Assert.Equal(1, profile.TimestampTimeColumnIndex);
        using var preview = await client.PostAsync("/api/sessions/timestamp-preview", Upload());
        preview.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await preview.Content.ReadAsStringAsync());
        Assert.Equal(profile.Id, json.RootElement.GetProperty("savedMapping").GetProperty("id").GetGuid());
        Assert.Equal(1, json.RootElement.GetProperty("appliedTimeColumnIndex").GetInt32());
        Assert.Equal("2026-06-05T09:05:00Z", json.RootElement.GetProperty("preview")[0].GetProperty("normalized").GetString());

        foreach (var invalid in new[] { request with { TimestampTimeColumnIndex = 0 },
            request with { TimestampTimeColumnIndex = 3 }, request with { TimestampFormat = "UnixEpochSeconds" } })
        {
            using var rejected = await client.PutAsJsonAsync("/api/csv-mappings", invalid);
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
        }
        using var invalidImport = await client.PostAsync("/api/sessions", Upload(3));
        Assert.Equal(HttpStatusCode.BadRequest, invalidImport.StatusCode);
    }

    private static MultipartFormDataContent Upload(int? clock = null)
    {
        var content = new MultipartFormDataContent();
        var file = new ByteArrayContent(Encoding.UTF8.GetBytes(Csv));
        file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        content.Add(file, "file", "split-clock.csv");
        if (clock is int time)
        {
            content.Add(new StringContent("0"), "timestampColumn");
            content.Add(new StringContent(time.ToString(System.Globalization.CultureInfo.InvariantCulture)), "timestampTimeColumn");
            content.Add(new StringContent("CalendarDayFirst"), "timestampFormat");
        }
        return content;
    }
}
