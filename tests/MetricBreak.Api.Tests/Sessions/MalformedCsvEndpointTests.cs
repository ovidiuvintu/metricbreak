using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class MalformedCsvEndpointTests
{
    [Fact]
    public async Task CleanImport_HasNoWarnings()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        using var response = await client.PostAsync(
            "/api/sessions",
            Csv("Timestamp,Pressure\n2026-11-08T10:00:00Z,10\n"));

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var created = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal(JsonValueKind.Null, created.RootElement.GetProperty("warnings").ValueKind);
    }

    [Fact]
    public async Task Preview_ReportsSkippedRows()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        const string csv = """
            Timestamp,Pressure
            2026-11-08T10:00:00Z,10
            not-a-time,11
            2026-11-08T10:00:02Z,12
            """;

        using var response = await client.PostAsync(
            "/api/sessions/timestamp-preview",
            Csv(csv));
        var body = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var preview = JsonDocument.Parse(body);
        Assert.Equal(2, preview.RootElement.GetProperty("preview").GetArrayLength());
        var note = preview.RootElement.GetProperty("note").GetString();
        Assert.Contains("1 row skipped due to an unparseable timestamp.", note, StringComparison.Ordinal);
    }

    [Fact]
    public async Task FieldExport_PreviewAndImportUseTheSameRecoveredHeader()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        const string csv = "Well_Name;Falcon 61H\n\n Timestamp ;Pressure;Rate;Rate\n" +
            "UTC;psi;bpm;bpm\n" +
            "2026-11-08T10:00:00Z;8500;50;51;\n\n" +
            "2026-11-08T10:00:01Z;BAD;52\n";

        using var previewResponse = await client.PostAsync("/api/sessions/timestamp-preview", Csv(csv));
        Assert.Equal(HttpStatusCode.OK, previewResponse.StatusCode);
        using var preview = JsonDocument.Parse(await previewResponse.Content.ReadAsStringAsync());
        var columns = preview.RootElement.GetProperty("columns").EnumerateArray().ToArray();
        Assert.Equal(new[] { "Timestamp", "Pressure", "Rate", "Rate (2)" },
            columns.Select(column => column.GetProperty("name").GetString()));
        Assert.Equal("bpm", columns[2].GetProperty("unit").GetString());
        Assert.Contains("duplicate column name", preview.RootElement.GetProperty("note").GetString(), StringComparison.Ordinal);

        using var response = await client.PostAsync("/api/sessions", Csv(csv));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var created = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal(2, created.RootElement.GetProperty("sampleCount").GetInt32());
        var warnings = created.RootElement.GetProperty("warnings").EnumerateArray().Select(warning => warning.GetString()).ToArray();
        Assert.Contains(warnings, warning => warning!.Contains("duplicate column name", StringComparison.Ordinal));
        Assert.Contains(warnings, warning => warning!.Contains("missing trailing fields", StringComparison.Ordinal));
        Assert.Contains(warnings, warning => warning!.Contains("BAD", StringComparison.Ordinal));
    }

    [Fact]
    public async Task BrokenQuote_NamesTheCell()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        using var response = await client.PostAsync(
            "/api/sessions",
            Csv("Timestamp,Pressure\n2026-11-08T10:00:00Z,\"12\n"));
        var body = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("record 2", body, StringComparison.Ordinal);
        Assert.Contains("column 2", body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ExplicitMapping_SkipsTheBadTimestamp()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        const string csv = """
            time,Pressure
            0,10
            nope,11
            2,12
            """;

        using var content = Csv(csv);
        content.Add(new StringContent("0"), "timestampColumn");
        content.Add(new StringContent("RelativeElapsedSeconds"), "timestampFormat");
        using var response = await client.PostAsync("/api/sessions", content);
        var body = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var created = JsonDocument.Parse(body);
        Assert.Equal(2, created.RootElement.GetProperty("sampleCount").GetInt32());
        Assert.Contains(
            created.RootElement.GetProperty("warnings").EnumerateArray(),
            warning => warning.GetString() == "1 row skipped due to an unparseable timestamp.");
    }

    [Fact]
    public async Task ManySkippedRows_CapTheWarningList()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var csv = new StringBuilder("Timestamp,Pressure\n2026-11-08T10:00:00Z,10\n");
        for (var row = 0; row < 13; row++)
            csv.Append("short\n");

        using var response = await client.PostAsync("/api/sessions", Csv(csv.ToString()));
        var body = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var created = JsonDocument.Parse(body);
        Assert.Equal(1, created.RootElement.GetProperty("sampleCount").GetInt32());
        var warnings = created.RootElement.GetProperty("warnings").EnumerateArray().ToArray();
        Assert.Equal(["13 rows skipped because they did not match the header."],
            warnings.Select(warning => warning.GetString()));
    }

    [Fact]
    public async Task UnparseableTimestamps_UseOnePlainWarning()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        const string csv = """
            Timestamp,Pressure
            2026-11-08T10:00:00Z,10
            not-a-time,11
            still-not,12
            2026-11-08T10:00:03Z,13
            nope,14
            """;

        using var response = await client.PostAsync("/api/sessions", Csv(csv));
        var body = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var created = JsonDocument.Parse(body);
        Assert.Equal(2, created.RootElement.GetProperty("sampleCount").GetInt32());
        var warning = Assert.Single(created.RootElement.GetProperty("warnings").EnumerateArray());
        Assert.Equal("3 rows skipped due to unparseable timestamps.", warning.GetString());
    }

    [Fact]
    public async Task MissingHeader_NamesTheProblem()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        const string csv = """
            2026-11-08T10:00:00Z,10
            2026-11-08T10:00:01Z,11
            """;

        using var response = await client.PostAsync("/api/sessions", Csv(csv));
        var body = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains(
            "This CSV has no header row. The first row should name the timestamp and each channel.",
            body,
            StringComparison.Ordinal);
    }

    private static MultipartFormDataContent Csv(string csv)
    {
        var content = new MultipartFormDataContent();
        var file = new ByteArrayContent(Encoding.UTF8.GetBytes(csv));
        file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        content.Add(file, "file", "recording.csv");
        return content;
    }
}
