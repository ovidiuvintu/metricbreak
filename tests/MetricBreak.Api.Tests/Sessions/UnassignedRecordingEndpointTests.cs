using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using MetricBreak.Api.Recordings;
using Microsoft.Extensions.DependencyInjection;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class UnassignedRecordingEndpointTests
{
    private const string Csv = "Timestamp,Pressure\n2026-11-08T10:00:00Z,8500\n2026-11-08T10:00:01Z,8700\n";

    [Fact]
    public async Task StandaloneInvestigationAndAssignment_ToClosedWell_PreserveRecordingIdentity()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-unassigned-tests", Guid.NewGuid().ToString("N"));
        try
        {
            var smith = await CreateClosedWell(client, Path.Combine(root, "Smith"), "Smith 12H", "0112345678");
            var jones = await CreateClosedWell(client, Path.Combine(root, "Jones"), "Jones 4H", "9912345678");
            var (recordingId, sessionId) = await Import(client, "");
            var unassigned = await List(client, "/api/recordings/unassigned");
            var before = Assert.Single(unassigned);
            Assert.Equal(recordingId, before.RecordingId);
            Assert.Empty(before.Metadata!);

            // Save a project-free investigation before assigning; its original
            // recording identity and evidence must still be reopenable afterward.
            using var export = await client.PostAsJsonAsync($"/api/sessions/{sessionId}/export",
                new { name = "Standalone pressure review" });
            Assert.Equal(HttpStatusCode.Created, export.StatusCode);
            using var exported = JsonDocument.Parse(await export.Content.ReadAsStringAsync());
            var investigationId = exported.RootElement.GetProperty("investigationId").GetGuid();

            using var destinations = await client.GetAsync("/api/recordings/well-destinations");
            destinations.EnsureSuccessStatusCode();
            using var wells = JsonDocument.Parse(await destinations.Content.ReadAsStringAsync());
            Assert.Equal(2, wells.RootElement.GetArrayLength());

            var route = $"/api/recordings/{recordingId}/assign";
            using var assigned = await client.PostAsync($"{route}/{smith}", null);
            Assert.Equal(HttpStatusCode.NoContent, assigned.StatusCode);
            Assert.Empty(await List(client, "/api/recordings/unassigned"));
            var after = Assert.Single(await List(client, "/api/recordings"));
            Assert.Equal(before.RecordingId, after.RecordingId);
            Assert.Equal(before.SourceContentHash, after.SourceContentHash);
            Assert.Equal(before.SourceSizeInBytes, after.SourceSizeInBytes);
            Assert.Equal(before.ImportedAtUtc, after.ImportedAtUtc);

            // Same destination is an idempotent retry; a different one must not
            // create a second well association.
            using var retry = await client.PostAsync($"{route}/{smith}", null);
            Assert.Equal(HttpStatusCode.NoContent, retry.StatusCode);
            using var duplicate = await client.PostAsync($"{route}/{jones}", null);
            Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
            using var openedProjects = await client.GetFromJsonAsync<JsonDocument>("/api/projects/open");
            Assert.Empty(openedProjects!.RootElement.EnumerateArray());

            using var reopenedInvestigation = await client.PostAsync($"/api/investigations/{investigationId}/open", null);
            Assert.Equal(HttpStatusCode.Created, reopenedInvestigation.StatusCode);
            using var opened = JsonDocument.Parse(await reopenedInvestigation.Content.ReadAsStringAsync());
            Assert.Equal(recordingId, opened.RootElement.GetProperty("recordingId").GetGuid());

            using var openWell = await client.PostAsJsonAsync("/api/projects/open", new { rootPath = Path.Combine(root, "Smith") });
            openWell.EnsureSuccessStatusCode();
            var saved = Assert.Single(await List(client, $"/api/projects/{smith}/recordings"));
            Assert.Equal(recordingId, saved.RecordingId);
            Assert.Equal(before.SourceContentHash, saved.SourceContentHash);
            Assert.Equal(before.SourceSizeInBytes, saved.SourceSizeInBytes);
            var treatment = saved.TreatmentMetadata!;
            Assert.Equal("Smith 12H", treatment.WellName);
            Assert.Equal("Manual", treatment.DetectionSource);
            Assert.Empty(saved.Metadata!);
            using var replay = await client.PostAsync($"/api/projects/{smith}/recordings/{recordingId}/open", null);
            Assert.Equal(HttpStatusCode.Created, replay.StatusCode);
            using var replayBody = JsonDocument.Parse(await replay.Content.ReadAsStringAsync());
            Assert.Equal(2, replayBody.RootElement.GetProperty("sampleCount").GetInt64());
            Assert.Equal(Csv, File.ReadAllText(Path.Combine(root, "Smith", ".metricbreak", "recordings", $"{recordingId:N}.csv")));

            using var close = await client.PostAsync($"/api/projects/{smith}/close", null);
            Assert.Equal(HttpStatusCode.NoContent, close.StatusCode);
            Assert.Empty(await List(client, "/api/recordings/unassigned"));
        }
        finally { if (Directory.Exists(root)) Directory.Delete(root, true); }
    }

    [Fact]
    public async Task AssignmentRechecksCsvIdentityAndRejectsWrongOrConflictingWell()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-unassigned-identity", Guid.NewGuid().ToString("N"));
        try
        {
            var smith = await CreateClosedWell(client, Path.Combine(root, "Smith"), "Smith 12H", "0112345678");
            var jones = await CreateClosedWell(client, Path.Combine(root, "Jones"), "Jones 4H", "9912345678");
            var (recordingId, _) = await Import(client, "Well_Name,Smith 12H\nWell_API,01-123-45678\n\n");
            using var wrong = await client.PostAsync($"/api/recordings/{recordingId}/assign/{jones}", null);
            Assert.Equal(HttpStatusCode.Conflict, wrong.StatusCode);
            Assert.Equal(recordingId, Assert.Single(await List(client, "/api/recordings/unassigned")).RecordingId);

            using var correct = await client.PostAsync($"/api/recordings/{recordingId}/assign/{smith}", null);
            Assert.Equal(HttpStatusCode.NoContent, correct.StatusCode);
            var (conflicting, _) = await Import(client, "Well_API,0112345678\nWell_API,9912345678\n\n");
            using var rejected = await client.PostAsync($"/api/recordings/{conflicting}/assign/{smith}", null);
            Assert.Equal(HttpStatusCode.Conflict, rejected.StatusCode);
            Assert.Equal(conflicting, Assert.Single(await List(client, "/api/recordings/unassigned")).RecordingId);
        }
        finally { if (Directory.Exists(root)) Directory.Delete(root, true); }
    }

    [Fact]
    public async Task ReviewedAssignmentToClosedWell_PersistsLabelsButDerivesIdentityFromCsv()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-reviewed-assignment", Guid.NewGuid().ToString("N"));
        try
        {
            var alpha = await CreateClosedWell(client, Path.Combine(root, "Alpha"), "Alpha 1H", "0112345678");
            var beta = await CreateClosedWell(client, Path.Combine(root, "Beta"), "Beta 2H", "0212345678");
            var (recordingId, _) = await Import(client, "Well_Name,Beta 2H\nWell_API,02-123-45678\n\n");
            var route = $"/api/recordings/{recordingId}/assign";
            var labels = new { treatmentName = " Stage 17 reviewed ", stageNumber = " 17 ", expectedWellName = "Beta 2H", expectedApiUwi = "0212345678" };
            // A client cannot use descriptive labels to bypass the source match.
            using var wrong = await client.PostAsJsonAsync($"{route}/{alpha}", new { treatmentName = labels.treatmentName, stageNumber = labels.stageNumber });
            Assert.Equal(HttpStatusCode.Conflict, wrong.StatusCode);
            using var stale = await client.PostAsJsonAsync($"{route}/{beta}", new { treatmentName = "Stage 17", expectedWellName = "Beta 2H", expectedApiUwi = "9912345678" });
            Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
            using var invalid = await client.PostAsJsonAsync($"{route}/{beta}", new { treatmentName = " " });
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            Assert.Equal(recordingId, Assert.Single(await List(client, "/api/recordings/unassigned")).RecordingId);

            using var correct = await client.PostAsJsonAsync($"{route}/{beta}", labels);
            Assert.Equal(HttpStatusCode.NoContent, correct.StatusCode);
            using var retry = await client.PostAsJsonAsync($"{route}/{beta}", labels);
            Assert.Equal(HttpStatusCode.NoContent, retry.StatusCode);
            using var changed = await client.PostAsJsonAsync($"{route}/{beta}", new { treatmentName = "Other name" });
            Assert.Equal(HttpStatusCode.Conflict, changed.StatusCode);
            Assert.Empty(await List(client, "/api/recordings/unassigned"));
            using var openedProjects = await client.GetFromJsonAsync<JsonDocument>("/api/projects/open");
            Assert.Empty(openedProjects!.RootElement.EnumerateArray());
            using var open = await client.PostAsJsonAsync("/api/projects/open", new { rootPath = Path.Combine(root, "Beta") });
            open.EnsureSuccessStatusCode();
            var saved = Assert.Single(await List(client, $"/api/projects/{beta}/recordings"));
            var metadata = saved.TreatmentMetadata!;
            Assert.Equal("Stage 17 reviewed", metadata.TreatmentName);
            Assert.Equal("17", metadata.StageNumber);
            Assert.Equal("Beta 2H", metadata.WellName);
            Assert.Equal("0212345678", metadata.ApiUwi);
            Assert.Equal("Beta 2H", metadata.DetectedWellName);
            Assert.Equal("0212345678", metadata.DetectedApiUwi);
            Assert.Equal("Verified", metadata.IdentityStatus);
        }
        finally { if (Directory.Exists(root)) Directory.Delete(root, true); }
    }

    [Fact]
    public async Task UnassignedList_ExcludesExistingProjectMembershipAndFailsClosedOnUnreadableManifest()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-unassigned-catalog", Guid.NewGuid().ToString("N"));
        try
        {
            var target = Path.Combine(root, "Smith");
            var smith = await CreateClosedWell(client, target, "Smith 12H", "0112345678");
            var (recordingId, _) = await Import(client, "");
            using var open = await client.PostAsJsonAsync("/api/projects/open", new { rootPath = target });
            open.EnsureSuccessStatusCode();
            using var attach = await client.PostAsync($"/api/projects/{smith}/recordings/{recordingId}", null);
            Assert.Equal(HttpStatusCode.NoContent, attach.StatusCode);
            using var close = await client.PostAsync($"/api/projects/{smith}/close", null);
            Assert.Equal(HttpStatusCode.NoContent, close.StatusCode);
            Assert.Empty(await List(client, "/api/recordings/unassigned"));
            File.WriteAllText(Path.Combine(target, ".metricbreak", "project.mbproj.json"), "corrupt");
            using var list = await client.GetAsync("/api/recordings/unassigned");
            Assert.Equal(HttpStatusCode.Conflict, list.StatusCode);
        }
        finally { if (Directory.Exists(root)) Directory.Delete(root, true); }
    }

    [Fact]
    public async Task AssignmentRejectsTamperedCatalogArchive_AndDoesNotPublishMembership()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-unassigned-integrity", Guid.NewGuid().ToString("N"));
        try
        {
            var smith = await CreateClosedWell(client, root, "Smith 12H", "0112345678");
            var (recordingId, _) = await Import(client, "");
            var catalog = factory.Services.GetRequiredService<RecordingCatalogStore>();
            Assert.True(catalog.TryGet(recordingId, out var entry));
            File.AppendAllText(catalog.GetArchiveFilePath(entry!), "\n");
            using var response = await client.PostAsync($"/api/recordings/{recordingId}/assign/{smith}", null);
            Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
            Assert.Equal(recordingId, Assert.Single(await List(client, "/api/recordings/unassigned")).RecordingId);
            Assert.Empty(Directory.EnumerateFiles(Path.Combine(root, ".metricbreak", "recordings")));
        }
        finally { if (Directory.Exists(root)) Directory.Delete(root, true); }
    }

    private static async Task<Guid> CreateClosedWell(HttpClient client, string root, string name, string api)
    {
        using var response = await client.PostAsJsonAsync("/api/projects", new { rootPath = root, projectName = name, apiUwi = api });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var id = json.RootElement.GetProperty("projectId").GetGuid();
        using var close = await client.PostAsync($"/api/projects/{id}/close", null);
        Assert.Equal(HttpStatusCode.NoContent, close.StatusCode);
        return id;
    }

    private static async Task<(Guid RecordingId, Guid SessionId)> Import(HttpClient client, string metadata)
    {
        using var form = new MultipartFormDataContent();
        form.Add(new StringContent(metadata + Csv), "file", "recording.csv");
        using var response = await client.PostAsync("/api/sessions", form);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return (json.RootElement.GetProperty("recordingId").GetGuid(), json.RootElement.GetProperty("sessionId").GetGuid());
    }

    private static async Task<RecordingCatalogItemResponse[]> List(HttpClient client, string path)
    {
        using var response = await client.GetAsync(path);
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("recordings")
            .Deserialize<RecordingCatalogItemResponse[]>(new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
    }
}
