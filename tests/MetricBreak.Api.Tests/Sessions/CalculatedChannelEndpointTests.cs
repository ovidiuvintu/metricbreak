using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using MetricBreak.Domain.Calculations;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class CalculatedChannelEndpointTests
{
    private const string Csv = "Timestamp,Pressure,Rate,Running\n2026-11-15T10:00:00Z,4080,10,true\n2026-11-15T10:00:01Z,4080,20,false\n2026-11-15T10:00:02Z,4080,30,true\n2026-11-15T10:00:03Z,4080,0,false\n";

    [Fact]
    public async Task ImportAndReopen_PreserveDerivedChannelsAndEvidence()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var definition = new CalculatedChannel("HHP", "hp", "Multiply", "Pressure", "Rate", 1d / 40.8);
        using var form = Form([definition]);
        using var imported = await client.PostAsync("/api/sessions", form);
        Assert.Equal(HttpStatusCode.Created, imported.StatusCode);
        using var json = await Read(imported);
        var session = json.RootElement.GetProperty("sessionId").GetGuid();
        var recording = json.RootElement.GetProperty("recordingId").GetGuid();
        var id = await FindCalculated(client, session);
        await CheckSample(client, session, id);

        using var breakpoint = await client.PostAsJsonAsync($"/api/sessions/{session}/breakpoints",
            new { channelId = id, @operator = "GreaterThan", threshold = 1500d });
        Assert.Equal(HttpStatusCode.Created, breakpoint.StatusCode);
        using var forward = await client.PostAsync($"/api/sessions/{session}/continue", null);
        Assert.Equal(HttpStatusCode.OK, forward.StatusCode);
        using var f = await Read(forward);
        Assert.True(f.RootElement.GetProperty("hitBreakpoint").GetBoolean());
        using var seek = await client.PostAsJsonAsync($"/api/sessions/{session}/seek", new { sequenceNumber = 3L });
        Assert.Equal(HttpStatusCode.OK, seek.StatusCode);
        using var backward = await client.PostAsync($"/api/sessions/{session}/continue-backward", null);
        Assert.Equal(HttpStatusCode.OK, backward.StatusCode);
        using var b = await Read(backward);
        Assert.True(b.RootElement.GetProperty("hitBreakpoint").GetBoolean());

        Assert.True(factory.SessionManager.TryExportInvestigation(session, null, out var evidence));
        Assert.Equal(definition, Assert.Single(evidence!.Recording.CalculatedChannels!));
        using var project = await TestProject.CreateAsync(client);
        using var exported = await client.PostAsync($"/api/sessions/{session}/export?projectId={project.Id}", null);
        Assert.Equal(HttpStatusCode.Created, exported.StatusCode);
        using var exportedJson = await Read(exported);
        var investigationId = exportedJson.RootElement.GetProperty("investigationId").GetGuid();
        using var restore = new MultipartFormDataContent();
        restore.Add(new StringContent(Csv), "file", "calculated.csv");
        restore.Add(new StringContent(project.Id.ToString()), "projectId");
        restore.Add(new StringContent(investigationId.ToString()), "investigationId");
        using var restored = await client.PostAsync("/api/sessions/import", restore);
        Assert.Equal(HttpStatusCode.Created, restored.StatusCode);
        using var restoredJson = await Read(restored);
        var restoredSession = restoredJson.RootElement.GetProperty("sessionId").GetGuid();
        Assert.Equal(id, await FindCalculated(client, restoredSession));
        await CheckSample(client, restoredSession, id);

        using var reopen = await client.PostAsync($"/api/recordings/{recording}/open", null);
        Assert.Equal(HttpStatusCode.Created, reopen.StatusCode);
        using var reopened = await Read(reopen);
        var newSession = reopened.RootElement.GetProperty("sessionId").GetGuid();
        Assert.Equal(id, await FindCalculated(client, newSession));
        await CheckSample(client, newSession, id);

        using var scan = await client.PostAsJsonAsync($"/api/sessions/{newSession}/anomaly-scan",
            new { channelId = id, sensitivity = "Balanced" });
        Assert.Equal(HttpStatusCode.OK, scan.StatusCode);
        using var original = await client.GetAsync($"/api/recordings/{recording}/samples?start=0&count=4");
        Assert.Equal(HttpStatusCode.OK, original.StatusCode);
        using var samples = await Read(original);
        Assert.Contains(samples.RootElement.GetProperty("channels").EnumerateArray(),
            c => c.GetProperty("name").GetString() == "HHP");
    }

    [Fact]
    public async Task InvalidInput_DoesNotRegisterRecording()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var form = Form([new("HHP", "hp", "Multiply", "Pressure", "Running")]);
        using var response = await client.PostAsync("/api/sessions", form);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        using var catalog = await client.GetAsync("/api/recordings");
        using var json = await Read(catalog);
        Assert.Equal(0, json.RootElement.GetProperty("recordings").GetArrayLength());
    }

    private static MultipartFormDataContent Form(CalculatedChannel[] definitions)
    {
        var form = new MultipartFormDataContent();
        form.Add(new StringContent(Csv), "file", "calculated.csv");
        form.Add(new StringContent(JsonSerializer.Serialize(definitions, new JsonSerializerOptions(JsonSerializerDefaults.Web))), "calculatedChannels");
        return form;
    }

    private static async Task<Guid> FindCalculated(HttpClient client, Guid session)
    {
        using var response = await client.GetAsync($"/api/sessions/{session}/channels");
        response.EnsureSuccessStatusCode();
        using var json = await Read(response);
        var channel = Assert.Single(json.RootElement.EnumerateArray(), c => c.GetProperty("name").GetString() == "HHP");
        Assert.Equal("Multiply", channel.GetProperty("calculation").GetProperty("operation").GetString());
        return channel.GetProperty("channelId").GetGuid();
    }

    private static async Task CheckSample(HttpClient client, Guid session, Guid id)
    {
        using var response = await client.GetAsync($"/api/sessions/{session}/samples?start=2&count=1");
        response.EnsureSuccessStatusCode();
        using var json = await Read(response);
        Assert.Equal(3000d, json.RootElement.GetProperty("samples")[0].GetProperty("channels")
            .GetProperty(id.ToString()).GetDouble(), 8);
    }

    private static async Task<JsonDocument> Read(HttpResponseMessage message) =>
        await JsonDocument.ParseAsync(await message.Content.ReadAsStreamAsync());
}
