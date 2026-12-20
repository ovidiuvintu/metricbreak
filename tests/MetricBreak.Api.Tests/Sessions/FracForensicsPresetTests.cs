using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class FracForensicsPresetTests
{
    [Fact]
    public async Task SamplePack_ImportsCalculationsAndFindsDocumentedHits()
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (root is not null && !File.Exists(Path.Combine(root.FullName, "MetricBreak.slnx")))
            root = root.Parent;
        Assert.NotNull(root);
        var samples = Path.Combine(root.FullName, "samples");
        var csv = File.ReadAllBytes(Path.Combine(samples, "frac_stage_14_screenout_cavitation.csv"));
        var preset = JsonNode.Parse(File.ReadAllText(Path.Combine(samples, "frac_forensics_presets.json")))!.AsObject();
        Assert.Equal(1, preset["schemaVersion"]!.GetValue<int>());

        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        using var form = new MultipartFormDataContent();
        form.Add(new ByteArrayContent(csv), "file", "frac_stage_14_screenout_cavitation.csv");
        form.Add(new StringContent(preset["calculatedChannels"]!.ToJsonString()), "calculatedChannels");
        using var imported = await client.PostAsync("/api/sessions", form);
        Assert.Equal(HttpStatusCode.Created, imported.StatusCode);
        using var created = await Read(imported);
        Assert.Equal(22, created.RootElement.GetProperty("sampleCount").GetInt32());
        if (created.RootElement.TryGetProperty("warnings", out var warnings) && warnings.ValueKind != JsonValueKind.Null)
            Assert.Empty(warnings.EnumerateArray());
        var session = created.RootElement.GetProperty("sessionId").GetGuid();
        var path = $"/api/sessions/{session}";

        using var channelResponse = await client.GetAsync($"{path}/channels");
        using var channelsJson = await Read(channelResponse);
        var channels = channelsJson.RootElement.EnumerateArray()
            .ToDictionary(c => c.GetProperty("name").GetString()!, c => c.GetProperty("channelId").GetGuid());
        Assert.Equal(11, channels.Count);

        using var sampleResponse = await client.GetAsync($"{path}/samples?start=0&count=22");
        using var sampleJson = await Read(sampleResponse);
        var rows = sampleJson.RootElement.GetProperty("samples").EnumerateArray().ToArray();
        Assert.Equal(22, rows.Length);
        var startNanoseconds = DateTimeOffset.Parse("2026-11-22T14:00:00Z",
            System.Globalization.CultureInfo.InvariantCulture).ToUnixTimeMilliseconds() * 1_000_000L;
        for (var i = 0; i < rows.Length; i++)
        {
            Assert.Equal(i, rows[i].GetProperty("sequence").GetInt32());
            Assert.Equal(startNanoseconds + i * 1_000_000_000L,
                long.Parse(rows[i].GetProperty("timestampNanoseconds").GetString()!, System.Globalization.CultureInfo.InvariantCulture));
        }
        double Value(int i, string name) => rows[i].GetProperty("channels").GetProperty(channels[name].ToString()).GetDouble();
        var hhp = Enumerable.Range(0, 22).Select(i => Value(i, "Hydraulic_Horsepower_HHP")).ToArray();
        Assert.Equal(18, Array.IndexOf(hhp, hhp.Max()));
        Assert.InRange(hhp[18], 15743.20, 15743.22);
        Assert.Equal(380, Value(18, "Pressure_Rate_of_Change_psi_sec"), 8);
        Assert.Equal(75.39 * 42 * 3, Value(18, "Proppant_Delivery_Rate_lb_min"), 8);

        // Apply the same portable-name mapping used by the CSV wizard, using
        // the actual file rather than hard-coded duplicate rule definitions.
        var ids = new Dictionary<string, Guid>();
        foreach (var ruleNode in preset["breakpoints"]!.AsArray())
        {
            var rule = ruleNode!.AsObject();
            var conditions = rule["conditions"]!.AsArray().Select(node =>
            {
                var condition = (JsonObject)node!.DeepClone();
                var channel = condition["channelName"]!.GetValue<string>();
                condition.Remove("channelName");
                condition["channelId"] = channels[channel].ToString();
                return condition;
            }).ToArray();
            var composite = conditions.Length > 1;
            var request = composite
                ? new JsonObject { ["logicalOperator"] = rule["logicalOperator"]!.DeepClone(), ["conditions"] = new JsonArray(conditions.Cast<JsonNode?>().ToArray()) }
                : conditions[0];
            using var response = await client.PostAsJsonAsync($"{path}/breakpoints{(composite ? "/composite" : "")}", request);
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            using var json = await Read(response);
            ids.Add(rule["name"]!.GetValue<string>(), json.RootElement.GetProperty("breakpointId").GetGuid());
        }

        using var hitResponse = await client.GetAsync($"{path}/breakpoint-hits?from=0&to=22");
        using var hitJson = await Read(hitResponse);
        int[] Hits(string name) => hitJson.RootElement.GetProperty("hits").EnumerateArray()
            .Where(hit => hit.GetProperty("breakpointId").GetGuid() == ids[name])
            .Select(hit => hit.GetProperty("sampleSequence").GetInt32()).Order().ToArray();
        Assert.Equal(new[] { 10, 11, 12 }, Hits("Blender Suction Cavitation"));
        Assert.Equal(new[] { 18 }, Hits("Screenout Precursor"));
        Assert.Equal(new[] { 20 }, Hits("Over-Pressure Limit Exceeded"));
        Assert.Equal(new[] { 17, 18 }, Hits("Fleet HHP Utilization Alert"));

        // Statistical scans are advisory; no detector result is guaranteed for a 22-row excerpt.
        foreach (var recipe in preset["anomalyScans"]!.AsArray())
        foreach (var type in recipe!["types"]!.AsArray())
        {
            using var response = await client.PostAsJsonAsync($"{path}/anomaly-scan", new
            {
                channelId = channels[recipe["channelName"]!.GetValue<string>()],
                sensitivity = recipe["sensitivity"]!.GetValue<string>(),
                anomalyType = type!.GetValue<string>(),
            });
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var result = await Read(response);
            Assert.Equal(22, result.RootElement.GetProperty("samplesAnalyzed").GetInt32());
        }
    }

    private static async Task<JsonDocument> Read(HttpResponseMessage message)
    {
        message.EnsureSuccessStatusCode();
        return await JsonDocument.ParseAsync(await message.Content.ReadAsStreamAsync());
    }
}
