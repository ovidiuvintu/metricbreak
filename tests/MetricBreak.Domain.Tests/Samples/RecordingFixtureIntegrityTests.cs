using System.Security.Cryptography;
using System.Text.Json;

namespace MetricBreak.Domain.Tests.Samples;

public sealed class RecordingFixtureIntegrityTests
{
    [Fact]
    public void HistoricalRecordingFixtures_MatchManifestBytes()
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (root is not null && !File.Exists(Path.Combine(root.FullName, "MetricBreak.slnx")))
            root = root.Parent;
        Assert.NotNull(root);

        var fixtureRoot = Path.Combine(root.FullName, "tests", "fixtures", "recordings");
        using var manifest = JsonDocument.Parse(File.ReadAllText(Path.Combine(fixtureRoot, "manifest.json")));
        Assert.Equal(1, manifest.RootElement.GetProperty("schemaVersion").GetInt32());
        var entries = manifest.RootElement.GetProperty("files").EnumerateArray().ToArray();
        Assert.NotEmpty(entries);

        var expected = new HashSet<string>(StringComparer.Ordinal);
        foreach (var entry in entries)
        {
            var relative = entry.GetProperty("path").GetString()!;
            Assert.StartsWith("tests/fixtures/recordings/", relative);
            Assert.DoesNotContain("..", relative);
            Assert.True(expected.Add(relative), $"Duplicate fixture entry: {relative}");

            var path = Path.Combine(root.FullName, relative);
            Assert.True(File.Exists(path), $"Missing historical fixture: {relative}");
            using var stream = File.OpenRead(path);
            Assert.Equal(entry.GetProperty("bytes").GetInt64(), stream.Length);
            Assert.Equal(entry.GetProperty("sha256").GetString(), Convert.ToHexString(SHA256.HashData(stream)));
        }

        var actual = Directory.EnumerateFiles(fixtureRoot, "*.csv", SearchOption.AllDirectories)
            .Select(path => Path.GetRelativePath(root.FullName, path).Replace('\\', '/'))
            .Order(StringComparer.Ordinal);
        Assert.Equal(expected.Order(StringComparer.Ordinal), actual);
    }
}
