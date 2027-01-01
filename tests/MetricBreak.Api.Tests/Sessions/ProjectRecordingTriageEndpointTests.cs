using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class ProjectRecordingTriageEndpointTests
{
    [Fact]
    public async Task ScanUsesArchivedMapping_WithoutOpeningReplay_AndRejectsOtherProject()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-well-triage", Guid.NewGuid().ToString("N"));
        try
        {
            async Task<Guid> Create(string name)
            {
                using var response = await client.PostAsJsonAsync("/api/projects", new { projectName = name, rootPath = Path.Combine(root, name) });
                response.EnsureSuccessStatusCode();
                using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
                return document.RootElement.GetProperty("projectId").GetGuid();
            }

            var projectId = await Create("A");
            var otherProject = await Create("B");
            using var form = new MultipartFormDataContent();
            using var file = new ByteArrayContent(Encoding.UTF8.GetBytes("time,TR_PRESS,SLRY_RATE\n,[psi],[bpm]\n0,100,80\n1,101,80\n"));
            file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
            form.Add(file, "file", "treatment-01.csv");
            form.Add(new StringContent("0"), "timestampColumn");
            form.Add(new StringContent("RelativeElapsedSeconds"), "timestampFormat");
            CsvChannelMapping[] mappings = [new("TR_PRESS", "psi", "Treating pressure", "kPa")];
            form.Add(new StringContent(JsonSerializer.Serialize(mappings, new JsonSerializerOptions(JsonSerializerDefaults.Web))), "channelMappings");
            form.Add(new StringContent("""
                [{"name":"Derived Pressure","unit":"kPa","operation":"Add","leftChannel":"Treating pressure","rightChannel":"Treating pressure"}]
                """), "calculatedChannels");
            using var import = await client.PostAsync("/api/sessions", form);
            import.EnsureSuccessStatusCode();
            using var imported = JsonDocument.Parse(await import.Content.ReadAsStringAsync());
            var recordingId = imported.RootElement.GetProperty("recordingId").GetGuid();
            var sessionId = imported.RootElement.GetProperty("sessionId").GetGuid();
            var route = $"/api/projects/{projectId}/recordings/{recordingId}";
            Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsync(route, null)).StatusCode);
            Assert.True((await client.DeleteAsync($"/api/sessions/{sessionId}")).IsSuccessStatusCode);
            factory.ClearRecordingCatalog();
            var sessionCount = factory.SessionManager.ActiveSessionCount;
            var createdCount = factory.SessionManager.CreatedSessionCount;

            using var schemaResponse = await client.GetAsync(route + "/triage-channels");
            schemaResponse.EnsureSuccessStatusCode();
            using var schema = JsonDocument.Parse(await schemaResponse.Content.ReadAsStringAsync());
            var channels = schema.RootElement.EnumerateArray().ToDictionary(c => c.GetProperty("name").GetString()!);
            Assert.Equal("kPa", channels["Treating pressure"].GetProperty("unit").GetString());
            Assert.Equal("Numeric", channels["Treating pressure"].GetProperty("valueType").GetString());
            Assert.Equal("kPa", channels["Derived Pressure"].GetProperty("unit").GetString());
            Assert.Equal("Numeric", channels["Derived Pressure"].GetProperty("valueType").GetString());
            Assert.DoesNotContain("TR_PRESS", channels.Keys);
            Assert.Equal(sessionCount, factory.SessionManager.ActiveSessionCount);
            Assert.Equal(createdCount, factory.SessionManager.CreatedSessionCount);
            Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/projects/{otherProject}/recordings/{recordingId}/triage-channels")).StatusCode);

            var request = new { rules = new[] { new { kind = "Condition", name = "  Pressure screening  ", channelName = "Treating pressure", @operator = "GreaterThan", threshold = 693 } } };
            using var result = await client.PostAsJsonAsync(route + "/triage", request);
            result.EnsureSuccessStatusCode();
            using var document = JsonDocument.Parse(await result.Content.ReadAsStringAsync());
            var triage = document.RootElement;
            Assert.Equal("treatment-01.csv", triage.GetProperty("fileName").GetString());
            Assert.Equal("Elapsed", triage.GetProperty("timestampOrigin").GetString());
            Assert.Equal(2L, triage.GetProperty("sampleCount").GetInt64());
            var channel = triage.GetProperty("channels").EnumerateArray().Single(c => c.GetProperty("name").GetString() == "Treating pressure");
            Assert.Equal("kPa", channel.GetProperty("unit").GetString());
            var finding = Assert.Single(triage.GetProperty("ruleResults").EnumerateArray());
            Assert.Equal("Matched", finding.GetProperty("status").GetString());
            Assert.Equal("Pressure screening", finding.GetProperty("name").GetString());
            Assert.Equal("Treating pressure > 693", finding.GetProperty("summary").GetString());
            Assert.Equal(1L, finding.GetProperty("matchCount").GetInt64());
            Assert.Equal(1L, finding.GetProperty("firstSampleSequence").GetInt64());
            Assert.Equal(sessionCount, factory.SessionManager.ActiveSessionCount);
            Assert.Equal(createdCount, factory.SessionManager.CreatedSessionCount);
            Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync($"/api/projects/{otherProject}/recordings/{recordingId}/triage", request)).StatusCode);

            // A modified archive must not be reported as a successfully evaluated treatment.
            var archive = Directory.GetFiles(Path.Combine(root, "A"), "*.csv", SearchOption.AllDirectories).Single();
            await File.AppendAllTextAsync(archive, "2,102,80\n");
            Assert.Equal(HttpStatusCode.Conflict, (await client.GetAsync(route + "/triage-channels")).StatusCode);
            Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync(route + "/triage", request)).StatusCode);
            Assert.Equal(createdCount, factory.SessionManager.CreatedSessionCount);
        }
        finally
        {
            if (Directory.Exists(root)) Directory.Delete(root, recursive: true);
        }
    }
}
