using System.Text.Json;
using MetricBreak.Api.Persistence;

namespace MetricBreak.Api.Investigations;

public sealed class SessionInvestigationStore
{
    private static readonly JsonSerializerOptions _jsonOptions =
        new()
        {
            WriteIndented = true
        };

    private readonly string _storageDirectory;

    public SessionInvestigationStore(string? storageDirectory = null)
        : this(
            storageDirectory ?? Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "MetricBreak",
                "investigations"),
            storageDirectory is null
                ? Path.Combine(Path.GetTempPath(), "metricbreak", "investigations")
                : null)
    {
    }

    internal SessionInvestigationStore(string storageDirectory, string? legacyDirectory)
    {
        _storageDirectory = Path.GetFullPath(storageDirectory);
        Directory.CreateDirectory(_storageDirectory);

        if (legacyDirectory is not null && Directory.Exists(legacyDirectory))
            MigrateLegacyInvestigations(legacyDirectory);
    }

    private void MigrateLegacyInvestigations(string legacyDirectory)
    {
        foreach (var legacyPath in Directory.EnumerateFiles(legacyDirectory, "*.json"))
        {
            if (!Guid.TryParseExact(Path.GetFileNameWithoutExtension(legacyPath), "N", out var id))
                continue;

            var destinationPath = GetFilePath(id);

            // The old and new locations can be on different volumes.
            // Publish a complete file in the new location before removing the old copy.
            try
            {
                if (!File.Exists(destinationPath))
                    AtomicJsonFile.Write(destinationPath, File.ReadAllText(legacyPath), overwrite: false);
            }
            catch (IOException) when (File.Exists(destinationPath))
            {
                // A concurrent migration or save already published this ID.
            }

            File.Delete(legacyPath);
        }
    }

    public string Save(ExportedInvestigation investigation)
    {
        ArgumentNullException.ThrowIfNull(investigation);

        var filePath = GetFilePath(investigation.InvestigationId);

        var json = JsonSerializer.Serialize(
            investigation,
            _jsonOptions);

        AtomicJsonFile.Write(filePath, json);

        return filePath;
    }

    public bool TryLoad(
        Guid investigationId,
        out ExportedInvestigation? investigation)
    {
        investigation = null;

        if (investigationId == Guid.Empty)
            return false;

        var filePath = GetFilePath(investigationId);

        if (!File.Exists(filePath))
            return false;

        investigation = TryReadFile(filePath);
        return investigation is not null;
    }

    public IReadOnlyList<WorkspaceInvestigationItemResponse> List(
        string? recordingName = null)
    {
        if (!Directory.Exists(_storageDirectory))
            return Array.Empty<WorkspaceInvestigationItemResponse>();

        var filter = recordingName?.Trim();
        var results = new List<WorkspaceInvestigationItemResponse>();

        foreach (var filePath in Directory.EnumerateFiles(
                     _storageDirectory,
                     "*.json",
                     SearchOption.TopDirectoryOnly))
        {
            var investigation = TryReadFile(filePath);
            if (investigation is null)
                continue;

            if (!string.IsNullOrEmpty(filter) &&
                !string.Equals(
                    investigation.Recording.RecordingName,
                    filter,
                    StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            var normalized = InvestigationDocumentNormalizer.Normalize(investigation);
            var displayName = normalized.Metadata?.Name?.Trim()
                ?? normalized.Recording.RecordingName;

            var lastOpened = normalized.Metadata?.LastOpenedAtUtc is { } opened &&
                             opened != default
                ? opened
                : normalized.ExportedAtUtc;

            results.Add(new WorkspaceInvestigationItemResponse(
                normalized.InvestigationId,
                displayName,
                normalized.Recording.RecordingName,
                Path.GetFileName(filePath),
                normalized.ExportedAtUtc,
                lastOpened,
                normalized.Recording.SourceContentHash,
                normalized.Recording.SourceSizeInBytes,
                normalized.Recording.RecordingId));
        }

        return results
            .OrderByDescending(item => item.LastOpenedAtUtc)
            .ToArray();
    }

    internal void DeleteAll()
    {
        foreach (var path in Workspaces.ManagedWorkspaceFiles.List(
            _storageDirectory, "*.json", Workspaces.ManagedWorkspaceFiles.IsId))
            Workspaces.ManagedWorkspaceFiles.Delete(path);
    }

    public bool TryDelete(Guid investigationId)
    {
        if (investigationId == Guid.Empty)
            return false;

        var filePath = GetFilePath(investigationId);
        if (!File.Exists(filePath))
            return false;

        File.Delete(filePath);
        return true;
    }

    private ExportedInvestigation? TryReadFile(string filePath)
    {
        try
        {
            var json = File.ReadAllText(filePath);
            var investigation = JsonSerializer.Deserialize<ExportedInvestigation>(
                json,
                _jsonOptions);

            if (investigation is null)
                return null;

            return InvestigationDocumentNormalizer.Normalize(investigation);
        }
        catch
        {
            return null;
        }
    }

    private string GetFilePath(Guid investigationId)
    {
        return Path.Combine(
            _storageDirectory,
            $"{investigationId:N}.json");
    }
}
