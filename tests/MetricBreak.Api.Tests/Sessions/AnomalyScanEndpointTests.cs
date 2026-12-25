using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class AnomalyScanEndpointTests
{
    [Fact]
    public async Task Scan_GeneratedRegressionRecording_ReturnsTypedEvidenceWithoutChangingSessionState()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = FindRepositoryRoot();
        var importer = new CsvRecordingImporter();
        var fixtures = new[]
        {
            "anomaly-regression.csv",
        };
        var evidenceTypes = new HashSet<string>(StringComparer.Ordinal);

        foreach (var fixture in fixtures)
        {
            var imported = importer.Import(Path.Combine(root, "tests", "fixtures", "recordings", fixture), null, Guid.NewGuid());
            var sessionId = factory.SessionManager.Create(imported);
            using var stateBefore = await client.GetAsync($"/api/sessions/{sessionId}");
            Assert.Equal(HttpStatusCode.OK, stateBefore.StatusCode);
            using var stateBeforeJson = await JsonDocument.ParseAsync(await stateBefore.Content.ReadAsStreamAsync());
            var originalSequence = stateBeforeJson.RootElement.GetProperty("currentSample").GetProperty("sequence").GetInt64();
            var originalSample = imported.Reader.Read(760);

            using var response = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/anomaly-scan", new
            {
                sensitivity = "Balanced",
                maximumSuggestions = 1000,
            });
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var scanJson = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
            var scan = scanJson.RootElement;
            Assert.Equal(imported.Recording.Id, scan.GetProperty("recordingId").GetGuid());
            Assert.Equal("Balanced", scan.GetProperty("sensitivity").GetString());
            Assert.True(scan.GetProperty("samplesAnalyzed").GetInt64() > 0);
            Assert.True(scan.GetProperty("numericChannelsAnalyzed").GetInt32() > 0);
            var returnedCount = scan.GetProperty("suggestions").GetArrayLength();
            var totalCount = scan.GetProperty("totalSuggestionCount").GetInt64();
            var truncated = scan.GetProperty("truncated").GetBoolean();
            Assert.True(totalCount >= returnedCount);
            Assert.Equal(totalCount > returnedCount, truncated);
            Assert.True(returnedCount <= 1000);
            Assert.Equal(totalCount, scan.GetProperty("eligibleSuggestionCount").GetInt64());
            Assert.Equal(totalCount, scan.GetProperty("detectedSuggestionCount").GetInt64());
            Assert.Equal(totalCount, scan.GetProperty("channelCountsByType").EnumerateArray().Sum(item => item.GetProperty("count").GetInt64()));
            Assert.Equal(returnedCount, scan.GetProperty("suggestions").EnumerateArray().Select(item => item.GetProperty("id").GetString()).Distinct().Count());
            Assert.Equal(totalCount - returnedCount, scan.GetProperty("omittedSuggestionCount").GetInt64());
            var typeCounts = scan.GetProperty("countsByType").EnumerateArray().ToArray();
            Assert.Equal(totalCount, typeCounts.Sum(item => item.GetProperty("eligibleCount").GetInt64()));
            Assert.Equal(returnedCount, typeCounts.Sum(item => item.GetProperty("returnedCount").GetInt64()));
            Assert.True(scan.GetProperty("recordingLevelSuggestionCount").GetInt64() >=
                scan.GetProperty("returnedRecordingLevelSuggestionCount").GetInt64());
            if (truncated)
                Assert.True(scan.GetProperty("maximumSeverity").GetDouble() >= 0);

            foreach (var suggestion in scan.GetProperty("suggestions").EnumerateArray())
            {
                var evidenceType = suggestion.GetProperty("evidenceType").GetString();
                Assert.False(string.IsNullOrWhiteSpace(evidenceType));
                evidenceTypes.Add(evidenceType!);
                var evidence = suggestion.GetProperty("evidence");
                Assert.Equal(JsonValueKind.Object, evidence.ValueKind);
                Assert.NotEmpty(evidence.EnumerateObject());
                Assert.InRange(suggestion.GetProperty("severityScore").GetDouble(), 0, 1);
                Assert.InRange(suggestion.GetProperty("confidence").GetDouble(), 0, 1);
                Assert.False(string.IsNullOrWhiteSpace(suggestion.GetProperty("id").GetString()));
                Assert.False(string.IsNullOrWhiteSpace(suggestion.GetProperty("summary").GetString()));
                var breakpointType = suggestion.GetProperty("suggestedBreakpointType");
                var breakpoint = suggestion.GetProperty("suggestedBreakpoint");
                Assert.Equal(breakpointType.ValueKind == JsonValueKind.Null, breakpoint.ValueKind == JsonValueKind.Null);
                if (breakpoint.ValueKind == JsonValueKind.Object)
                    Assert.NotEmpty(breakpoint.EnumerateObject());
            }

            var wellhead = Assert.Single(imported.Channels, channel => channel.Name == "Wellhead_Pressure_psi");
            using var filteredResponse = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/anomaly-scan", new
            {
                anomalyType = "Flatline",
                channelId = wellhead.Id,
                maximumSuggestions = 100,
            });
            Assert.Equal(HttpStatusCode.OK, filteredResponse.StatusCode);
            using var filteredJson = await JsonDocument.ParseAsync(await filteredResponse.Content.ReadAsStreamAsync());
            Assert.Contains(filteredJson.RootElement.GetProperty("suggestions").EnumerateArray(), item =>
                item.GetProperty("channelId").GetGuid() == wellhead.Id &&
                item.GetProperty("startSequence").GetInt64() == 100 && item.GetProperty("endSequence").GetInt64() == 249);
            using var unknownChannel = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/anomaly-scan", new { channelId = Guid.NewGuid() });
            Assert.Equal(HttpStatusCode.BadRequest, unknownChannel.StatusCode);

            using var stateAfter = await client.GetAsync($"/api/sessions/{sessionId}");
            Assert.Equal(HttpStatusCode.OK, stateAfter.StatusCode);
            using var stateAfterJson = await JsonDocument.ParseAsync(await stateAfter.Content.ReadAsStreamAsync());
            Assert.Equal(originalSequence, stateAfterJson.RootElement.GetProperty("currentSample").GetProperty("sequence").GetInt64());
            Assert.Same(originalSample, imported.Reader.Read(760));
        }

        Assert.Contains(nameof(SpikeEvidence), evidenceTypes);
        Assert.Contains(nameof(StepChangeEvidence), evidenceTypes);
        Assert.Contains(nameof(FlatlineEvidence), evidenceTypes);
        Assert.Contains(nameof(ChannelDropoutEvidence), evidenceTypes);
        Assert.Contains(nameof(RecordingGapEvidence), evidenceTypes);
    }

    [Fact]
    public async Task Scan_OptInEpisodesPreserveLegacyResponseAndTypedMembers()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var csv = "Timestamp,Pressure,Rate\n" + string.Join("\n", Enumerable.Range(0, 50).Select(i =>
            $"2026-01-01T00:00:{i:D2}Z," + (i is >= 10 and <= 15 ? "," : $"{i % 7},{i % 9}")));
        using var source = new StringReader(csv);
        var parsed = new CsvTelemetryParser().Parse(source);
        var id = Guid.NewGuid();
        var recording = new Recording(id, "Episodes", new RecordingSource("test.csv", "test-hash", csv.Length), DateTimeOffset.UtcNow);
        var sessionId = factory.SessionManager.Create(new ImportedCsvRecording(recording, parsed.Channels, new CsvTelemetryReader(id, parsed)));
        var url = $"/api/sessions/{sessionId}/anomaly-scan";
        using var legacyResponse = await client.PostAsJsonAsync(url, new { anomalyType = "Dropout", maximumSuggestions = 1 });
        Assert.Equal(HttpStatusCode.OK, legacyResponse.StatusCode);
        using var legacy = await JsonDocument.ParseAsync(await legacyResponse.Content.ReadAsStreamAsync());
        Assert.False(legacy.RootElement.TryGetProperty("episodeGrouping", out _));
        using var groupedResponse = await client.PostAsJsonAsync(url, new { anomalyType = "Dropout", maximumSuggestions = 1, includeEpisodes = true });
        Assert.Equal(HttpStatusCode.OK, groupedResponse.StatusCode);
        using var grouped = await JsonDocument.ParseAsync(await groupedResponse.Content.ReadAsStreamAsync());
        var root = grouped.RootElement;
        Assert.Equal(legacy.RootElement.GetProperty("suggestions").GetRawText(), root.GetProperty("suggestions").GetRawText());
        var grouping = root.GetProperty("episodeGrouping");
        Assert.Equal(2, grouping.GetProperty("processedFindingCount").GetInt32());
        Assert.Equal(2, grouping.GetProperty("returnedFindingCount").GetInt32());
        var episode = Assert.Single(grouping.GetProperty("episodes").EnumerateArray());
        Assert.Equal(10, episode.GetProperty("startSequence").GetInt64());
        Assert.Equal(15, episode.GetProperty("endSequence").GetInt64());
        Assert.Equal(2, episode.GetProperty("channels").GetArrayLength());
        var members = episode.GetProperty("findings").EnumerateArray().ToArray();
        Assert.All(members, member => Assert.Equal("ChannelDropoutEvidence", member.GetProperty("evidenceType").GetString()));
        Assert.Contains(members, member => member.GetRawText() == root.GetProperty("suggestions")[0].GetRawText());
    }

    [Fact]
    public async Task Scan_ExtremeChangesReturnSerializableUnavailableDifferences()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var maximum = double.MaxValue.ToString("R", System.Globalization.CultureInfo.InvariantCulture);
        var rows = Enumerable.Range(0, 80).Select(i =>
            $"2026-01-01T00:{i / 60:D2}:{i % 60:D2}Z,{(i == 40 ? maximum : "-" + maximum)},{(i < 40 ? "-" + maximum : maximum)}");
        var csv = "Timestamp,Spike,Step\n" + string.Join("\n", rows);
        using var text = new StringReader(csv);
        var parsed = new CsvTelemetryParser().Parse(text);
        var id = Guid.NewGuid();
        var recording = new Recording(id, "Extreme test", new RecordingSource("test.csv", "test-hash", csv.Length), DateTimeOffset.UtcNow);
        var sessionId = factory.SessionManager.Create(new ImportedCsvRecording(recording, parsed.Channels, new CsvTelemetryReader(id, parsed)));

        using var response = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/anomaly-scan", new { });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
        var suggestions = json.RootElement.GetProperty("suggestions").EnumerateArray().ToArray();
        var spike = Assert.Single(suggestions, item => item.GetProperty("type").GetString() == "Spike");
        var step = Assert.Single(suggestions, item => item.GetProperty("type").GetString() == "StepChange");
        Assert.Equal(JsonValueKind.Null, spike.GetProperty("evidence").GetProperty("absoluteDeviation").ValueKind);
        Assert.Equal(JsonValueKind.Null, step.GetProperty("evidence").GetProperty("absoluteBaselineDifference").ValueKind);
        Assert.InRange(spike.GetProperty("severityScore").GetDouble(), 0, 1);
        Assert.InRange(step.GetProperty("severityScore").GetDouble(), 0, 1);
    }

    [Fact]
    public async Task Scan_ValidatesOptionsAndRequiresAnOpenReplaySession()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var sessionId = Guid.NewGuid();

        using var missing = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/anomaly-scan", new { });
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);

        using var invalidSensitivity = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/anomaly-scan", new
        {
            sensitivity = "Extreme",
        });
        Assert.Equal(HttpStatusCode.BadRequest, invalidSensitivity.StatusCode);

        using var invalidLimit = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/anomaly-scan", new
        {
            maximumSuggestions = 0,
        });
        Assert.Equal(HttpStatusCode.BadRequest, invalidLimit.StatusCode);

        using var invalidType = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/anomaly-scan", new { anomalyType = "999" });
        Assert.Equal(HttpStatusCode.BadRequest, invalidType.StatusCode);
    }

    [Fact]
    public async Task Scan_OptionalNoiseFiltersSuppressFindingsAndRejectInvalidGates()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = FindRepositoryRoot();
        var imported = new CsvRecordingImporter().Import(Path.Combine(root, "tests", "fixtures", "recordings", "anomaly-regression.csv"), null, Guid.NewGuid());
        var sessionId = factory.SessionManager.Create(imported);
        var url = $"/api/sessions/{sessionId}/anomaly-scan";

        using var baselineResponse = await client.PostAsJsonAsync(url, new { maximumSuggestions = 1000 });
        Assert.Equal(HttpStatusCode.OK, baselineResponse.StatusCode);
        using var baselineJson = await JsonDocument.ParseAsync(await baselineResponse.Content.ReadAsStreamAsync());
        Assert.Equal(0, baselineJson.RootElement.GetProperty("suppressedSuggestionCount").GetInt64());
        var baselineTotal = baselineJson.RootElement.GetProperty("totalSuggestionCount").GetInt64();

        using var idleResponse = await client.PostAsJsonAsync(url, new { maximumSuggestions = 1000, suppressIdleFlatlines = true });
        Assert.Equal(HttpStatusCode.OK, idleResponse.StatusCode);
        using var idleJson = await JsonDocument.ParseAsync(await idleResponse.Content.ReadAsStreamAsync());
        Assert.True(idleJson.RootElement.GetProperty("totalSuggestionCount").GetInt64() <= baselineTotal);
        Assert.True(idleJson.RootElement.GetProperty("suppressedSuggestionCount").GetInt64() >= 0);

        using var invalidDelta = await client.PostAsJsonAsync(url, new { minimumSpikeDelta = -1 });
        Assert.Equal(HttpStatusCode.BadRequest, invalidDelta.StatusCode);
        using var invalidGate = await client.PostAsJsonAsync(url, new
        {
            activeStateGate = new { clauses = new[] { new { channelId = Guid.NewGuid(), @operator = "GreaterThan", threshold = 1 } } },
        });
        Assert.Equal(HttpStatusCode.BadRequest, invalidGate.StatusCode);
        using var edgeGate = await client.PostAsJsonAsync(url, new
        {
            activeStateGate = new { clauses = new[] { new { channelId = imported.Channels[0].Id, @operator = "RisingEdge", threshold = 1 } } },
        });
        Assert.Equal(HttpStatusCode.BadRequest, edgeGate.StatusCode);
    }

    private static string FindRepositoryRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "MetricBreak.slnx")))
            directory = directory.Parent;
        return directory?.FullName ?? throw new DirectoryNotFoundException("Repository root containing MetricBreak.slnx was not found.");
    }
}
