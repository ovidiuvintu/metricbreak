using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using MetricBreak.Domain.Anomalies;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class AnomalyScanEndpointTests
{
    [Fact]
    public async Task Scan_BundledRecordings_ReturnsTypedEvidenceWithoutChangingSessionState()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = FindRepositoryRoot();
        var importer = new CsvRecordingImporter();
        var fixtures = new[]
        {
            "synthetic_frac_job_log_3hr_anomalies.csv",
            "synthetic_frac_job_log_multi_faults_8hr.csv",
        };
        var evidenceTypes = new HashSet<string>(StringComparer.Ordinal);

        foreach (var fixture in fixtures)
        {
            var imported = importer.Import(Path.Combine(root, "samples", fixture), null, Guid.NewGuid());
            var sessionId = factory.SessionManager.Create(imported);
            using var stateBefore = await client.GetAsync($"/api/sessions/{sessionId}");
            Assert.Equal(HttpStatusCode.OK, stateBefore.StatusCode);
            using var stateBeforeJson = await JsonDocument.ParseAsync(await stateBefore.Content.ReadAsStreamAsync());
            var originalSequence = stateBeforeJson.RootElement.GetProperty("currentSample").GetProperty("sequence").GetInt64();
            var originalSample = imported.Reader.Read(5520);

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

            using var stateAfter = await client.GetAsync($"/api/sessions/{sessionId}");
            Assert.Equal(HttpStatusCode.OK, stateAfter.StatusCode);
            using var stateAfterJson = await JsonDocument.ParseAsync(await stateAfter.Content.ReadAsStreamAsync());
            Assert.Equal(originalSequence, stateAfterJson.RootElement.GetProperty("currentSample").GetProperty("sequence").GetInt64());
            Assert.Same(originalSample, imported.Reader.Read(5520));
        }

        Assert.Contains(nameof(SpikeEvidence), evidenceTypes);
        Assert.Contains(nameof(FlatlineEvidence), evidenceTypes);
        Assert.Contains(nameof(StepChangeEvidence), evidenceTypes);
        Assert.Contains(nameof(ChannelDropoutEvidence), evidenceTypes);
        Assert.Contains(nameof(RecordingGapEvidence), evidenceTypes);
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
    }

    private static string FindRepositoryRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "MetricBreak.slnx")))
            directory = directory.Parent;
        return directory?.FullName ?? throw new DirectoryNotFoundException("Repository root containing MetricBreak.slnx was not found.");
    }
}
