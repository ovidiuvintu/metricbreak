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
            Assert.NotEqual(Guid.Empty, scan.RootElement.GetProperty("manifestId").GetGuid());
            Assert.Matches("^[0-9a-f]{64}$", scan.RootElement.GetProperty("rulesVersion").GetString() ?? "");
            Assert.False(string.IsNullOrWhiteSpace(scan.RootElement.GetProperty("parserVersion").GetString()));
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
    public async Task ScanFolder_RulesVersion_IsReturned()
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

            using var firstResponse = await client.PostAsync(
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
            var firstBody = await firstResponse.Content.ReadAsStringAsync();
            Assert.Equal(HttpStatusCode.OK, firstResponse.StatusCode);

            using var secondResponse = await client.PostAsync(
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
            var secondBody = await secondResponse.Content.ReadAsStringAsync();
            Assert.Equal(HttpStatusCode.OK, secondResponse.StatusCode);

            using var first = JsonDocument.Parse(firstBody);
            using var second = JsonDocument.Parse(secondBody);

            var firstRulesVersion = first.RootElement.GetProperty("rulesVersion").GetString();
            var secondRulesVersion = second.RootElement.GetProperty("rulesVersion").GetString();

            Assert.False(string.IsNullOrWhiteSpace(firstRulesVersion));
            Assert.False(string.IsNullOrWhiteSpace(secondRulesVersion));
            Assert.Equal(firstRulesVersion, secondRulesVersion);
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task AuditReport_UsesSavedEvidenceAndExpandsOnlyFlaggedTreatments()
    {
        var folder = CreateFolder();
        try
        {
            // One flagged treatment with distinct pressure values,
            // one fully evaluated clean treatment, one unreadable treatment.
            await File.WriteAllTextAsync(Path.Combine(folder, "001-exception.csv"),
                "Timestamp,Treating pressure,Slurry rate\n,[psi],[bpm]\n2026-11-08T10:00:00Z,100,80\n2026-11-08T10:00:01Z,200,72\n2026-11-08T10:00:02Z,300,71\n2026-11-08T10:00:03Z,110,80\n");
            await File.WriteAllTextAsync(Path.Combine(folder, "002-clear.csv"),
                "Timestamp,Treating pressure,Slurry rate\n,[psi],[bpm]\n2026-11-08T10:00:00Z,100,80\n2026-11-08T10:00:01Z,110,80\n");
            await File.WriteAllTextAsync(Path.Combine(folder, "003-failed.csv"), "");
            using var factory = new MetricBreakApiFactory();
            using var client = factory.CreateClient();

            async Task<(Guid Id, string Hash)> Scan(double threshold)
            {
                using var response = await client.PostAsync("/api/triage/scans", Json(new
                {
                    folderPath = folder,
                    rules = new[] { new { kind = "Condition", channelName = "Treating pressure", @operator = "GreaterThan", threshold, name = "<vendor review>" } },
                }));
                response.EnsureSuccessStatusCode();
                using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
                return (json.RootElement.GetProperty("manifestId").GetGuid(), json.RootElement.GetProperty("rulesVersion").GetString()!);
            }

            var scan = await Scan(150);
            var other = await Scan(250);
            Assert.NotEqual(scan.Hash, other.Hash);
            // Historical evidence must not change after the original CSV changes.
            await File.WriteAllTextAsync(Path.Combine(folder, "001-exception.csv"), "Timestamp,Pressure\n2026-11-08T10:00:00Z,99999\n");
            using var response = await client.GetAsync($"/api/triage/manifests/{scan.Id}/report.html");
            response.EnsureSuccessStatusCode();
            Assert.Equal("text/html", response.Content.Headers.ContentType?.MediaType);
            Assert.Contains("qaqc-report.html", response.Content.Headers.ContentDisposition?.FileNameStar ?? response.Content.Headers.ContentDisposition?.FileName ?? "");
            var html = await response.Content.ReadAsStringAsync();
            Assert.Contains("data-verdict=\"exception\"", html);
            Assert.Contains("data-verdict=\"clear\"", html);
            Assert.Contains("data-verdict=\"incomplete\"", html);
            Assert.Contains("001-exception.csv", html);
            Assert.Contains("002-clear.csv", html);
            Assert.Contains("003-failed.csv", html);
            Assert.Contains("Treating pressure: 200 – 300 psi (2 hit readings)", WebUtility.HtmlDecode(html));
            Assert.Contains("class=\"focus\"><td>1</td>", html);
            Assert.Contains("&lt;vendor review&gt;", html);
            Assert.DoesNotContain("<vendor review>", html);
            Assert.DoesNotContain("<td>99999</td>", html);
            Assert.Contains("<svg", html);
            Assert.Contains("Slurry rate", html);
            Assert.Contains("href=\"#treatment-1\"", html);
            Assert.Contains("id=\"treatment-1\"", html);
            Assert.DoesNotContain("id=\"treatment-2\"", html);
            Assert.DoesNotContain("id=\"treatment-3\"", html);
            Assert.DoesNotContain("<script", html);
            Assert.Contains("not a certification of compliance", html);
            Assert.Contains("Applied QA/QC rules", html);
            Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/triage/manifests/{Guid.NewGuid()}/report.html")).StatusCode);
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task AuditReport_NoEnabledRulesNeverProducesNoFindingsVerdict()
    {
        var folder = CreateFolder();
        try
        {
            await File.WriteAllTextAsync(Path.Combine(folder, "metadata.csv"), "Timestamp,Pressure\n0,100\n1,110\n");
            using var factory = new MetricBreakApiFactory();
            using var client = factory.CreateClient();
            using var response = await client.PostAsync("/api/triage/scans", Json(new { folderPath = folder }));
            response.EnsureSuccessStatusCode();
            using var scan = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            using var report = await client.GetAsync($"/api/triage/manifests/{scan.RootElement.GetProperty("manifestId").GetGuid()}/report.html");
            report.EnsureSuccessStatusCode();
            var html = await report.Content.ReadAsStringAsync();
            Assert.Contains("data-verdict=\"incomplete\"", html);
            Assert.Contains("Metadata only: no enabled rules.", html);
            Assert.DoesNotContain("data-verdict=\"clear\"", html);
            Assert.DoesNotContain("<svg", html);
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task StaleCheck_ReportsUnchangedChangedAndMissingFiles()
    {
        var folder = CreateFolder();
        try
        {
            var unchangedPath = Path.Combine(folder, "a.csv");
            var changedPath = Path.Combine(folder, "b.csv");
            var missingPath = Path.Combine(folder, "c.csv");

            File.WriteAllText(unchangedPath, """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,10
                """);
            File.WriteAllText(changedPath, """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,20
                """);
            File.WriteAllText(missingPath, """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,30
                """);

            using var factory = new MetricBreakApiFactory();
            using var client = factory.CreateClient();

            using var scanResponse = await client.PostAsync(
                "/api/triage/scans",
                Json(new { folderPath = folder }));
            var scanBody = await scanResponse.Content.ReadAsStringAsync();

            Assert.Equal(HttpStatusCode.OK, scanResponse.StatusCode);
            using var scan = JsonDocument.Parse(scanBody);
            var manifestId = scan.RootElement.GetProperty("manifestId").GetGuid();

            File.AppendAllText(changedPath, "2026-11-08T10:00:01Z,21\n");
            File.Delete(missingPath);

            using var staleResponse = await client.PostAsync(
                "/api/triage/stale-check",
                Json(new { manifestId }));
            var staleBody = await staleResponse.Content.ReadAsStringAsync();

            Assert.Equal(HttpStatusCode.OK, staleResponse.StatusCode);
            using var stale = JsonDocument.Parse(staleBody);
            var files = stale.RootElement.GetProperty("files").EnumerateArray().ToArray();

            var unchanged = files.Single(file =>
                string.Equals(file.GetProperty("filePath").GetString(), unchangedPath, StringComparison.OrdinalIgnoreCase));
            Assert.False(unchanged.GetProperty("isStale").GetBoolean());

            var changed = files.Single(file =>
                string.Equals(file.GetProperty("filePath").GetString(), changedPath, StringComparison.OrdinalIgnoreCase));
            Assert.True(changed.GetProperty("isStale").GetBoolean());
            Assert.Equal("SizeChanged", changed.GetProperty("reason").GetString());

            var missing = files.Single(file =>
                string.Equals(file.GetProperty("filePath").GetString(), missingPath, StringComparison.OrdinalIgnoreCase));
            Assert.False(missing.GetProperty("isStale").GetBoolean());
            Assert.Equal(JsonValueKind.Null, missing.GetProperty("reason").ValueKind);
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task GetManifest_ReturnsSavedScanSnapshot()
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

            using var scanResponse = await client.PostAsync(
                "/api/triage/scans",
                Json(new { folderPath = folder }));
            var scanBody = await scanResponse.Content.ReadAsStringAsync();

            Assert.Equal(HttpStatusCode.OK, scanResponse.StatusCode);
            using var scan = JsonDocument.Parse(scanBody);
            var manifestId = scan.RootElement.GetProperty("manifestId").GetGuid();

            using var manifestResponse = await client.GetAsync($"/api/triage/manifests/{manifestId}");
            var manifestBody = await manifestResponse.Content.ReadAsStringAsync();

            Assert.Equal(HttpStatusCode.OK, manifestResponse.StatusCode);
            using var manifest = JsonDocument.Parse(manifestBody);
            Assert.Equal(manifestId, manifest.RootElement.GetProperty("manifestId").GetGuid());
            Assert.Equal(scan.RootElement.GetProperty("scannedAtUtc").GetString(), manifest.RootElement.GetProperty("scannedAtUtc").GetString());
            Assert.Equal(scan.RootElement.GetProperty("rulesVersion").GetString(), manifest.RootElement.GetProperty("rulesVersion").GetString());
            Assert.Equal(scan.RootElement.GetProperty("parserVersion").GetString(), manifest.RootElement.GetProperty("parserVersion").GetString());
            Assert.Equal(scan.RootElement.GetProperty("folderPath").GetString(), manifest.RootElement.GetProperty("folderPath").GetString());
            var scanFiles = scan.RootElement.GetProperty("files").EnumerateArray().ToArray();
            var manifestFiles = manifest.RootElement.GetProperty("files").EnumerateArray().ToArray();
            Assert.Equal(scanFiles.Length, manifestFiles.Length);
            Assert.Equal(scanFiles[0].GetProperty("filePath").GetString(), manifestFiles[0].GetProperty("filePath").GetString());
            Assert.Equal(scanFiles[0].GetProperty("status").GetString(), manifestFiles[0].GetProperty("status").GetString());
            Assert.Equal(scanFiles[0].GetProperty("sampleCount").GetInt32(), manifestFiles[0].GetProperty("sampleCount").GetInt32());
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
    public async Task ScanFiles_OpensTheChosenCsvFromTheSavedCopy()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var content = new MultipartFormDataContent();
        content.Add(Csv("""
            Timestamp,Pressure
            2026-11-08T10:00:00Z,10
            2026-11-08T10:00:01Z,20
            """), "files", "pump.csv");

        using var scanResponse = await client.PostAsync("/api/triage/scans/files", content);
        Assert.Equal(HttpStatusCode.OK, scanResponse.StatusCode);
        using var scan = JsonDocument.Parse(await scanResponse.Content.ReadAsStringAsync());
        var manifestId = scan.RootElement.GetProperty("manifestId").GetGuid();

        using var openResponse = await client.PostAsync(
            "/api/triage/uploads/open",
            Json(new
            {
                manifestId,
                filePath = "pump.csv",
                initialSequence = 1L,
            }));
        Assert.Equal(HttpStatusCode.Created, openResponse.StatusCode);
        using var opened = JsonDocument.Parse(await openResponse.Content.ReadAsStringAsync());
        Assert.Equal(2, opened.RootElement.GetProperty("sampleCount").GetInt32());
        Assert.Equal("pump", opened.RootElement.GetProperty("recordingName").GetString());

        using var staleResponse = await client.PostAsync(
            "/api/triage/stale-check",
            Json(new { manifestId }));
        Assert.Equal(HttpStatusCode.OK, staleResponse.StatusCode);
        using var stale = JsonDocument.Parse(await staleResponse.Content.ReadAsStringAsync());
        var staleFile = Assert.Single(stale.RootElement.GetProperty("files").EnumerateArray());
        Assert.False(staleFile.GetProperty("isStale").GetBoolean());

        using var missing = await client.PostAsync(
            "/api/triage/uploads/open",
            Json(new
            {
                manifestId,
                filePath = "other.csv",
            }));
        Assert.Equal(HttpStatusCode.Conflict, missing.StatusCode);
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
                            name = "Pressure screening",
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
            Assert.Equal("Pressure screening", rule.GetProperty("name").GetString());
            Assert.Equal("Pressure > 11", rule.GetProperty("summary").GetString());
            Assert.Equal(1, rule.GetProperty("matchCount").GetInt32());

            var manifestId = scan.RootElement.GetProperty("manifestId").GetGuid();
            using var savedResponse = await client.GetAsync($"/api/triage/manifests/{manifestId}");
            savedResponse.EnsureSuccessStatusCode();
            using var saved = JsonDocument.Parse(await savedResponse.Content.ReadAsStringAsync());
            var savedFile = Assert.Single(saved.RootElement.GetProperty("files").EnumerateArray());
            var savedRule = Assert.Single(savedFile.GetProperty("ruleResults").EnumerateArray());
            Assert.Equal("Pressure screening", savedRule.GetProperty("name").GetString());
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task OpenFile_SeeksToRequestedInitialSequence()
    {
        var folder = CreateFolder();
        try
        {
            var filePath = Path.Combine(folder, "pump.csv");
            File.WriteAllText(filePath, """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,10
                2026-11-08T10:00:01Z,12
                2026-11-08T10:00:02Z,15
                """);

            using var factory = new MetricBreakApiFactory();
            using var client = factory.CreateClient();
            var manifestId = await ScanFolderAndGetManifestId(client, folder);

            using var openResponse = await client.PostAsync(
                "/api/triage/open",
                Json(new { manifestId, filePath, initialSequence = 1 }));
            var openBody = await openResponse.Content.ReadAsStringAsync();

            Assert.Equal(HttpStatusCode.Created, openResponse.StatusCode);
            using var opened = JsonDocument.Parse(openBody);
            var sessionId = opened.RootElement.GetProperty("sessionId").GetGuid();

            using var stateResponse = await client.GetAsync($"/api/sessions/{sessionId}");
            var stateBody = await stateResponse.Content.ReadAsStringAsync();
            Assert.Equal(HttpStatusCode.OK, stateResponse.StatusCode);

            using var state = JsonDocument.Parse(stateBody);
            Assert.Equal(1, state.RootElement
                .GetProperty("currentSample")
                .GetProperty("sequence")
                .GetInt32());
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task OpenFile_RejectsOutOfRangeInitialSequence()
    {
        var folder = CreateFolder();
        try
        {
            var filePath = Path.Combine(folder, "pump.csv");
            File.WriteAllText(filePath, """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,10
                """);

            using var factory = new MetricBreakApiFactory();
            using var client = factory.CreateClient();
            var manifestId = await ScanFolderAndGetManifestId(client, folder);

            using var response = await client.PostAsync(
                "/api/triage/open",
                Json(new { manifestId, filePath, initialSequence = 5 }));
            var body = await response.Content.ReadAsStringAsync();

            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Contains("outside the recording", body, StringComparison.OrdinalIgnoreCase);
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task ScanThenOpen_OpensAtFirstRelevantMatch()
    {
        var folder = CreateFolder();
        try
        {
            var filePath = Path.Combine(folder, "pump.csv");
            File.WriteAllText(filePath, """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,10
                2026-11-08T10:00:01Z,12
                2026-11-08T10:00:02Z,15
                """);

            using var factory = new MetricBreakApiFactory();
            using var client = factory.CreateClient();

            using var scanResponse = await client.PostAsync(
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
            var scanBody = await scanResponse.Content.ReadAsStringAsync();
            Assert.Equal(HttpStatusCode.OK, scanResponse.StatusCode);

            using var scan = JsonDocument.Parse(scanBody);
            var file = Assert.Single(scan.RootElement.GetProperty("files").EnumerateArray());
            var firstSequence = file.GetProperty("firstRuleSampleSequence").GetInt64();

            using var openResponse = await client.PostAsync(
                "/api/triage/open",
                Json(new { manifestId = scan.RootElement.GetProperty("manifestId").GetGuid(), filePath, initialSequence = firstSequence }));
            var openBody = await openResponse.Content.ReadAsStringAsync();
            Assert.Equal(HttpStatusCode.Created, openResponse.StatusCode);

            using var opened = JsonDocument.Parse(openBody);
            var sessionId = opened.RootElement.GetProperty("sessionId").GetGuid();

            using var stateResponse = await client.GetAsync($"/api/sessions/{sessionId}");
            var stateBody = await stateResponse.Content.ReadAsStringAsync();
            Assert.Equal(HttpStatusCode.OK, stateResponse.StatusCode);

            using var state = JsonDocument.Parse(stateBody);
            Assert.Equal(firstSequence, state.RootElement
                .GetProperty("currentSample")
                .GetProperty("sequence")
                .GetInt64());
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task ScanFilesThenImportAndSeek_OpensAtFirstRelevantMatch()
    {
        const string csv = """
            Timestamp,Pressure
            2026-11-08T10:00:00Z,10
            2026-11-08T10:00:01Z,12
            2026-11-08T10:00:02Z,15
            """;

        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();

        using var scanContent = new MultipartFormDataContent();
        scanContent.Add(Csv(csv), "files", "pump.csv");
        scanContent.Add(new StringContent("""
            [
              {
                "kind": "Condition",
                "channelName": "Pressure",
                "operator": "GreaterThan",
                "threshold": 11
              }
            ]
            """, Encoding.UTF8, "application/json"), "rules");

        using var scanResponse = await client.PostAsync("/api/triage/scans/files", scanContent);
        var scanBody = await scanResponse.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, scanResponse.StatusCode);

        using var scan = JsonDocument.Parse(scanBody);
        var file = Assert.Single(scan.RootElement.GetProperty("files").EnumerateArray());
        var firstSequence = file.GetProperty("firstRuleSampleSequence").GetInt64();
        Assert.Equal(1, firstSequence);

        using var importContent = new MultipartFormDataContent();
        importContent.Add(Csv(csv), "file", "pump.csv");

        using var createSessionResponse = await client.PostAsync("/api/sessions", importContent);
        var createBody = await createSessionResponse.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.Created, createSessionResponse.StatusCode);

        using var createJson = JsonDocument.Parse(createBody);
        var sessionId = createJson.RootElement.GetProperty("sessionId").GetGuid();

        using var seekResponse = await client.PostAsync(
            $"/api/sessions/{sessionId}/seek",
            Json(new { sequenceNumber = firstSequence }));
        var seekBody = await seekResponse.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, seekResponse.StatusCode);

        using var seekJson = JsonDocument.Parse(seekBody);
        Assert.Equal(firstSequence, seekJson.RootElement
            .GetProperty("session")
            .GetProperty("currentSample")
            .GetProperty("sequence")
            .GetInt64());
    }

    [Fact]
    public async Task OpenFile_RejectsAnExistingPathNotSavedWithTheScan()
    {
        var folder = CreateFolder();
        try
        {
            var filePath = Path.Combine(folder, "private.csv");
            File.WriteAllText(filePath, "Timestamp,Pressure\n2026-11-08T10:00:00Z,10\n");

            using var factory = new MetricBreakApiFactory();
            using var client = factory.CreateClient();
            using var response = await client.PostAsync(
                "/api/triage/open",
                Json(new { manifestId = Guid.NewGuid(), filePath }));
            var body = await response.Content.ReadAsStringAsync();

            Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
            Assert.Contains("UploadNotFound", body, StringComparison.Ordinal);
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task OpenFile_UsesSavedScanSnapshot_WhenSourceChangesAfterScan()
    {
        var folder = CreateFolder();
        try
        {
            var filePath = Path.Combine(folder, "pump.csv");
            File.WriteAllText(filePath, """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,10
                """);

            using var factory = new MetricBreakApiFactory();
            using var client = factory.CreateClient();
            var manifestId = await ScanFolderAndGetManifestId(client, folder);

            File.AppendAllText(filePath, "2026-11-08T10:00:01Z,12\n");

            using var response = await client.PostAsync(
                "/api/triage/open",
                Json(new { manifestId, filePath }));
            var body = await response.Content.ReadAsStringAsync();

            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            using var opened = JsonDocument.Parse(body);
            Assert.Equal(1, opened.RootElement.GetProperty("sampleCount").GetInt32());
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task OpenFile_UsesSavedScanSnapshot_WhenSourceChangesAfterScanAndMetadataIsOmitted()
    {
        var folder = CreateFolder();
        try
        {
            var filePath = Path.Combine(folder, "pump.csv");
            File.WriteAllText(
                filePath,
                "Timestamp,Pressure\n2026-11-08T10:00:00Z,10\n2026-11-08T10:00:01Z,12\n");

            using var factory = new MetricBreakApiFactory();
            using var client = factory.CreateClient();
            var manifestId = await ScanFolderAndGetManifestId(client, folder);
            File.WriteAllText(
                filePath,
                "Timestamp,Pressure\n2026-11-08T10:00:00Z,10\n2026-11-08T10:00:01Z,12\n2026-11-08T10:00:02Z,15\n");

            using var openResponse = await client.PostAsync(
                "/api/triage/open",
                Json(new { manifestId, filePath }));
            var openBody = await openResponse.Content.ReadAsStringAsync();

            Assert.Equal(HttpStatusCode.Created, openResponse.StatusCode);
            using var opened = JsonDocument.Parse(openBody);
            Assert.Equal(2, opened.RootElement.GetProperty("sampleCount").GetInt32());
            var sessionId = opened.RootElement.GetProperty("sessionId").GetGuid();

            using var stateResponse = await client.GetAsync($"/api/sessions/{sessionId}");
            var stateBody = await stateResponse.Content.ReadAsStringAsync();
            Assert.Equal(HttpStatusCode.OK, stateResponse.StatusCode);

            using var state = JsonDocument.Parse(stateBody);
            Assert.Equal(0, state.RootElement
                .GetProperty("currentSample")
                .GetProperty("sequence")
                .GetInt32());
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
    public async Task ScanFolder_MissingRows_MatchesTheImpliedGap()
    {
        var folder = CreateFolder();
        try
        {
            File.WriteAllText(Path.Combine(folder, "holes.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,1
                2026-11-08T10:00:01Z,1
                2026-11-08T10:00:02Z,1
                2026-11-08T10:00:03Z,1
                2026-11-08T10:00:04Z,1
                2026-11-08T10:00:07Z,1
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
                        new { kind = "MissingRows", sampleCount = 2 },
                    },
                }));
            var body = await response.Content.ReadAsStringAsync();

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var scan = JsonDocument.Parse(body);
            var file = Assert.Single(scan.RootElement.GetProperty("files").EnumerateArray());
            Assert.Equal(1, file.GetProperty("matchedRuleCount").GetInt32());
            var result = Assert.Single(file.GetProperty("ruleResults").EnumerateArray());
            Assert.Equal("Matched", result.GetProperty("status").GetString());
            Assert.Equal(2, result.GetProperty("matchCount").GetInt32());
            Assert.Equal(5, result.GetProperty("firstSampleSequence").GetInt32());
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task ScanFolder_MissingRows_RejectsACountBelowOne()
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
                    new { kind = "MissingRows", sampleCount = 0 },
                },
            }));
        var body = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("missing-row count", body, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task ScanFolder_DuplicateTimestampsAndFrozenChannel_Match()
    {
        var folder = CreateFolder();
        try
        {
            File.WriteAllText(Path.Combine(folder, "stuck.csv"), """
                Timestamp,Pressure
                2026-11-08T10:00:00Z,5
                2026-11-08T10:00:01Z,5
                2026-11-08T10:00:02Z,5
                2026-11-08T10:00:03Z,5
                2026-11-08T10:00:03Z,9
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
                        new { kind = "DuplicateTimestamps", sampleCount = 1 },
                        new { kind = "FrozenChannel", channelName = "Pressure", minimumSeconds = 2 },
                    },
                }));
            var body = await response.Content.ReadAsStringAsync();

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var scan = JsonDocument.Parse(body);
            var file = Assert.Single(scan.RootElement.GetProperty("files").EnumerateArray());
            Assert.Equal(2, file.GetProperty("matchedRuleCount").GetInt32());
            Assert.Equal(0, file.GetProperty("firstRuleSampleSequence").GetInt32());
            var results = file.GetProperty("ruleResults").EnumerateArray().ToArray();
            Assert.Equal("Matched", results[0].GetProperty("status").GetString());
            Assert.Equal(4, results[0].GetProperty("firstSampleSequence").GetInt32());
            Assert.Equal("Matched", results[1].GetProperty("status").GetString());
            Assert.Equal(0, results[1].GetProperty("firstSampleSequence").GetInt32());
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task ScanFolder_DuplicateTimestamps_RejectsACountBelowOne()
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
                    new { kind = "DuplicateTimestamps", sampleCount = 0 },
                },
            }));
        var body = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("duplicate-timestamp count", body, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task ScanFolder_FrozenChannel_RejectsADurationOfZero()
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
                    new { kind = "FrozenChannel", channelName = "Pressure", minimumSeconds = 0 },
                },
            }));
        var body = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("duration greater than zero", body, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task ScanFolder_FrozenRow_MatchesAnUnchangedSample()
    {
        var folder = CreateFolder();
        try
        {
            File.WriteAllText(Path.Combine(folder, "frozen.csv"), """
                Timestamp,Pressure,Valve
                2026-11-08T10:00:00Z,5,true
                2026-11-08T10:00:01Z,5,true
                2026-11-08T10:00:02Z,5,true
                2026-11-08T10:00:03Z,5,true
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
                        new { kind = "FrozenRow", minimumSeconds = 2 },
                    },
                }));
            var body = await response.Content.ReadAsStringAsync();

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var scan = JsonDocument.Parse(body);
            var file = Assert.Single(scan.RootElement.GetProperty("files").EnumerateArray());
            var result = Assert.Single(file.GetProperty("ruleResults").EnumerateArray());
            Assert.Equal("Matched", result.GetProperty("status").GetString());
            Assert.Equal(0, result.GetProperty("firstSampleSequence").GetInt32());
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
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

    private static async Task<Guid> ScanFolderAndGetManifestId(HttpClient client, string folder)
    {
        using var response = await client.PostAsync("/api/triage/scans", Json(new { folderPath = folder }));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var scan = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return scan.RootElement.GetProperty("manifestId").GetGuid();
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
