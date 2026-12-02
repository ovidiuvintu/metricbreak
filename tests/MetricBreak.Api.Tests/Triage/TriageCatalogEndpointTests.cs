using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using MetricBreak.Api.Tests.Sessions;

namespace MetricBreak.Api.Tests.Triage;

public sealed class TriageCatalogEndpointTests
{
    [Fact]
    public async Task ScanFolder_ReturnsFileMetadata()
    {
        var folder = CreateFolder();
        try
        {
            File.WriteAllText(Path.Combine(folder, "pump.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,10
                2026-11-08T10:00:01Z,11
                """);

            using var factory = new MetricBreakApiFactory();
            using var client = factory.CreateClient();
            using var response = await client.PostAsync(
                "/api/triage/scans",
                Json(new { folderPath = folder }));
            var body = await response.Content.ReadAsStringAsync();

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var scan = JsonDocument.Parse(body);
            Assert.Equal(Path.GetFullPath(folder), scan.RootElement.GetProperty("folderPath").GetString());
            Assert.False(scan.RootElement.GetProperty("truncated").GetBoolean());
            var file = Assert.Single(scan.RootElement.GetProperty("files").EnumerateArray());
            Assert.Equal("pump.csv", file.GetProperty("fileName").GetString());
            Assert.Equal("Scanned", file.GetProperty("status").GetString());
            Assert.Equal(2, file.GetProperty("sampleCount").GetInt32());
            Assert.Equal("Numeric", file.GetProperty("channels")[0].GetProperty("valueType").GetString());
            Assert.Equal("confirmed", file.GetProperty("timestampQuality").GetProperty("cadenceSource").GetString());
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task ScanFolder_MissingDirectoryIsRejected()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var missing = Path.Combine(Path.GetTempPath(), "metricbreak-missing-" + Guid.NewGuid().ToString("N"));

        using var response = await client.PostAsync(
            "/api/triage/scans",
            Json(new { folderPath = missing }));
        var body = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("Folder was not found", body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ScanFiles_KeepsAFailedFileBesideAScannedFile()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var content = new MultipartFormDataContent();
        content.Add(Csv("""
            Timestamp,Pressure
            2026-11-08T10:00:00Z,10
            """), "files", "good.csv");
        content.Add(Csv(""), "files", "empty.csv");

        using var response = await client.PostAsync("/api/triage/scans/files", content);
        var body = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var scan = JsonDocument.Parse(body);
        Assert.Equal(JsonValueKind.Null, scan.RootElement.GetProperty("folderPath").ValueKind);
        var files = scan.RootElement.GetProperty("files").EnumerateArray().ToArray();
        Assert.Equal(2, files.Length);
        Assert.Equal("Scanned", files[0].GetProperty("status").GetString());
        Assert.Equal("Failed", files[1].GetProperty("status").GetString());
        Assert.Contains("empty", files[1].GetProperty("error").GetString(), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task ScanFolder_AppliesAThresholdRule()
    {
        var folder = CreateFolder();
        try
        {
            File.WriteAllText(Path.Combine(folder, "pump.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,10
                2026-11-08T10:00:01Z,12
                """);

            using var factory = new MetricBreakApiFactory();
            using var client = factory.CreateClient();
            using var response = await client.PostAsync(
                "/api/triage/scans",
                Json(new
                {
                    folderPath = folder,
                    rules = new object[]
                    {
                        new
                        {
                            kind = "Condition",
                            channelName = "Pressure",
                            @operator = "GreaterThan",
                            threshold = 11,
                        },
                    },
                }));
            var body = await response.Content.ReadAsStringAsync();

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var scan = JsonDocument.Parse(body);
            var file = Assert.Single(scan.RootElement.GetProperty("files").EnumerateArray());
            Assert.Equal(1, file.GetProperty("matchedRuleCount").GetInt32());
            Assert.Equal(1, file.GetProperty("firstRuleSampleSequence").GetInt32());
            Assert.Equal("2026-11-08T10:00:01Z", file.GetProperty("firstRuleTimestamp").GetString());
            var rule = Assert.Single(file.GetProperty("ruleResults").EnumerateArray());
            Assert.Equal("Matched", rule.GetProperty("status").GetString());
            Assert.Equal(1, rule.GetProperty("matchCount").GetInt32());
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task ScanFolder_RejectsAnUnknownOperator()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        using var response = await client.PostAsync(
            "/api/triage/scans",
            Json(new
            {
                folderPath = Path.GetTempPath(),
                rules = new object[]
                {
                    new { kind = "Condition", channelName = "Pressure", @operator = "Around", threshold = 1 },
                },
            }));
        var body = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("unknown comparison operator", body, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task ScanFiles_RequiresAFile()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var content = new MultipartFormDataContent();

        using var response = await client.PostAsync("/api/triage/scans/files", content);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    private static StringContent Json<T>(T value) =>
        new(JsonSerializer.Serialize(value), Encoding.UTF8, "application/json");

    private static ByteArrayContent Csv(string csv)
    {
        var file = new ByteArrayContent(Encoding.UTF8.GetBytes(csv));
        file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        return file;
    }

    private static string CreateFolder()
    {
        var folder = Path.Combine(
            Path.GetTempPath(),
            "metricbreak-catalog-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(folder);
        return folder;
    }
}
