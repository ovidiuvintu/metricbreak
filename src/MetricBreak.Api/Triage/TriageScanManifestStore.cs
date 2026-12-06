using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MetricBreak.Api.Persistence;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Triage;

internal sealed class TriageScanManifestStore
{
    private static readonly JsonSerializerOptions _json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true,
    };

    private readonly string _rootDirectory;

    public TriageScanManifestStore()
        : this(DefaultDirectory(), LegacyDirectory())
    {
    }

    public TriageScanManifestStore(string rootDirectory)
        : this(rootDirectory, legacyDirectory: null)
    {
    }

    internal TriageScanManifestStore(string rootDirectory, string? legacyDirectory)
    {
        _rootDirectory = Path.GetFullPath(rootDirectory);
        Directory.CreateDirectory(_rootDirectory);

        if (legacyDirectory is not null && Directory.Exists(legacyDirectory))
            MigrateLegacyManifests(legacyDirectory);
    }

    private static string DefaultDirectory() =>
        Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "MetricBreak",
            "triage-manifests");

    private static string LegacyDirectory() =>
        Path.Combine(Path.GetTempPath(), "metricbreak", "triage-manifests");

    private void MigrateLegacyManifests(string legacyDirectory)
    {
        foreach (var legacyPath in Directory.EnumerateFiles(legacyDirectory, "*.json"))
        {
            if (!Guid.TryParseExact(Path.GetFileNameWithoutExtension(legacyPath), "N", out _))
                continue;

            var destinationPath = Path.Combine(
                _rootDirectory,
                Path.GetFileName(legacyPath));

            // The temporary directory and the local data folder can be on different volumes.
            // Publish a complete file in the new location before removing the old copy.
            try
            {
                if (!File.Exists(destinationPath))
                    AtomicJsonFile.Write(destinationPath, File.ReadAllText(legacyPath), overwrite: false);
            }
            catch (IOException) when (File.Exists(destinationPath))
            {
                // A concurrent migration or save already published this manifest.
            }

            File.Delete(legacyPath);
        }
    }

    public bool TrySave(
        CsvCatalogScan scan,
        IReadOnlyList<CsvTriageRule> rules,
        out TriageScanManifestInfo info)
    {
        ArgumentNullException.ThrowIfNull(scan);
        ArgumentNullException.ThrowIfNull(rules);

        var manifestId = Guid.NewGuid();
        var rulesVersion = ComputeRulesVersion(rules);
        var parserVersion = ResolveParserVersion();
        var scanWithMetadata = scan with
        {
            ManifestId = manifestId,
            RulesVersion = rulesVersion,
            ParserVersion = parserVersion,
        };

        var manifest = new TriageScanManifest(
            SchemaVersion: 1,
            ManifestId: manifestId,
            ScannedAtUtc: scan.ScannedAtUtc,
            RulesVersion: rulesVersion,
            ParserVersion: parserVersion,
            Files: scanWithMetadata.Files
                .Select(file => new TriageScanManifestFile(
                    file.FilePath,
                    file.SizeInBytes,
                    file.LastWriteTimeUtc,
                    file.Status))
                .ToArray(),
            Scan: scanWithMetadata);

        var json = JsonSerializer.Serialize(manifest, _json);
        var path = Path.Combine(_rootDirectory, $"{manifestId:N}.json");

        try
        {
            AtomicJsonFile.Write(path, json, overwrite: true);
            info = new TriageScanManifestInfo(manifestId, rulesVersion, parserVersion);
            return true;
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            info = new TriageScanManifestInfo(null, rulesVersion, parserVersion);
            return false;
        }
    }

    public bool TryGetScan(
        Guid manifestId,
        out CsvCatalogScan? scan)
    {
        scan = null;

        if (!TryLoad(manifestId, out var manifest) || manifest is null)
            return false;

        scan = manifest.Scan;
        return scan is not null;
    }

    public bool TryGetStaleReport(
        Guid manifestId,
        out TriageScanStaleReport? report)
    {
        report = null;

        if (!TryLoad(manifestId, out var manifest) || manifest is null)
            return false;

        var files = new List<TriageScanStaleFile>(manifest.Files.Count);
        for (var index = 0; index < manifest.Files.Count; index++)
        {
            var file = manifest.Files[index];
            files.Add(CheckFile(manifest.ManifestId, file));
        }

        report = new TriageScanStaleReport(
            manifest.ManifestId,
            manifest.ScannedAtUtc,
            files);
        return true;
    }

    private bool TryLoad(Guid manifestId, out TriageScanManifest? manifest)
    {
        manifest = null;

        var path = Path.Combine(_rootDirectory, $"{manifestId:N}.json");
        if (!File.Exists(path))
            return false;

        try
        {
            var json = File.ReadAllText(path);
            manifest = JsonSerializer.Deserialize<TriageScanManifest>(json, _json);
            return manifest is not null;
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or JsonException)
        {
            return false;
        }
    }

    public void StoreUploads(
        Guid manifestId,
        IReadOnlyList<(string DisplayPath, string SourcePath)> files)
    {
        if (manifestId == Guid.Empty || files.Count == 0)
            return;

        var directory = UploadDirectory(manifestId);
        Directory.CreateDirectory(directory);
        var index = new List<TriageUploadIndexEntry>(files.Count);
        for (var offset = 0; offset < files.Count; offset++)
        {
            var (displayPath, sourcePath) = files[offset];
            var archiveFileName = $"{offset:D4}-{SanitizeUploadName(displayPath)}";
            File.Copy(sourcePath, Path.Combine(directory, archiveFileName), overwrite: true);
            index.Add(new TriageUploadIndexEntry(displayPath, archiveFileName));
        }

        AtomicJsonFile.Write(
            Path.Combine(directory, "index.json"),
            JsonSerializer.Serialize(new TriageUploadIndex(index), _json));
    }

    public bool TryGetUpload(Guid manifestId, string displayPath, out string? archivePath)
    {
        archivePath = null;
        if (manifestId == Guid.Empty || string.IsNullOrWhiteSpace(displayPath))
            return false;

        var indexPath = Path.Combine(UploadDirectory(manifestId), "index.json");
        if (!File.Exists(indexPath))
            return false;

        TriageUploadIndex? index;
        try
        {
            index = JsonSerializer.Deserialize<TriageUploadIndex>(File.ReadAllText(indexPath), _json);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or JsonException)
        {
            return false;
        }

        var match = index?.Files.FirstOrDefault(item =>
            string.Equals(item.FilePath, displayPath, StringComparison.OrdinalIgnoreCase));
        if (match is null || string.IsNullOrWhiteSpace(match.ArchiveFileName))
            return false;

        var archiveFileName = Path.GetFileName(match.ArchiveFileName);
        var candidate = Path.Combine(UploadDirectory(manifestId), archiveFileName);
        if (!File.Exists(candidate))
            return false;

        archivePath = candidate;
        return true;
    }

    internal void DeleteAll()
    {
        var uploads = Path.Combine(_rootDirectory, "uploads");
        Workspaces.ManagedWorkspaceFiles.EnsureLocalDirectories(uploads);
        if (Directory.Exists(uploads))
        {
            foreach (var directory in Directory.EnumerateDirectories(uploads, "*", SearchOption.TopDirectoryOnly)
                .Where(path => Workspaces.ManagedWorkspaceFiles.IsId(Path.GetFileName(path))))
            {
                foreach (var path in Workspaces.ManagedWorkspaceFiles.List(directory, "*", name =>
                    name.Length > 5 && name[4] == '-' && name.AsSpan(0, 4).IndexOfAnyExceptInRange('0', '9') < 0))
                    Workspaces.ManagedWorkspaceFiles.Delete(path);
                Workspaces.ManagedWorkspaceFiles.Delete(Path.Combine(directory, "index.json"));
            }
        }
        foreach (var path in Workspaces.ManagedWorkspaceFiles.List(
            _rootDirectory, "*.json", Workspaces.ManagedWorkspaceFiles.IsId))
            Workspaces.ManagedWorkspaceFiles.Delete(path);
    }

    private string UploadDirectory(Guid manifestId) =>
        Path.Combine(_rootDirectory, "uploads", manifestId.ToString("N"));

    private static string SanitizeUploadName(string displayPath)
    {
        var name = Path.GetFileName(displayPath.Replace('/', Path.DirectorySeparatorChar));
        if (string.IsNullOrWhiteSpace(name))
            return "recording.csv";

        foreach (var invalid in Path.GetInvalidFileNameChars())
            name = name.Replace(invalid, '_');

        return name;
    }

    private TriageScanStaleFile CheckFile(Guid manifestId, TriageScanManifestFile file)
    {
        var fullPath = SafeGetFullPath(file.FilePath);
        if (fullPath is null)
        {
            return new TriageScanStaleFile(
                file.FilePath,
                IsStale: true,
                Reason: "InvalidPath");
        }

        if (!File.Exists(fullPath))
        {
            if (TryGetUpload(manifestId, file.FilePath, out var archivePath) &&
                archivePath is not null &&
                new FileInfo(archivePath).Length == file.SizeInBytes)
            {
                return new TriageScanStaleFile(
                    file.FilePath,
                    IsStale: false,
                    Reason: null);
            }

            return new TriageScanStaleFile(
                file.FilePath,
                IsStale: true,
                Reason: "Missing");
        }

        FileInfo info;
        try
        {
            info = new FileInfo(fullPath);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            return new TriageScanStaleFile(
                file.FilePath,
                IsStale: true,
                Reason: "NotAccessible");
        }

        if (info.Length != file.SizeInBytes)
        {
            return new TriageScanStaleFile(
                file.FilePath,
                IsStale: true,
                Reason: "SizeChanged");
        }

        if (file.LastWriteTimeUtc is DateTimeOffset expectedLastWriteUtc)
        {
            var actualLastWriteUtc = new DateTimeOffset(
                DateTime.SpecifyKind(info.LastWriteTimeUtc, DateTimeKind.Utc));
            if (actualLastWriteUtc.UtcDateTime != expectedLastWriteUtc.UtcDateTime)
            {
                return new TriageScanStaleFile(
                    file.FilePath,
                    IsStale: true,
                    Reason: "LastWriteChanged");
            }
        }

        return new TriageScanStaleFile(
            file.FilePath,
            IsStale: false,
            Reason: null);
    }

    private static string? SafeGetFullPath(string filePath)
    {
        try
        {
            return Path.GetFullPath(filePath);
        }
        catch (Exception exception) when (exception is ArgumentException or NotSupportedException)
        {
            return null;
        }
    }

    private static string ComputeRulesVersion(IReadOnlyList<CsvTriageRule> rules)
    {
        var json = JsonSerializer.Serialize(rules, _json);
        var bytes = Encoding.UTF8.GetBytes(json);
        var hash = SHA256.HashData(bytes);
        return Convert.ToHexString(hash).ToLowerInvariant();
    }

    private static string ResolveParserVersion()
    {
        var version = typeof(CsvRecordingImporter).Assembly
            .GetName()
            .Version;

        if (version is null)
        {
            return "0.0.0";
        }

        return version.ToString(3);
    }
}

internal sealed record TriageScanManifestInfo(
    Guid? ManifestId,
    string RulesVersion,
    string ParserVersion);

internal sealed record TriageScanManifest(
    int SchemaVersion,
    Guid ManifestId,
    DateTimeOffset ScannedAtUtc,
    string RulesVersion,
    string ParserVersion,
    IReadOnlyList<TriageScanManifestFile> Files,
    CsvCatalogScan? Scan = null);

internal sealed record TriageScanManifestFile(
    string FilePath,
    long SizeInBytes,
    DateTimeOffset? LastWriteTimeUtc,
    string Status);

internal sealed record TriageScanStaleReport(
    Guid ManifestId,
    DateTimeOffset ScannedAtUtc,
    IReadOnlyList<TriageScanStaleFile> Files);

internal sealed record TriageScanStaleFile(
    string FilePath,
    bool IsStale,
    string? Reason);

internal sealed record TriageUploadIndex(IReadOnlyList<TriageUploadIndexEntry> Files);

internal sealed record TriageUploadIndexEntry(string FilePath, string ArchiveFileName);
