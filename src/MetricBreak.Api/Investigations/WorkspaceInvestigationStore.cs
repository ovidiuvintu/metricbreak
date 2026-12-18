using System.Text.Json;
using MetricBreak.Api.Persistence;
using MetricBreak.Api.Workspaces;

namespace MetricBreak.Api.Investigations;

/// <summary>
/// Saved investigations that are not owned by a project.
/// Revisions are written before the index, so a failed index update does not publish the save.
/// </summary>
public sealed class WorkspaceInvestigationStore
{
    private const int _indexSchemaVersion = 1;

    private static readonly JsonSerializerOptions _jsonOptions = new()
    {
        WriteIndented = true,
    };

    private readonly string _directory;
    private readonly object _gate = new();
    private int _failNextSave;

    public WorkspaceInvestigationStore(string? directory = null)
    {
        _directory = Path.GetFullPath(
            directory ?? Path.Combine(LocalDataDirectory.Root(), "investigations"));
    }

    public void FailNextSave() => Interlocked.Exchange(ref _failNextSave, 1);

    public IReadOnlyList<ProjectInvestigationItemResponse> List(string? recordingName = null)
    {
        lock (_gate)
        {
            var filter = recordingName?.Trim();
            return LoadIndex().Investigations
                .Where(item => string.IsNullOrEmpty(filter) ||
                    string.Equals(item.RecordingName, filter, StringComparison.OrdinalIgnoreCase))
                .OrderByDescending(item => item.ExportedAtUtc)
                .Select(item => new ProjectInvestigationItemResponse(
                    item.InvestigationId,
                    item.RecordingName,
                    item.RelativePath,
                    item.ExportedAtUtc,
                    item.SourceContentHash,
                    item.SourceSizeInBytes))
                .ToArray();
        }
    }

    public bool TrySave(
        ExportedInvestigation investigation,
        out string? filePath,
        out ProjectStoreError? error)
    {
        filePath = null;
        error = null;
        ArgumentNullException.ThrowIfNull(investigation);

        if (investigation.SchemaVersion != InvestigationSchema.CurrentVersion)
        {
            error = new ProjectStoreError(
                "UnsupportedInvestigationSchema",
                $"Investigation schema version '{investigation.SchemaVersion}' is not supported.");
            return false;
        }

        var revisionId = Guid.NewGuid();
        var relativePath = $"{investigation.InvestigationId:N}-{revisionId:N}.json";
        var fullPath = Path.Combine(_directory, relativePath);
        var json = JsonSerializer.Serialize(investigation, _jsonOptions);

        lock (_gate)
        {
            try
            {
                AtomicJsonFile.Write(fullPath, json);
            }
            catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
            {
                error = new ProjectStoreError(
                    "InvestigationWriteFailed",
                    "Investigation revision could not be written.");
                return false;
            }

            if (Interlocked.Exchange(ref _failNextSave, 0) == 1)
            {
                error = new ProjectStoreError(
                    "InvestigationIndexWriteFailed",
                    "Investigation revision was written, but the workspace index could not be updated.");
                return false;
            }

            var index = LoadIndex();
            var items = index.Investigations
                .Where(item => item.InvestigationId != investigation.InvestigationId)
                .ToList();
            items.Add(new WorkspaceInvestigationIndexItem(
                investigation.InvestigationId,
                relativePath,
                investigation.Recording.RecordingName,
                investigation.Recording.SourceContentHash,
                investigation.Recording.SourceSizeInBytes,
                investigation.ExportedAtUtc));

            try
            {
                AtomicJsonFile.Write(
                    IndexPath(),
                    JsonSerializer.Serialize(
                        new WorkspaceInvestigationIndex(_indexSchemaVersion, items),
                        _jsonOptions));
            }
            catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
            {
                error = new ProjectStoreError(
                    "InvestigationIndexWriteFailed",
                    "Investigation revision was written, but the workspace index could not be updated.");
                return false;
            }

            filePath = fullPath;
            return true;
        }
    }

    public bool TryLoad(
        Guid investigationId,
        out ExportedInvestigation? investigation,
        out ProjectStoreError? error)
    {
        investigation = null;
        error = null;

        if (investigationId == Guid.Empty)
        {
            error = new ProjectStoreError("InvestigationNotFound", "Investigation was not found.");
            return false;
        }

        lock (_gate)
        {
            var item = LoadIndex().Investigations
                .FirstOrDefault(entry => entry.InvestigationId == investigationId);
            if (item is null)
            {
                error = new ProjectStoreError("InvestigationNotFound", "Investigation was not found.");
                return false;
            }

            var fullPath = Path.Combine(_directory, item.RelativePath.Replace('/', Path.DirectorySeparatorChar));
            if (!File.Exists(fullPath))
            {
                error = new ProjectStoreError("InvestigationNotFound", "Investigation was not found.");
                return false;
            }

            try
            {
                var loaded = JsonSerializer.Deserialize<ExportedInvestigation>(
                    File.ReadAllText(fullPath),
                    _jsonOptions);
                if (loaded is null)
                {
                    error = new ProjectStoreError("InvestigationLoadFailed", "Unable to load investigation.");
                    return false;
                }

                if (loaded.SchemaVersion != InvestigationSchema.CurrentVersion)
                {
                    error = new ProjectStoreError(
                        "UnsupportedInvestigationSchema",
                        $"Investigation schema version '{loaded.SchemaVersion}' is not supported.");
                    return false;
                }

                investigation = InvestigationBookmarkMutations.Normalize(loaded);
                return true;
            }
            catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or JsonException)
            {
                error = new ProjectStoreError("InvestigationLoadFailed", "Unable to load investigation.");
                return false;
            }
        }
    }

    public bool TryDelete(Guid investigationId, out ProjectStoreError? error)
    {
        error = null;
        if (investigationId == Guid.Empty)
        {
            error = new ProjectStoreError("InvestigationNotFound", "Investigation was not found.");
            return false;
        }

        lock (_gate)
        {
            var index = LoadIndex();
            var item = index.Investigations.FirstOrDefault(entry => entry.InvestigationId == investigationId);
            if (item is null)
            {
                error = new ProjectStoreError("InvestigationNotFound", "Investigation was not found.");
                return false;
            }

            var remaining = index.Investigations
                .Where(entry => entry.InvestigationId != investigationId)
                .ToArray();

            try
            {
                AtomicJsonFile.Write(
                    IndexPath(),
                    JsonSerializer.Serialize(
                        new WorkspaceInvestigationIndex(_indexSchemaVersion, remaining),
                        _jsonOptions));
                var fullPath = Path.Combine(_directory, item.RelativePath.Replace('/', Path.DirectorySeparatorChar));
                if (File.Exists(fullPath))
                    File.Delete(fullPath);
            }
            catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
            {
                error = new ProjectStoreError("InvestigationDeleteFailed", "Unable to delete investigation.");
                return false;
            }

            return true;
        }
    }

    public void DeleteAll()
    {
        lock (_gate)
        {
            if (Directory.Exists(_directory))
                Directory.Delete(_directory, recursive: true);
        }
    }

    private string IndexPath() => Path.Combine(_directory, "index.json");

    private WorkspaceInvestigationIndex LoadIndex()
    {
        var path = IndexPath();
        if (!File.Exists(path))
            return new WorkspaceInvestigationIndex(_indexSchemaVersion, []);

        try
        {
            var index = JsonSerializer.Deserialize<WorkspaceInvestigationIndex>(
                File.ReadAllText(path),
                _jsonOptions);
            return index ?? new WorkspaceInvestigationIndex(_indexSchemaVersion, []);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or JsonException)
        {
            return new WorkspaceInvestigationIndex(_indexSchemaVersion, []);
        }
    }

    private sealed record WorkspaceInvestigationIndex(
        int SchemaVersion,
        IReadOnlyList<WorkspaceInvestigationIndexItem> Investigations);

    private sealed record WorkspaceInvestigationIndexItem(
        Guid InvestigationId,
        string RelativePath,
        string RecordingName,
        string SourceContentHash,
        long SourceSizeInBytes,
        DateTimeOffset ExportedAtUtc);
}
