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

            var batchId = Guid.NewGuid();
            var request = new { auditBatchId = batchId, rules = new[] { new { kind = "Condition", name = "  Pressure screening  ", channelName = "Treating pressure", @operator = "GreaterThan", threshold = 693 } } };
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

            // Audit export uses the mapped scan receipt, not a fresh import or a replay session.
            var receiptId = triage.GetProperty("auditReceiptId").GetGuid();
            var auditRequest = new { batchId, receiptIds = new[] { receiptId }, recordingIds = new[] { recordingId } };
            using var report = await client.PostAsJsonAsync($"/api/projects/{projectId}/triage/report.html", auditRequest);
            report.EnsureSuccessStatusCode();
            var html = await report.Content.ReadAsStringAsync();
            Assert.Contains("Well QA/QC Exception Report", html);
            Assert.Contains("Pressure screening", html);
            Assert.Contains("kPa", html);
            Assert.Contains("data-verdict=\"exception\"", html);
            Assert.Contains("class=\"focus\"><td>1</td>", html);
            Assert.DoesNotContain("TR_PRESS", html);
            Assert.Equal(createdCount, factory.SessionManager.CreatedSessionCount);
            Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync($"/api/projects/{projectId}/triage/report.html",
                new { batchId = Guid.NewGuid(), receiptIds = new[] { receiptId }, recordingIds = new[] { recordingId } })).StatusCode);
            Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync($"/api/projects/{projectId}/triage/report.html",
                new { batchId, receiptIds = new[] { receiptId }, recordingIds = new[] { recordingId, Guid.NewGuid() } })).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/triage/manifests/{receiptId}/report.html")).StatusCode);

            // A modified archive must not be reported as a successfully evaluated treatment.
            var archive = Directory.GetFiles(Path.Combine(root, "A"), "*.csv", SearchOption.AllDirectories).Single();
            await File.AppendAllTextAsync(archive, "2,102,80\n");
            Assert.Equal(HttpStatusCode.Conflict, (await client.GetAsync(route + "/triage-channels")).StatusCode);
            Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync(route + "/triage", request)).StatusCode);
            Assert.Equal(createdCount, factory.SessionManager.CreatedSessionCount);
            // A later catalog expansion invalidates the old report request. An explicitly
            // incomplete batch report must keep the additional treatment out of No findings.
            using var extraForm = new MultipartFormDataContent();
            using var extraFile = new ByteArrayContent(Encoding.UTF8.GetBytes("time,Pressure\n0,10\n1,11\n"));
            extraFile.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
            extraForm.Add(extraFile, "file", "unscanned-treatment.csv");
            extraForm.Add(new StringContent("0"), "timestampColumn");
            extraForm.Add(new StringContent("RelativeElapsedSeconds"), "timestampFormat");
            using var extraImport = await client.PostAsync("/api/sessions", extraForm);
            extraImport.EnsureSuccessStatusCode();
            using var extraDoc = JsonDocument.Parse(await extraImport.Content.ReadAsStringAsync());
            var extraId = extraDoc.RootElement.GetProperty("recordingId").GetGuid();
            var extraSession = extraDoc.RootElement.GetProperty("sessionId").GetGuid();
            Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsync($"/api/projects/{projectId}/recordings/{extraId}", null)).StatusCode);
            Assert.True((await client.DeleteAsync($"/api/sessions/{extraSession}")).IsSuccessStatusCode);
            Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync($"/api/projects/{projectId}/triage/report.html", auditRequest)).StatusCode);
            Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync($"/api/projects/{projectId}/triage/report.html",
                new { batchId, receiptIds = new[] { receiptId }, recordingIds = new[] { recordingId, extraId } })).StatusCode);
            var partialBatchId = Guid.NewGuid();
            using var scannedExtra = await client.PostAsJsonAsync($"/api/projects/{projectId}/recordings/{extraId}/triage",
                new { auditBatchId = partialBatchId, rules = new[] { new { kind = "Condition", channelName = "Pressure", @operator = "GreaterThan", threshold = 5 } } });
            scannedExtra.EnsureSuccessStatusCode();
            using var partialScan = JsonDocument.Parse(await scannedExtra.Content.ReadAsStringAsync());
            var extraReceipt = partialScan.RootElement.GetProperty("auditReceiptId").GetGuid();
            using var partial = await client.PostAsJsonAsync($"/api/projects/{projectId}/triage/report.html",
                new { batchId = partialBatchId, receiptIds = new[] { extraReceipt }, recordingIds = new[] { recordingId, extraId } });
            partial.EnsureSuccessStatusCode();
            var partialHtml = await partial.Content.ReadAsStringAsync();
            Assert.Contains("unscanned-treatment.csv", partialHtml);
            Assert.Contains("data-verdict=\"incomplete\"", partialHtml);
            Assert.Contains("No saved result", partialHtml);
            Assert.DoesNotContain("id=\"treatment-1\"", partialHtml);
            Assert.Contains("id=\"treatment-2\"", partialHtml);
        }
        finally
        {
            if (Directory.Exists(root)) Directory.Delete(root, recursive: true);
        }
    }
}
