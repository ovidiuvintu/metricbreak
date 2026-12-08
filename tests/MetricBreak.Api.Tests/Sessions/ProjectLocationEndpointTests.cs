using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace MetricBreak.Api.Tests.Sessions;

public sealed class ProjectLocationEndpointTests
{
    [Fact]
    public async Task SettingsPersistAndProjectsUseConfiguredFolder()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-location-tests", Guid.NewGuid().ToString("N"));
        try
        {
            using var initial = await client.GetFromJsonAsync<JsonDocument>("/api/projects/location");
            var defaultFolder = initial!.RootElement.GetProperty("defaultFolder").GetString();
            Assert.Equal(defaultFolder, initial.RootElement.GetProperty("folder").GetString());
            using var invalid = await client.PutAsJsonAsync("/api/projects/location", new { folder = "relative-folder" });
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            using var saved = await client.PutAsJsonAsync("/api/projects/location", new { folder = root });
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            using var read = await client.GetFromJsonAsync<JsonDocument>("/api/projects/location");
            Assert.Equal(root, read!.RootElement.GetProperty("folder").GetString());

            using var create = await client.PostAsJsonAsync("/api/projects", new { projectName = "Example" });
            Assert.Equal(HttpStatusCode.Created, create.StatusCode);
            using var project = JsonDocument.Parse(await create.Content.ReadAsStringAsync());
            Assert.Equal(Path.Combine(root, "Example"), project.RootElement.GetProperty("rootPath").GetString());
            Assert.True(File.Exists(Path.Combine(root, "Example", ".metricbreak", "project.mbproj.json")));
            using var duplicate = await client.PostAsJsonAsync("/api/projects", new { projectName = "Example" });
            Assert.Equal(HttpStatusCode.BadRequest, duplicate.StatusCode);
            using var traversal = await client.PostAsJsonAsync("/api/projects", new { projectName = "../escape" });
            Assert.Equal(HttpStatusCode.BadRequest, traversal.StatusCode);
            using var controlCharacter = await client.PostAsJsonAsync("/api/projects", new { projectName = "Bad\nName" });
            Assert.Equal(HttpStatusCode.BadRequest, controlCharacter.StatusCode);
            Directory.CreateDirectory(Path.Combine(root, "Existing"));
            using var existing = await client.PostAsJsonAsync("/api/projects", new { projectName = "Existing" });
            Assert.Equal(HttpStatusCode.BadRequest, existing.StatusCode);
            using var list = await client.GetFromJsonAsync<JsonDocument>("/api/projects/available");
            Assert.Equal("Example", Assert.Single(list!.RootElement.EnumerateArray()).GetProperty("projectName").GetString());
            using var reset = await client.PutAsJsonAsync("/api/projects/location", new { folder = (string?)null });
            Assert.Equal(HttpStatusCode.OK, reset.StatusCode);
            using var resetJson = JsonDocument.Parse(await reset.Content.ReadAsStringAsync());
            Assert.Equal(defaultFolder, resetJson.RootElement.GetProperty("folder").GetString());
            Assert.True(File.Exists(Path.Combine(root, "Example", ".metricbreak", "project.mbproj.json")));

            var notFolder = Path.Combine(root, "not-a-folder");
            await File.WriteAllTextAsync(notFolder, "keep");
            using var setFile = await client.PutAsJsonAsync("/api/projects/location", new { folder = notFolder });
            Assert.Equal(HttpStatusCode.OK, setFile.StatusCode);
            using var failedList = await client.GetAsync("/api/projects/available");
            Assert.Equal(HttpStatusCode.InternalServerError, failedList.StatusCode);
            Assert.Contains("Unable to list projects", await failedList.Content.ReadAsStringAsync());
            using var failedCreate = await client.PostAsJsonAsync("/api/projects", new { projectName = "Example" });
            Assert.Equal(HttpStatusCode.InternalServerError, failedCreate.StatusCode);
            Assert.Contains("Unable to create the project", await failedCreate.Content.ReadAsStringAsync());
            Assert.Equal("keep", await File.ReadAllTextAsync(notFolder));
        }
        finally
        {
            if (Directory.Exists(root)) Directory.Delete(root, recursive: true);
        }
    }

    [Theory]
    [InlineData(null)]
    [InlineData("root")]
    [InlineData("metadata")]
    [InlineData("investigations")]
    [InlineData("recordings")]
    [InlineData("extra-directory")]
    public async Task Creation_ReusesOnlyEmptyLegacyProjectSkeletons(string? contentLocation)
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var folder = Directory.CreateTempSubdirectory("metricbreak-location-legacy-").FullName;
        try
        {
            using var saved = await client.PutAsJsonAsync("/api/projects/location", new { folder });
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            var root = Path.Combine(folder, "Condition");
            var metadata = Path.Combine(root, ".metricbreak");
            Directory.CreateDirectory(Path.Combine(metadata, "investigations"));
            Directory.CreateDirectory(Path.Combine(metadata, "recordings"));
            string? existingFile = null;
            if (contentLocation == "extra-directory")
                Directory.CreateDirectory(Path.Combine(metadata, "other"));
            else if (contentLocation is not null)
            {
                var directory = contentLocation switch
                {
                    "root" => root,
                    "metadata" => metadata,
                    _ => Path.Combine(metadata, contentLocation)
                };
                existingFile = Path.Combine(directory, "keep.csv");
                await File.WriteAllTextAsync(existingFile, "Do not overwrite.");
            }

            using var create = await client.PostAsJsonAsync("/api/projects", new { projectName = "Condition" });
            var manifest = Path.Combine(metadata, "project.mbproj.json");
            if (contentLocation is null)
            {
                Assert.Equal(HttpStatusCode.Created, create.StatusCode);
                Assert.True(File.Exists(manifest));
                using var duplicate = await client.PostAsJsonAsync("/api/projects", new { projectName = "Condition" });
                Assert.Equal(HttpStatusCode.BadRequest, duplicate.StatusCode);
            }
            else
            {
                Assert.Equal(HttpStatusCode.BadRequest, create.StatusCode);
                Assert.False(File.Exists(manifest));
                if (existingFile is not null)
                    Assert.Equal("Do not overwrite.", await File.ReadAllTextAsync(existingFile));
                else
                    Assert.True(Directory.Exists(Path.Combine(metadata, "other")));
            }
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task ConcurrentCreationOfSameProjectCreatesOnlyOne()
    {
        using var factory = new MetricBreakApiFactory();
        using var client = factory.CreateClient();
        var root = Path.Combine(Path.GetTempPath(), "metricbreak-location-tests", Guid.NewGuid().ToString("N"));
        try
        {
            using var saved = await client.PutAsJsonAsync("/api/projects/location", new { folder = root });
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            var results = await Task.WhenAll(Enumerable.Range(0, 4)
                .Select(_ => client.PostAsJsonAsync("/api/projects", new { projectName = "Concurrent" })));
            try
            {
                Assert.Single(results, response => response.StatusCode == HttpStatusCode.Created);
                Assert.Equal(3, results.Count(response => response.StatusCode == HttpStatusCode.BadRequest));
                using var list = await client.GetFromJsonAsync<JsonDocument>("/api/projects/available");
                Assert.Equal("Concurrent", Assert.Single(list!.RootElement.EnumerateArray()).GetProperty("projectName").GetString());
            }
            finally
            {
                foreach (var response in results) response.Dispose();
            }
        }
        finally
        {
            if (Directory.Exists(root)) Directory.Delete(root, recursive: true);
        }
    }
}
