using System.Net.Http.Json;
using System.Text.Json;

namespace MetricBreak.Api.Tests.Sessions;

internal sealed class TestProject : IDisposable
{
    private readonly string _root;

    private TestProject(string root, Guid id)
    {
        _root = root;
        Id = id;
    }

    public Guid Id { get; }

    public static async Task<TestProject> CreateAsync(HttpClient client)
    {
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-project-tests", Guid.NewGuid().ToString("N"));
        try
        {
            using var response = await client.PostAsJsonAsync("/api/projects", new { projectName = "Test project", rootPath = root });
            response.EnsureSuccessStatusCode();
            using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return new TestProject(root, json.RootElement.GetProperty("projectId").GetGuid());
        }
        catch
        {
            if (Directory.Exists(root)) Directory.Delete(root, recursive: true);
            throw;
        }
    }

    public void Dispose()
    {
        if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
    }
}
