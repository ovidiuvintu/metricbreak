using System.Collections.Concurrent;
using System.Text.Json;
using MetricBreak.Api.Investigations;
using MetricBreak.Api.Persistence;
using MetricBreak.Api.Recordings;
namespace MetricBreak.Api.Workspaces;

public sealed class ProjectWorkspaceStore
{
    private const int _manifestSchemaVersion = 2;

    private static readonly JsonSerializerOptions _jsonOptions =
        new()
        {
            WriteIndented = true
        };

    private readonly ConcurrentDictionary<Guid, string> _projectRoots = new();
    private readonly object _projectCreationGate = new();
    private readonly object _recordingArchiveGate = new();
    private readonly object _knownProjectRootsGate = new();

    private readonly string _workspaceStatePath;
    private readonly string _knownProjectRootsPath;
    private readonly Action? _beforeManifestCommit;

    public ProjectWorkspaceStore(
        string? workspaceStatePath = null,
        Action? beforeManifestCommit = null)
    {
        _workspaceStatePath = Path.GetFullPath(
            workspaceStatePath ?? Path.Combine(
                LocalDataDirectory.Root(),
                "workspace-state.json"));
        _knownProjectRootsPath = Path.Combine(
            Path.GetDirectoryName(_workspaceStatePath)!,
            "known-project-roots.json");

        _beforeManifestCommit = beforeManifestCommit;
    }

    public bool TryRestoreLastOpenedProject(
        out ProjectSummaryResponse? project)
    {
        project = null;

        if (!File.Exists(_workspaceStatePath))
            return false;

        try
        {
            var json = File.ReadAllText(_workspaceStatePath);
            var state = JsonSerializer.Deserialize<WorkspaceState>(json, _jsonOptions);

            if (state is null || string.IsNullOrWhiteSpace(state.LastProjectRootPath))
                return false;

            return TryOpenProject(
                state.LastProjectRootPath,
                out project,
                out _);
        }
        catch
        {
            return false;
        }
    }

    public IReadOnlyList<ProjectSummaryResponse> GetAvailableProjects(string folder)
    {
        FileAttributes attributes;
        try
        {
            attributes = File.GetAttributes(folder);
        }
        catch (Exception exception) when (exception is FileNotFoundException or DirectoryNotFoundException)
        {
            return [];
        }

        if ((attributes & FileAttributes.Directory) == 0)
            throw new IOException("The projects folder is not a directory.");
        var projects = new List<ProjectSummaryResponse>();
        foreach (var root in Directory.EnumerateDirectories(folder))
        {
            if (!File.Exists(GetManifestPath(root))) continue;
            if (!TryLoadManifest(root, out var manifest, out var error) || manifest is null)
                throw new InvalidDataException($"Unable to read project at {root}: {error?.Message}");
            projects.Add(new ProjectSummaryResponse(manifest.ProjectId, manifest.ProjectName, root, manifest.Investigations.Count, manifest.Recordings.Count));
        }
        return projects.OrderBy(project => project.ProjectName, StringComparer.OrdinalIgnoreCase).ToArray();
    }

    /// <summary>
    /// Read-only discovery across configured, open and previously known project roots.
    /// Missing (removed or moved) roots are ignored; unreadable manifests fail the
    /// lookup so an incomplete catalog cannot be mistaken for a new well.
    /// </summary>
    private IReadOnlyList<(string RootPath, ProjectManifest Manifest)> ReadKnownProjectManifests(string folder,
        CancellationToken cancellationToken = default)
    {
        var comparer = OperatingSystem.IsWindows() ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
        var roots = new HashSet<string>(comparer);
        foreach (var root in LoadKnownProjectRoots().Concat(_projectRoots.Values))
            roots.Add(Path.TrimEndingDirectorySeparator(Path.GetFullPath(root)));

        if (TryGetAttributes(folder, out var attributes))
        {
            if ((attributes & FileAttributes.Directory) == 0)
                throw new IOException("The projects folder is not a directory.");
            foreach (var root in Directory.EnumerateDirectories(folder))
            {
                cancellationToken.ThrowIfCancellationRequested();
                roots.Add(Path.TrimEndingDirectorySeparator(Path.GetFullPath(root)));
            }
        }

        var candidates = new List<(string RootPath, ProjectManifest Manifest)>();
        foreach (var root in roots.OrderBy(root => root, comparer))
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (!TryGetAttributes(GetManifestPath(root), out _)) continue;
            if (!TryLoadManifest(root, out var manifest, out var error) || manifest is null)
                throw new InvalidDataException($"Unable to read project at {root}: {error?.Message}");
            if (manifest.ProjectId == Guid.Empty || string.IsNullOrWhiteSpace(manifest.ProjectName))
                throw new InvalidDataException("A saved project has an invalid identity.");
            candidates.Add((root, manifest));
        }
        return candidates;
    }

    internal IReadOnlyList<WellIdentityCandidate> GetWellIdentityCandidates(string folder,
        CancellationToken cancellationToken = default) =>
        ToWellCandidates(ReadKnownProjectManifests(folder, cancellationToken));

    private static IReadOnlyList<WellIdentityCandidate> ToWellCandidates(
        IReadOnlyList<(string RootPath, ProjectManifest Manifest)> manifests) =>
        manifests.Select(project => new WellIdentityCandidate(project.Manifest.ProjectId,
            project.Manifest.ProjectName, project.Manifest.WellApiUwi, project.RootPath)).ToArray();

    internal IReadOnlySet<Guid> GetAssignedRecordingIds(string folder, CancellationToken cancellationToken = default)
    {
        lock (_recordingArchiveGate)
            return ReadKnownProjectManifests(folder, cancellationToken)
                .SelectMany(project => project.Manifest.Recordings)
                .Select(item => item.RecordingId).ToHashSet();
    }

    // Guided creation is intentionally separate from the generic project API.
    // Only an unassigned source with a valid, currently unmatched CSV identity
    // can seed a new well. User-supplied values may fill missing fields but
    // cannot change the identity supplied by the CSV.
    internal bool TryCreateWellFromRecording(string folder, RecordingExportSnapshot recording,
        string workspaceArchivePath, string? wellName, string? apiUwi, bool confirmed,
        out WellIdentityCandidate? created, out ProjectStoreError? error)
    {
        created = null;
        error = null;
        if (!confirmed)
        {
            error = new("WellConfirmationRequired", "Confirm the detected identity before creating a well.");
            return false;
        }

        var name = WellIdentityValidator.NormalizeName(wellName);
        if (!WellIdentityValidator.IsSafeFolderName(name))
        {
            error = new("InvalidProjectName", "Enter a well name that can be used as a folder name.");
            return false;
        }
        if (!WellIdentityValidator.TryNormalizeApi(apiUwi, out var normalizedApi))
        {
            error = new("InvalidWellApiUwi", "API/UWI must contain 10 to 14 digits.");
            return false;
        }

        // Serialize discovery, duplicate checks and publication with local
        // project creation/identity updates and recording assignment.
        lock (_projectCreationGate)
        lock (_recordingArchiveGate)
        {
            var manifests = ReadKnownProjectManifests(folder);
            if (manifests.Any(project => project.Manifest.Recordings.Any(item => item.RecordingId == recording.RecordingId)))
            {
                error = new("RecordingAlreadyAssigned", "The source recording is already assigned to a well.");
                return false;
            }

            var candidates = ToWellCandidates(manifests);
            var match = WellIdentityMatcher.Match(recording.Metadata, () => candidates);
            if (match.Status != "NoMatch")
            {
                error = new("WellIdentityReviewRequired", "The source does not have a valid unmatched well identity. Refresh the well review.");
                return false;
            }

            if ((match.DetectedWellName is not null &&
                    !string.Equals(name, match.DetectedWellName, StringComparison.OrdinalIgnoreCase)) ||
                (match.NormalizedApiUwi is not null && normalizedApi != match.NormalizedApiUwi))
            {
                error = new("WellIdentityMismatch", "Reviewed identity must preserve the detected CSV well name and API/UWI.");
                return false;
            }
            // Keep the detected spelling when the source supplies a name.
            name = match.DetectedWellName ?? name;
            if (!WellIdentityValidator.IsSafeFolderName(name))
            {
                error = new("InvalidProjectName", "The detected well name cannot be used as a folder name.");
                return false;
            }

            // The proposed name/API can include a manually supplied field, so
            // independently reject any known well that shares either value.
            foreach (var candidate in candidates)
            {
                if (!WellIdentityValidator.TryNormalizeApi(candidate.ApiUwi, out var existingApi))
                    throw new InvalidDataException("A saved well has an invalid API/UWI.");
                if (string.Equals(name, WellIdentityValidator.NormalizeName(candidate.WellName), StringComparison.OrdinalIgnoreCase)
                    || (normalizedApi is not null && normalizedApi == existingApi))
                {
                    error = new("DuplicateWellIdentity", "An existing well has this name or API/UWI. Review it instead of creating another well.");
                    return false;
                }
            }

            // Do not create even an empty well from a missing or damaged source.
            using (var stream = File.OpenRead(workspaceArchivePath))
            {
                if (stream.Length != recording.SourceSizeInBytes ||
                    !string.Equals(Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(stream)),
                        recording.SourceContentHash, StringComparison.OrdinalIgnoreCase))
                {
                    error = new("RecordingIntegrityFailure", "The source archive does not match the imported recording.");
                    return false;
                }
            }

            var rootPath = Path.Combine(folder, name);
            // Never adopt a directory containing user files or a link. An
            // empty managed skeleton is allowed for retry after a failed write.
            if (TryGetAttributes(rootPath, out var attributes) &&
                ((attributes & FileAttributes.Directory) == 0 || (attributes & FileAttributes.ReparsePoint) != 0 ||
                    !IsEmptyProjectSkeleton(rootPath)))
            {
                error = new("ProjectAlreadyExists", "The proposed well folder already exists. Review the project folder before creating a well.");
                return false;
            }

            if (!TryCreateProjectCore(name, rootPath, out var project, out error, normalizedApi, openProject: false) || project is null)
                return false;
            created = new(project.ProjectId, project.ProjectName, normalizedApi, project.RootPath);
            return true;
        }
    }

    // Advisory review of only the unassigned recordings that uniquely match
    // this well. No identity-free or conflicting rows enter the batch review.
    internal bool TryGetRelatedUnassignedRecordings(string folder, Guid projectId,
        IReadOnlyList<RecordingCatalogItemResponse> recordings, CancellationToken cancellationToken,
        out IReadOnlyList<RecordingCatalogItemResponse> related, out ProjectStoreError? error)
    {
        related = [];
        error = null;
        lock (_recordingArchiveGate)
        {
            var manifests = ReadKnownProjectManifests(folder, cancellationToken);
            var targets = manifests.Where(project => project.Manifest.ProjectId == projectId).ToArray();
            if (targets.Length != 1)
            {
                error = new("WellDestinationUnavailable", "Select a unique existing well.");
                return false;
            }
            var target = targets[0];
            var candidates = ToWellCandidates(manifests);
            if (candidates.Any(well => !WellIdentityValidator.TryNormalizeApi(well.ApiUwi, out _)))
                throw new InvalidDataException("A saved well has an invalid API/UWI.");
            var assigned = manifests.SelectMany(project => project.Manifest.Recordings)
                .Select(item => item.RecordingId).ToHashSet();
            var matching = new List<RecordingCatalogItemResponse>();
            foreach (var recording in recordings)
            {
                cancellationToken.ThrowIfCancellationRequested();
                if (assigned.Contains(recording.RecordingId)) continue;
                var match = WellIdentityMatcher.Match(recording.Metadata, () => candidates);
                if (match.Status == "Matched" && match.SuggestedWell is { } well &&
                    well.ProjectId == projectId && well.RootPath == target.RootPath)
                    matching.Add(recording);
            }
            related = matching;
            return true;
        }
    }

    // Explicit manual assignment is restricted to a unique known existing well.
    // The source CSV and the global catalog entry remain unchanged.
    internal bool TryAssignUnassignedRecording(string folder, Guid projectId, RecordingExportSnapshot recording,
        string workspaceArchivePath, out ProjectStoreError? error, string? treatmentName = null, string? stageNumber = null,
        string? expectedWellName = null, string? expectedApiUwi = null)
    {
        treatmentName = string.IsNullOrWhiteSpace(treatmentName) ? null : treatmentName.Trim();
        stageNumber = string.IsNullOrWhiteSpace(stageNumber) ? null : stageNumber.Trim();
        lock (_recordingArchiveGate)
        {
            var manifests = ReadKnownProjectManifests(folder);
            var targets = manifests.Where(project => project.Manifest.ProjectId == projectId).ToArray();
            if (targets.Length != 1)
            {
                error = new("WellDestinationUnavailable", "Select a unique existing well.");
                return false;
            }
            var target = targets[0];
            // A reviewed manual destination must still be the same well when
            // committed, even for CSVs that supply no identity of their own.
            if (expectedWellName is not null &&
                (!string.Equals(expectedWellName, target.Manifest.ProjectName, StringComparison.Ordinal) ||
                    !string.Equals(expectedApiUwi, target.Manifest.WellApiUwi, StringComparison.Ordinal)))
            {
                error = new("WellDestinationChanged", "The selected well identity changed after review. Review the destination again.");
                return false;
            }
            var assigned = manifests.Where(project => project.Manifest.Recordings.Any(
                item => item.RecordingId == recording.RecordingId)).ToArray();
            if (assigned.Length > 0)
            {
                // A successful retry to the same well is harmless; never overwrite
                // an existing recording or move it between wells through this route.
                var existing = target.Manifest.Recordings.FirstOrDefault(item => item.RecordingId == recording.RecordingId);
                if (assigned.Length == 1 && assigned[0].RootPath == target.RootPath
                    && existing is not null
                    && string.Equals(existing.SourceContentHash, recording.SourceContentHash, StringComparison.OrdinalIgnoreCase)
                    && existing.SourceSizeInBytes == recording.SourceSizeInBytes
                    && TryResolveProjectStoragePath(target.RootPath, existing.RelativePath, "recordings", out var existingPath)
                    && File.Exists(existingPath))
                {
                    using var stream = File.OpenRead(existingPath!);
                    if (stream.Length != recording.SourceSizeInBytes ||
                        !string.Equals(Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(stream)),
                            recording.SourceContentHash, StringComparison.OrdinalIgnoreCase))
                    {
                        error = new("RecordingIntegrityFailure", "The assigned recording archive does not match the source identity.");
                        return false;
                    }
                    if (treatmentName is not null &&
                        (existing.TreatmentMetadata?.TreatmentName != treatmentName ||
                            existing.TreatmentMetadata?.StageNumber != stageNumber))
                    {
                        error = new("TreatmentAlreadyRegistered", "The recording is already assigned with different treatment labels.");
                        return false;
                    }
                    error = null;
                    return true;
                }
                error = new("RecordingAlreadyAssigned", "The recording is already assigned to a well. It cannot be reassigned here.");
                return false;
            }

            var match = WellIdentityMatcher.Match(recording.Metadata, () => ToWellCandidates(manifests));
            var suggested = match.SuggestedWell;
            if (match.Status != "Unassigned" && (match.Status != "Matched" || suggested is null ||
                suggested.ProjectId != projectId || suggested.RootPath != target.RootPath))
            {
                error = new("WellIdentityReviewRequired", "The CSV identity does not uniquely match the selected well. Review it before assigning.");
                return false;
            }

            if (!WellIdentityValidator.TryNormalizeApi(target.Manifest.WellApiUwi, out var apiUwi))
            {
                error = new("InvalidWellApiUwi", "The selected well has an invalid API/UWI.");
                return false;
            }

            var treatment = new TreatmentMetadataRecord(treatmentName ?? recording.RecordingName, stageNumber,
                target.Manifest.ProjectName, apiUwi, match.Status == "Unassigned" ? "Manual" : "CsvHeader",
                false, recording.SourceContentHash, recording.SourceSizeInBytes, DateTimeOffset.UtcNow,
                match.DetectedWellName, match.NormalizedApiUwi);
            // Keep a verified discovered well in the known roots even if the
            // configured projects folder is changed later.
            RememberProjectRoot(target.RootPath);
            return TryEnsureRecordingArchiveCore(projectId, recording.RecordingId, recording.SourceContentHash,
                recording.SourceSizeInBytes, recording.SourceName, workspaceArchivePath, out error,
                recording, treatment, target.RootPath);
        }
    }

    private static bool TryGetAttributes(string path, out FileAttributes attributes)
    {
        try
        {
            attributes = File.GetAttributes(path);
            return true;
        }
        catch (Exception exception) when (exception is FileNotFoundException or DirectoryNotFoundException)
        {
            attributes = default;
            return false;
        }
    }

    public IReadOnlyList<ProjectSummaryResponse> GetOpenProjects()
    {
        var projects = new List<ProjectSummaryResponse>();

        foreach (var pair in _projectRoots)
        {
            if (!TryLoadManifest(
                    pair.Value,
                    out var manifest,
                    out _)
                || manifest is null)
            {
                continue;
            }

            projects.Add(new ProjectSummaryResponse(
                manifest.ProjectId,
                manifest.ProjectName,
                pair.Value,
                manifest.Investigations.Count, manifest.Recordings.Count));
        }

        return projects;
    }

    internal IReadOnlyList<string> DeleteAllProjectDirectories(string projectsFolder)
    {
        var comparer = OperatingSystem.IsWindows() ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
        var comparison = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        var roots = new Dictionary<string, Guid?>(comparer);
        var failures = new List<string>();

        foreach (var (projectId, root) in _projectRoots.ToArray())
            roots[Path.GetFullPath(root)] = projectId;

        try
        {
            foreach (var root in LoadKnownProjectRoots())
                roots.TryAdd(Path.GetFullPath(root), null);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or JsonException)
        {
            failures.Add($"Known project roots: {exception.Message}");
        }

        try
        {
            ManagedWorkspaceFiles.EnsureLocalDirectories(projectsFolder);
            if (Directory.Exists(projectsFolder))
            {
                foreach (var root in Directory.EnumerateDirectories(projectsFolder, "*", SearchOption.TopDirectoryOnly))
                {
                    ManagedWorkspaceFiles.EnsureLocalDirectories(root);
                    if (File.Exists(GetManifestPath(root)) || IsEmptyProjectSkeleton(root))
                        roots.TryAdd(Path.GetFullPath(root), null);
                }
            }
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            failures.Add($"Projects folder at {projectsFolder}: {exception.Message}");
        }

        foreach (var (root, expectedProjectId) in roots)
        {
            if (!Directory.Exists(root))
                continue;

            try
            {
                var fullRoot = Path.GetFullPath(root);
                if (string.Equals(fullRoot, Path.GetPathRoot(fullRoot), comparison))
                    throw new IOException("Refusing to delete a filesystem root as a project folder.");
                if (ContainsPath(fullRoot, _workspaceStatePath) ||
                    ContainsPath(fullRoot, _knownProjectRootsPath) ||
                    ContainsPath(fullRoot, Path.GetFullPath(projectsFolder)))
                    throw new IOException("Refusing to delete a project folder that contains workspace state or the configured projects folder.");

                ManagedWorkspaceFiles.EnsureLocalDirectories(GetProjectDirectory(fullRoot));
                if (!IsEmptyProjectSkeleton(fullRoot))
                {
                    var manifestPath = GetManifestPath(fullRoot);
                    if (!TryLoadManifest(fullRoot, out var manifest, out _) || manifest is null ||
                        (expectedProjectId.HasValue && manifest.ProjectId != expectedProjectId.Value))
                    {
                        failures.Add($"Project at {fullRoot}: its manifest could not be verified.");
                        continue;
                    }
                    if ((File.GetAttributes(manifestPath) & FileAttributes.ReparsePoint) != 0)
                        throw new IOException("Project manifest is a symbolic link.");
                }

                DeleteDirectoryTree(fullRoot);
                foreach (var (projectId, openRoot) in _projectRoots.ToArray())
                {
                    if (string.Equals(Path.GetFullPath(openRoot), fullRoot, comparison))
                        _projectRoots.TryRemove(projectId, out _);
                }
            }
            catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
            {
                failures.Add($"Project at {root}: {exception.Message}");
            }
        }

        try
        {
            ManagedWorkspaceFiles.Delete(_workspaceStatePath);
            if (failures.Count == 0)
                ManagedWorkspaceFiles.Delete(_knownProjectRootsPath);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            failures.Add($"Workspace state: {exception.Message}");
        }

        return failures;
    }

    private void RememberProjectRoot(string rootPath)
    {
        lock (_knownProjectRootsGate)
        {
            var roots = LoadKnownProjectRoots().ToList();
            var comparer = OperatingSystem.IsWindows() ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
            if (roots.Any(root => comparer.Equals(Path.GetFullPath(root), rootPath)))
                return;

            roots.Add(rootPath);
            AtomicJsonFile.Write(
                _knownProjectRootsPath,
                JsonSerializer.Serialize(new KnownProjectRoots(roots), _jsonOptions));
        }
    }

    private string[] LoadKnownProjectRoots()
    {
        if (!File.Exists(_knownProjectRootsPath))
            return [];

        var known = JsonSerializer.Deserialize<KnownProjectRoots>(
            File.ReadAllText(_knownProjectRootsPath), _jsonOptions);
        return known?.RootPaths?.Where(path => !string.IsNullOrWhiteSpace(path)).ToArray()
            ?? throw new InvalidDataException("Known project roots could not be read.");
    }

    private static bool ContainsPath(string parentPath, string childPath)
    {
        var relativePath = Path.GetRelativePath(parentPath, childPath);
        return !Path.IsPathRooted(relativePath) && relativePath != ".." &&
            !relativePath.StartsWith($"..{Path.DirectorySeparatorChar}", StringComparison.Ordinal);
    }

    private static bool IsEmptyProjectSkeleton(string root)
    {
        if (!Directory.Exists(root))
            return false;

        ManagedWorkspaceFiles.EnsureLocalDirectories(root);
        var projectDirectory = GetProjectDirectory(root);
        if (Directory.GetFileSystemEntries(root).Length != 1 || !Directory.Exists(projectDirectory))
            return false;

        ManagedWorkspaceFiles.EnsureLocalDirectories(projectDirectory);
        var investigations = GetInvestigationsDirectory(root);
        var recordings = GetRecordingsDirectory(root);
        if (Directory.GetFileSystemEntries(projectDirectory).Length != 2 ||
            !Directory.Exists(investigations) || !Directory.Exists(recordings))
            return false;

        ManagedWorkspaceFiles.EnsureLocalDirectories(investigations);
        ManagedWorkspaceFiles.EnsureLocalDirectories(recordings);
        return !Directory.EnumerateFileSystemEntries(investigations).Any() &&
            !Directory.EnumerateFileSystemEntries(recordings).Any();
    }

    private static void DeleteDirectoryTree(string directory)
    {
        var attributes = File.GetAttributes(directory);
        if ((attributes & FileAttributes.ReparsePoint) != 0)
        {
            Directory.Delete(directory);
            return;
        }

        foreach (var file in Directory.EnumerateFiles(directory, "*", SearchOption.TopDirectoryOnly))
            File.Delete(file);
        foreach (var child in Directory.EnumerateDirectories(directory, "*", SearchOption.TopDirectoryOnly))
            DeleteDirectoryTree(child);

        Directory.Delete(directory);
    }

    // Delete only the project-owned storage. Files alongside .metricbreak may be
    // original customer data, even when the project was created in that folder.
    // The HTTP endpoint holds exclusive workspace access during this operation.
    internal bool TryDeleteProject(
        Guid projectId,
        string? expectedRootPath,
        string projectsFolder,
        out ProjectDeletionResult? result,
        out ProjectStoreError? error)
    {
        result = null;
        error = null;
        if (!_projectRoots.TryGetValue(projectId, out var root))
        {
            error = new("ProjectNotOpen", "Open the project before deleting it.");
            return false;
        }

        var comparison = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        if (!string.Equals(root, expectedRootPath, comparison))
        {
            error = new("ProjectChanged", "The project location changed. Refresh the project list and try again.");
            return false;
        }

        var fullRoot = Path.GetFullPath(root);
        var storage = GetProjectDirectory(fullRoot);
        if (string.Equals(fullRoot, Path.GetPathRoot(fullRoot), comparison) ||
            ContainsPath(fullRoot, _workspaceStatePath) ||
            ContainsPath(fullRoot, _knownProjectRootsPath) ||
            ContainsPath(fullRoot, Path.GetFullPath(projectsFolder)))
        {
            error = new("UnsafeProjectPath", "The project folder contains workspace state or is a protected folder.");
            return false;
        }

        ManagedWorkspaceFiles.EnsureLocalDirectories(storage);
        if (!TryLoadManifest(fullRoot, out var manifest, out error) || manifest is null)
            return false;
        if (manifest.ProjectId != projectId)
        {
            error = new("ProjectChanged", "The project manifest no longer matches this project. Refresh and try again.");
            return false;
        }

        var known = LoadKnownProjectRoots();
        if (known.Concat(_projectRoots.Values).Any(path =>
            ContainsPath(storage, Path.GetFullPath(path))))
        {
            error = new("UnsafeProjectPath", "The project storage contains another known project.");
            return false;
        }

        // Reject links before touching any files, including the manifest itself.
        EnsureDeletionTreeHasNoLinks(storage);

        var clearLast = false;
        if (File.Exists(_workspaceStatePath))
        {
            var last = JsonSerializer.Deserialize<WorkspaceState>(
                File.ReadAllText(_workspaceStatePath), _jsonOptions);
            clearLast = last is not null &&
                string.Equals(Path.GetFullPath(last.LastProjectRootPath), fullRoot, comparison);
        }

        // Rename first so no partially deleted project is visible as a valid
        // project. If metadata cannot be updated, restore the directory before
        // any file is permanently removed.
        var staged = Path.Combine(fullRoot, $".metricbreak-deleting-{Guid.NewGuid():N}");
        Directory.Move(storage, staged);
        try
        {
            if (clearLast)
                ManagedWorkspaceFiles.Delete(_workspaceStatePath);

            lock (_knownProjectRootsGate)
            {
                var remaining = known.Where(path =>
                    !string.Equals(Path.GetFullPath(path), fullRoot, comparison)).ToArray();
                AtomicJsonFile.Write(_knownProjectRootsPath,
                    JsonSerializer.Serialize(new KnownProjectRoots(remaining), _jsonOptions));
            }
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            Directory.Move(staged, storage);
            if (clearLast)
                PersistLastOpenedProject(fullRoot);
            throw;
        }

        _projectRoots.TryRemove(projectId, out _);
        string? cleanupWarning = null;
        try
        {
            DeleteDirectoryTree(staged);
            // Only remove an empty project folder; never remove original
            // recordings, exports, or other user files at the project root.
            if (!Directory.EnumerateFileSystemEntries(fullRoot).Any())
                Directory.Delete(fullRoot);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            cleanupWarning = $"Project removed from MetricBreak, but cleanup was incomplete. Review {staged} and {fullRoot} before deleting any remaining files.";
        }

        result = new(Directory.Exists(fullRoot), cleanupWarning);
        return true;
    }

    private static void EnsureDeletionTreeHasNoLinks(string directory)
    {
        if ((File.GetAttributes(directory) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("Project storage contains a symbolic link or junction. Deletion was refused.");

        foreach (var entry in Directory.EnumerateFileSystemEntries(directory))
        {
            var attributes = File.GetAttributes(entry);
            if ((attributes & FileAttributes.ReparsePoint) != 0)
                throw new IOException("Project storage contains a symbolic link or junction. Deletion was refused.");
            if ((attributes & FileAttributes.Directory) != 0)
                EnsureDeletionTreeHasNoLinks(entry);
        }
    }

    // Explicit activation is opt-in; the generic project API still supports multiple open projects.
    public bool TryActivateProject(Guid projectId, out ProjectStoreError? error)
    {
        lock (_projectCreationGate)
        {
            error = null;
            if (!_projectRoots.TryGetValue(projectId, out var root) ||
                !TryLoadManifest(root, out _, out error))
            {
                error ??= new ProjectStoreError("ProjectNotOpen", "Project is not open.");
                return false;
            }

            // Persist the new selection before closing other manifests. Never delete data.
            PersistLastOpenedProject(root);
            foreach (var id in _projectRoots.Keys)
                if (id != projectId) _projectRoots.TryRemove(id, out _);
            return true;
        }
    }

    public bool TryListRecordings(Guid projectId, out IReadOnlyList<ProjectRecordingIndexItem> recordings, out ProjectStoreError? error)
    {
        recordings = [];
        error = null;
        if (!_projectRoots.TryGetValue(projectId, out var root) ||
            !TryLoadManifest(root, out var manifest, out error) || manifest is null)
        {
            error ??= new ProjectStoreError("ProjectNotOpen", "Project is not open.");
            return false;
        }
        recordings = manifest.Recordings.Select(item => item.TreatmentMetadata is { } metadata
            ? item with { TreatmentMetadata = metadata with { IdentityStatus = WellIdentityValidator.GetStatus(manifest, metadata) } }
            : item).ToArray();
        return true;
    }

    public bool TryResolveRecording(Guid projectId, Guid recordingId, out ProjectRecordingIndexItem? item, out string? path, out ProjectStoreError? error)
    {
        item = null;
        path = null;
        if (!TryListRecordings(projectId, out var items, out error) ||
            !_projectRoots.TryGetValue(projectId, out var root)) return false;
        item = items.FirstOrDefault(recording => recording.RecordingId == recordingId);
        if (item is null || !TryResolveProjectStoragePath(root, item.RelativePath, "recordings", out var file) || !File.Exists(file))
        {
            error = new ProjectStoreError("ProjectRecordingNotFound", "Recording is not available in this project.");
            return false;
        }
        path = file;
        return true;
    }

    public bool TryGetWellIdentity(Guid projectId, out WellIdentityResponse? identity, out ProjectStoreError? error)
    {
        identity = null;
        error = null;
        if (!_projectRoots.TryGetValue(projectId, out var root))
        {
            error = new ProjectStoreError("ProjectNotFound", "Open the project first.");
            return false;
        }
        if (!TryLoadManifest(root, out var manifest, out error) || manifest is null) return false;
        identity = new WellIdentityResponse(manifest.ProjectName, manifest.WellApiUwi);
        return true;
    }

    public bool TrySetWellApiUwi(Guid projectId, string? apiUwi, out ProjectStoreError? error)
    {
        lock (_projectCreationGate)
        lock (_recordingArchiveGate)
            return TrySetWellApiUwiCore(projectId, apiUwi, out error);
    }

    private bool TrySetWellApiUwiCore(Guid projectId, string? apiUwi, out ProjectStoreError? error)
    {
        if (!TryGetWellIdentity(projectId, out _, out error)) return false;
        var root = _projectRoots[projectId];
        if (!TryLoadManifest(root, out var manifest, out error) || manifest is null) return false;
        if (!WellIdentityValidator.TryNormalizeApi(apiUwi, out var normalized))
        {
            error = new ProjectStoreError("InvalidWellApiUwi", "Use 10 to 14 digits, optionally separated by spaces or hyphens.");
            return false;
        }
        var updated = manifest with { WellApiUwi = normalized, UpdatedAtUtc = DateTimeOffset.UtcNow };
        // Do not silently invalidate existing treatment assignments when changing identity.
        foreach (var recording in updated.Recordings)
        {
            if (recording.TreatmentMetadata is { } metadata &&
                !WellIdentityValidator.TryValidate(updated, metadata with { WellConflictConfirmed = false }, out error))
                return false;
        }
        SaveManifest(root, updated with { Recordings = updated.Recordings.Select(item => item.TreatmentMetadata is { } metadata
            ? item with { TreatmentMetadata = metadata with { IdentityStatus = WellIdentityValidator.GetStatus(updated, metadata) } }
            : item).ToArray() });
        return true;
    }

    public bool TryUpdateRecordingMetadata(
        Guid projectId,
        Guid recordingId,
        TreatmentMetadataRecord metadata,
        out ProjectStoreError? error)
    {
        error = null;
        ArgumentNullException.ThrowIfNull(metadata);

        if (string.IsNullOrWhiteSpace(metadata.TreatmentName))
        {
            error = new ProjectStoreError("InvalidTreatmentMetadata", "Treatment name is required.");
            return false;
        }

        if (!TryListRecordings(projectId, out var recordings, out error) || !_projectRoots.TryGetValue(projectId, out var root))
            return false;

        var existing = recordings.FirstOrDefault(recording => recording.RecordingId == recordingId);
        if (existing is null)
        {
            error = new ProjectStoreError("ProjectRecordingNotFound", "Recording is not available in this project.");
            return false;
        }

        if (!string.Equals(existing.SourceContentHash, metadata.SourceContentHash, StringComparison.OrdinalIgnoreCase)
            || existing.SourceSizeInBytes != metadata.SourceSizeInBytes)
        {
            error = new ProjectStoreError("RecordingIdentityMismatch", "Treatment metadata source identity does not match the archived recording.");
            return false;
        }

        if (!TryLoadManifest(root, out var manifest, out error) || manifest is null)
            return false;

        metadata = metadata with { DetectedWellName = existing.TreatmentMetadata?.DetectedWellName ?? metadata.DetectedWellName, DetectedApiUwi = existing.TreatmentMetadata?.DetectedApiUwi ?? metadata.DetectedApiUwi, DetectionSource = existing.TreatmentMetadata?.DetectionSource ?? metadata.DetectionSource, OverrideReason = metadata.OverrideReason?.Trim() };
        if (!WellIdentityValidator.TryValidate(manifest, metadata, out error))
            return false;
        metadata = metadata with { IdentityStatus = WellIdentityValidator.GetStatus(manifest, metadata) };

        var updated = manifest.Recordings
            .Select(recording => recording.RecordingId == recordingId
                ? recording with { TreatmentMetadata = metadata }
                : recording)
            .ToArray();
        var updatedManifest = manifest with
        {
            SchemaVersion = _manifestSchemaVersion,
            UpdatedAtUtc = DateTimeOffset.UtcNow,
            Recordings = updated,
        };

        try
        {
            SaveManifest(root, updatedManifest);
            return true;
        }
        catch (IOException)
        {
            error = new ProjectStoreError("ManifestWriteFailed", "Treatment metadata could not be saved.");
            return false;
        }
        catch (UnauthorizedAccessException)
        {
            error = new ProjectStoreError("ManifestWriteFailed", "Access to project manifest storage was denied.");
            return false;
        }
    }

    public bool TryCloseProject(
        Guid projectId,
        out ProjectStoreError? error)
    {
        error = null;

        if (projectId == Guid.Empty)
        {
            error = new ProjectStoreError(
                "InvalidProjectId",
                "Project ID cannot be empty.");
            return false;
        }

        if (!_projectRoots.TryRemove(projectId, out _))
        {
            error = new ProjectStoreError(
                "ProjectNotOpen",
                "Project is not open in the current workspace.");
            return false;
        }

        if (_projectRoots.IsEmpty)
        {
            TryClearWorkspaceState();
        }

        return true;
    }

    public bool TryCreateProjectInFolder(
        string projectName,
        string folder,
        out ProjectSummaryResponse? project,
        out ProjectStoreError? error, string? apiUwi = null)
    {
        var rootPath = Path.Combine(folder, projectName);
        lock (_projectCreationGate)
        {
            if (File.Exists(rootPath) || (Directory.Exists(rootPath) && !IsEmptyProjectSkeleton(rootPath)))
            {
                project = null;
                error = new ProjectStoreError(
                    "ProjectAlreadyExists",
                    "The project folder already exists. Choose another project name.");
                return false;
            }

            return TryCreateProject(projectName, rootPath, out project, out error, apiUwi);
        }
    }

    public bool TryCreateProject(
        string projectName,
        string rootPath,
        out ProjectSummaryResponse? project,
        out ProjectStoreError? error, string? apiUwi = null)
    {
        lock (_projectCreationGate)
            return TryCreateProjectCore(projectName, rootPath, out project, out error, apiUwi, openProject: true);
    }

    private bool TryCreateProjectCore(string projectName, string rootPath, out ProjectSummaryResponse? project,
        out ProjectStoreError? error, string? apiUwi, bool openProject)
    {
        project = null;
        error = null;

        if (string.IsNullOrWhiteSpace(projectName))
        {
            error = new ProjectStoreError(
                "InvalidProjectName",
                "Project name is required.");
            return false;
        }

        if (string.IsNullOrWhiteSpace(rootPath))
        {
            error = new ProjectStoreError(
                "InvalidRootPath",
                "Project root path is required.");
            return false;
        }

        if (!WellIdentityValidator.TryNormalizeApi(apiUwi, out var normalizedApi))
        {
            error = new ProjectStoreError("InvalidWellApiUwi", "API/UWI must contain 10 to 14 digits.");
            return false;
        }

        var fullRootPath = Path.GetFullPath(rootPath);
        var manifestPath = GetManifestPath(fullRootPath);

        if (File.Exists(manifestPath))
        {
            error = new ProjectStoreError(
                "ProjectAlreadyExists",
                "A MetricBreak project already exists at this path.");
            return false;
        }

        Directory.CreateDirectory(GetProjectDirectory(fullRootPath));
        Directory.CreateDirectory(GetInvestigationsDirectory(fullRootPath));
        Directory.CreateDirectory(GetRecordingsDirectory(fullRootPath));

        var now = DateTimeOffset.UtcNow;

        var manifest = new ProjectManifest(
            SchemaVersion: _manifestSchemaVersion,
            ProjectId: Guid.NewGuid(),
            ProjectName: projectName,
            CreatedAtUtc: now,
            UpdatedAtUtc: now,
            Investigations: Array.Empty<ProjectInvestigationIndexItem>(),
            Recordings: Array.Empty<ProjectRecordingIndexItem>(), WellApiUwi: normalizedApi);

        // Remember a closed guided well before publication, so a successful
        // creation is discoverable even after its configured folder changes.
        if (!openProject) RememberProjectRoot(fullRootPath);
        SaveManifest(fullRootPath, manifest, overwrite: false);
        if (openProject)
        {
            RememberProjectRoot(fullRootPath);
            _projectRoots[manifest.ProjectId] = fullRootPath;
            PersistLastOpenedProject(fullRootPath);
        }

        project = new ProjectSummaryResponse(
            manifest.ProjectId,
            manifest.ProjectName,
            fullRootPath,
            manifest.Investigations.Count, manifest.Recordings.Count);

        return true;
    }

    public bool TryOpenProject(
        string rootPath,
        out ProjectSummaryResponse? project,
        out ProjectStoreError? error)
    {
        lock (_projectCreationGate)
            return TryOpenProjectCore(rootPath, out project, out error);
    }

    private bool TryOpenProjectCore(string rootPath, out ProjectSummaryResponse? project, out ProjectStoreError? error)
    {
        project = null;
        error = null;

        if (string.IsNullOrWhiteSpace(rootPath))
        {
            error = new ProjectStoreError(
                "InvalidRootPath",
                "Project root path is required.");
            return false;
        }

        var fullRootPath = Path.GetFullPath(rootPath);

        if (!TryLoadManifest(
                fullRootPath,
                out var manifest,
                out error)
            || manifest is null)
        {
            error ??= new ProjectStoreError(
                "ProjectNotFound",
                "No MetricBreak project was found at the provided path.");

            return false;
        }

        RememberProjectRoot(fullRootPath);
        _projectRoots[manifest.ProjectId] = fullRootPath;
        PersistLastOpenedProject(fullRootPath);

        project = new ProjectSummaryResponse(
            manifest.ProjectId,
            manifest.ProjectName,
            fullRootPath,
            manifest.Investigations.Count, manifest.Recordings.Count);

        return true;
    }


    public bool TrySaveInvestigation(
        Guid projectId,
        ExportedInvestigation investigation,
        out string? filePath,
        out ProjectStoreError? error)
    {
        filePath = null;
        error = null;

        ArgumentNullException.ThrowIfNull(investigation);

        if (!InvestigationSchema.IsSupported(investigation))
        {
            error = new ProjectStoreError(
                "UnsupportedInvestigationSchema",
                $"Investigation schema version '{investigation.SchemaVersion}' is not supported.");
            return false;
        }

        if (!_projectRoots.TryGetValue(projectId, out var rootPath))
        {
            error = new ProjectStoreError(
                "ProjectNotOpen",
                "Project is not open in the current workspace.");
            return false;
        }

        if (!TryLoadManifest(
                rootPath,
                out var manifest,
                out error)
            || manifest is null)
        {
            error ??= new ProjectStoreError(
                "ManifestLoadFailed",
                "Project manifest could not be loaded.");
            return false;
        }

        // Each save creates a new immutable revision.
        var relativePath = CreateInvestigationRevisionPath(
            investigation.InvestigationId);

        if (!TryResolveProjectStoragePath(rootPath, relativePath, "investigations", out var fullPath))
        {
            error = new ProjectStoreError("InvalidInvestigationPath", "Investigation path is outside project storage.");
            return false;
        }

        var json = JsonSerializer.Serialize(
            investigation,
            _jsonOptions);

        // Step 1: Publish the new investigation revision.
        // No existing revision is overwritten.
        try
        {
            AtomicJsonFile.Write(fullPath, json);
        }
        catch (IOException)
        {
            error = new ProjectStoreError(
                "InvestigationWriteFailed",
                "Investigation revision could not be written.");
            return false;
        }
        catch (UnauthorizedAccessException)
        {
            error = new ProjectStoreError(
                "InvestigationWriteFailed",
                "Access to investigation storage was denied.");
            return false;
        }

        // Step 2: Prepare the updated manifest.
        var updatedItems = manifest.Investigations
            .Where(item =>
                item.InvestigationId != investigation.InvestigationId)
            .ToList();

        updatedItems.Add(new ProjectInvestigationIndexItem(
            InvestigationId: investigation.InvestigationId,
            RelativePath: relativePath.Replace('\\', '/'),
            RecordingName: investigation.Recording.RecordingName,
            SourceContentHash: investigation.Recording.SourceContentHash,
            SourceSizeInBytes: investigation.Recording.SourceSizeInBytes,
            ExportedAtUtc: investigation.ExportedAtUtc,
            RecordingId: investigation.Recording.RecordingId));

        var updatedManifest = manifest with
        {
            SchemaVersion = _manifestSchemaVersion,
            UpdatedAtUtc = DateTimeOffset.UtcNow,
            Investigations = updatedItems,
        };

        // Step 3: Commit by publishing the manifest.
        try
        {
            // Allows tests to simulate a failure before
            // the manifest is committed.
            _beforeManifestCommit?.Invoke();

            SaveManifest(rootPath, updatedManifest);
        }
        catch (IOException)
        {
            error = new ProjectStoreError(
                "ManifestWriteFailed",
                "Investigation revision was written, but the " +
                "project manifest could not be updated.");

            return false;
        }
        catch (UnauthorizedAccessException)
        {
            error = new ProjectStoreError(
                "ManifestWriteFailed",
                "Access to project manifest storage was denied.");

            return false;
        }

        // Only report success after manifest publication.
        filePath = fullPath;
        return true;
    }


    public bool TryLoadInvestigation(
        Guid projectId,
        Guid investigationId,
        out ExportedInvestigation? investigation,
        out ProjectStoreError? error)
    {
        investigation = null;
        error = null;

        if (!_projectRoots.TryGetValue(projectId, out var rootPath))
        {
            error = new ProjectStoreError(
                "ProjectNotOpen",
                "Project is not open in the current workspace.");
            return false;
        }

        if (!TryLoadManifest(
                rootPath,
                out var manifest,
                out error)
            || manifest is null)
        {
            error ??= new ProjectStoreError(
                "ManifestLoadFailed",
                "Project manifest could not be loaded.");
            return false;
        }

        var indexItem = manifest.Investigations
            .FirstOrDefault(item => item.InvestigationId == investigationId);

        if (indexItem is null)
        {
            error = new ProjectStoreError(
                "InvestigationNotFound",
                "Investigation was not found in the project.");
            return false;
        }

        if (!TryResolveProjectStoragePath(rootPath, indexItem.RelativePath, "investigations", out var fullPath))
        {
            error = new ProjectStoreError("InvalidInvestigationPath", "Investigation path is outside project storage.");
            return false;
        }

        if (!File.Exists(fullPath))
        {
            error = new ProjectStoreError(
                "InvestigationFileMissing",
                "Investigation file is missing from project storage.");
            return false;
        }

        try
        {
            var json = File.ReadAllText(fullPath);

            investigation = JsonSerializer.Deserialize<ExportedInvestigation>(
                json,
                _jsonOptions);

            if (investigation is null)
            {
                error = new ProjectStoreError(
                    "InvestigationParseFailed",
                    "Investigation file could not be parsed.");
                return false;
            }

            if (!InvestigationSchema.IsSupported(investigation))
            {
                error = new ProjectStoreError(
                    "UnsupportedInvestigationSchema",
                    $"Investigation schema version '{investigation.SchemaVersion}' is not supported.");
                investigation = null;
                return false;
            }

            investigation = InvestigationDocumentNormalizer.Normalize(investigation);
            return true;
        }
        catch (JsonException)
        {
            error = new ProjectStoreError(
                "InvestigationParseFailed",
                "Investigation file contains invalid JSON.");
            return false;
        }
    }

    public bool TryEnsureRecordingArchive(
        Guid projectId,
        Guid recordingId,
        string sourceContentHash,
        long sourceSizeInBytes,
        string sourceName,
        string workspaceArchivePath,
        out ProjectStoreError? error,
        RecordingExportSnapshot? recording = null,
        TreatmentMetadataRecord? treatmentMetadata = null)
    {
        lock (_recordingArchiveGate)
            return TryEnsureRecordingArchiveCore(projectId, recordingId, sourceContentHash, sourceSizeInBytes,
                sourceName, workspaceArchivePath, out error, recording, treatmentMetadata);
    }

    private bool TryEnsureRecordingArchiveCore(Guid projectId, Guid recordingId, string sourceContentHash,
        long sourceSizeInBytes, string sourceName, string workspaceArchivePath, out ProjectStoreError? error,
        RecordingExportSnapshot? recording, TreatmentMetadataRecord? treatmentMetadata,
        string? verifiedRoot = null)
    {
        error = null;

        if (treatmentMetadata is not null && (string.IsNullOrWhiteSpace(treatmentMetadata.TreatmentName)
            || !string.Equals(treatmentMetadata.SourceContentHash, sourceContentHash, StringComparison.OrdinalIgnoreCase)
            || treatmentMetadata.SourceSizeInBytes != sourceSizeInBytes))
        {
            error = new ProjectStoreError("InvalidTreatmentMetadata", "Treatment name and matching source identity are required.");
            return false;
        }

        if (recordingId == Guid.Empty)
        {
            error = new ProjectStoreError(
                "InvalidRecordingId",
                "Recording ID cannot be empty.");
            return false;
        }

        if (string.IsNullOrWhiteSpace(workspaceArchivePath) || !File.Exists(workspaceArchivePath))
        {
            error = new ProjectStoreError(
                "RecordingArchiveMissing",
                "Workspace recording archive was not found.");
            return false;
        }

        var rootPath = verifiedRoot;
        if (rootPath is null)
        {
            if (!_projectRoots.TryGetValue(projectId, out var openRoot))
            {
                error = new ProjectStoreError(
                    "ProjectNotOpen",
                    "Project is not open in the current workspace.");
                return false;
            }
            rootPath = openRoot;
        }

        if (!TryLoadManifest(
                rootPath,
                out var manifest,
                out error)
            || manifest is null || manifest.ProjectId != projectId)
        {
            error ??= new ProjectStoreError(
                "ManifestLoadFailed",
                "Project manifest could not be loaded.");
            return false;
        }

        if (treatmentMetadata is not null)
        {
            if (!WellIdentityValidator.TryValidate(manifest, treatmentMetadata, out error)) return false;
            treatmentMetadata = treatmentMetadata with { IdentityStatus = WellIdentityValidator.GetStatus(manifest, treatmentMetadata), OverrideReason = treatmentMetadata.OverrideReason?.Trim() };
        }

        var relativePath = CreateRecordingRelativePath(recordingId);
        if (!TryResolveProjectStoragePath(rootPath, relativePath, "recordings", out var destinationPath))
        {
            error = new ProjectStoreError("InvalidRecordingPath", "Recording path is outside project storage.");
            return false;
        }

        var existing = manifest.Recordings
            .FirstOrDefault(item => item.RecordingId == recordingId);

        if (verifiedRoot is not null && (existing is not null || File.Exists(destinationPath)))
        {
            error = new("RecordingIdentityMismatch", "An existing project recording or archive prevents safe assignment.");
            return false;
        }

        if (existing is not null
            && File.Exists(destinationPath)
            && string.Equals(
                existing.SourceContentHash,
                sourceContentHash,
                StringComparison.OrdinalIgnoreCase)
            && existing.SourceSizeInBytes == sourceSizeInBytes)
        {
            if (treatmentMetadata is not null)
            {
                if (existing.TreatmentMetadata is { } saved)
                {
                    if ((saved with { IdentityStatus = treatmentMetadata.IdentityStatus }) == (treatmentMetadata with { ConfirmedAtUtc = saved.ConfirmedAtUtc })) return true;
                    error = new ProjectStoreError("TreatmentAlreadyRegistered", "Treatment already registered with different metadata. Edit the existing treatment instead.");
                    return false;
                }
                return TryUpdateRecordingMetadata(projectId, recordingId, treatmentMetadata, out error);
            }
            if (existing.Recording is null && recording is not null)
            {
                SaveManifest(rootPath, manifest with { Recordings = manifest.Recordings
                    .Select(item => item.RecordingId == recordingId ? item with { Recording = recording } : item).ToArray() });
            }
            return true;
        }

        if (treatmentMetadata is not null && existing is not null)
        {
            error = new ProjectStoreError("RecordingIdentityMismatch", "Existing recording cannot be replaced by treatment registration.");
            return false;
        }

        var temporaryPath = destinationPath + "." + Guid.NewGuid().ToString("N") + ".tmp";
        var published = false;

        try
        {
            Directory.CreateDirectory(GetRecordingsDirectory(rootPath));
            if (treatmentMetadata is null)
                File.Copy(workspaceArchivePath, destinationPath, overwrite: true);
            else
            {
                File.Copy(workspaceArchivePath, temporaryPath);
                using (var stream = new FileStream(temporaryPath, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
                {
                    var hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(stream));
                    if (stream.Length != sourceSizeInBytes || !string.Equals(hash, sourceContentHash, StringComparison.OrdinalIgnoreCase))
                    {
                        error = new ProjectStoreError("RecordingIdentityMismatch", "Source bytes do not match catalog identity.");
                        return false;
                    }
                    stream.Flush(flushToDisk: true);
                }
                File.Move(temporaryPath, destinationPath, overwrite: verifiedRoot is null);
                published = true;
            }
        }
        catch (IOException)
        {
            error = new ProjectStoreError(
                "RecordingArchiveFailed",
                "Recording could not be copied into the project.");
            return false;
        }
        catch (UnauthorizedAccessException)
        {
            error = new ProjectStoreError(
                "RecordingArchiveFailed",
                "Access to project recording storage was denied.");
            return false;
        }

        finally
        {
            if (File.Exists(temporaryPath)) TryDeleteTreatmentFile(temporaryPath);
        }

        var updatedRecordings = manifest.Recordings
            .Where(item => item.RecordingId != recordingId)
            .ToList();

        updatedRecordings.Add(new ProjectRecordingIndexItem(
            RecordingId: recordingId,
            RelativePath: relativePath,
            SourceName: string.IsNullOrWhiteSpace(sourceName)
                ? Path.GetFileName(workspaceArchivePath)
                : sourceName,
            SourceContentHash: sourceContentHash,
            SourceSizeInBytes: sourceSizeInBytes,
            ArchivedAtUtc: DateTimeOffset.UtcNow,
            Recording: recording,
            TreatmentMetadata: treatmentMetadata));

        var updatedManifest = manifest with
        {
            SchemaVersion = _manifestSchemaVersion,
            UpdatedAtUtc = DateTimeOffset.UtcNow,
            Recordings = updatedRecordings,
        };

        try
        {
            if (treatmentMetadata is not null) _beforeManifestCommit?.Invoke();
            SaveManifest(rootPath, updatedManifest);
        }
        catch (IOException)
        {
            if (published) TryDeleteTreatmentFile(destinationPath);
            error = new ProjectStoreError(
                "ManifestWriteFailed",
                "The project manifest could not be updated.");
            return false;
        }
        catch (UnauthorizedAccessException)
        {
            if (published) TryDeleteTreatmentFile(destinationPath);
            error = new ProjectStoreError(
                "ManifestWriteFailed",
                "Access to project manifest storage was denied.");
            return false;
        }

        return true;
    }

    private static void TryDeleteTreatmentFile(string path)
    {
        try { File.Delete(path); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    public bool TryGetRecordingArchivePath(
        Guid projectId,
        ExportedInvestigation investigation,
        out string? archivePath,
        out ProjectStoreError? error)
    {
        archivePath = null;
        error = null;

        if (!_projectRoots.TryGetValue(projectId, out var rootPath))
        {
            error = new ProjectStoreError(
                "ProjectNotOpen",
                "Project is not open in the current workspace.");
            return false;
        }

        if (!TryLoadManifest(
                rootPath,
                out var manifest,
                out error)
            || manifest is null)
        {
            error ??= new ProjectStoreError(
                "ManifestLoadFailed",
                "Project manifest could not be loaded.");
            return false;
        }

        var recording = investigation.Recording;
        var indexItem = manifest.Recordings.FirstOrDefault(item =>
            item.RecordingId == recording.RecordingId
            && recording.RecordingId != Guid.Empty);

        if (indexItem is null)
        {
            error = new ProjectStoreError(
                "ProjectRecordingNotFound",
                "Recording is not archived in this project.");
            return false;
        }

        if (!string.Equals(indexItem.SourceContentHash, recording.SourceContentHash, StringComparison.OrdinalIgnoreCase)
            || indexItem.SourceSizeInBytes != recording.SourceSizeInBytes)
        {
            error = new ProjectStoreError(
                "ProjectRecordingMismatch",
                "Project recording does not match the saved investigation.");
            return false;
        }

        if (!TryResolveProjectStoragePath(rootPath, indexItem.RelativePath, "recordings", out var fullPath))
        {
            error = new ProjectStoreError("InvalidRecordingPath", "Recording path is outside project storage.");
            return false;
        }

        if (!File.Exists(fullPath))
        {
            error = new ProjectStoreError(
                "ProjectRecordingMissing",
                "Project recording file is missing.");
            return false;
        }

        archivePath = fullPath;
        return true;
    }

    public bool TryListInvestigations(
        Guid projectId,
        out IReadOnlyList<ProjectInvestigationItemResponse>? investigations,
        out ProjectStoreError? error)
    {
        investigations = null;
        error = null;

        if (!_projectRoots.TryGetValue(projectId, out var rootPath))
        {
            error = new ProjectStoreError(
                "ProjectNotOpen",
                "Project is not open in the current workspace.");
            return false;
        }

        if (!TryLoadManifest(
                rootPath,
                out var manifest,
                out error)
            || manifest is null)
        {
            error ??= new ProjectStoreError(
                "ManifestLoadFailed",
                "Project manifest could not be loaded.");
            return false;
        }

        investigations = manifest.Investigations
            .Select(item => new ProjectInvestigationItemResponse(
                item.InvestigationId,
                item.RecordingName,
                item.RelativePath,
                item.ExportedAtUtc,
                item.SourceContentHash,
                item.SourceSizeInBytes,
                item.RecordingId))
            .ToArray();

        return true;
    }

    public bool TryDeleteInvestigation(
        Guid projectId,
        Guid investigationId,
        out ProjectStoreError? error)
    {
        error = null;

        if (!_projectRoots.TryGetValue(projectId, out var rootPath))
        {
            error = new ProjectStoreError(
                "ProjectNotOpen",
                "Project is not open in the current workspace.");
            return false;
        }

        if (!TryLoadManifest(
                rootPath,
                out var manifest,
                out error)
            || manifest is null)
        {
            error ??= new ProjectStoreError(
                "ManifestLoadFailed",
                "Project manifest could not be loaded.");
            return false;
        }

        var indexItem = manifest.Investigations
            .FirstOrDefault(item => item.InvestigationId == investigationId);

        if (indexItem is null)
        {
            error = new ProjectStoreError(
                "InvestigationNotFound",
                "Investigation was not found in the project.");
            return false;
        }

        if (!TryResolveProjectStoragePath(rootPath, indexItem.RelativePath, "investigations", out var fullPath))
        {
            error = new ProjectStoreError("InvalidInvestigationPath", "Investigation path is outside project storage.");
            return false;
        }

        if (File.Exists(fullPath))
        {
            try
            {
                File.Delete(fullPath);
            }
            catch (IOException)
            {
                error = new ProjectStoreError(
                    "InvestigationDeleteFailed",
                    "Investigation file could not be deleted.");
                return false;
            }
            catch (UnauthorizedAccessException)
            {
                error = new ProjectStoreError(
                    "InvestigationDeleteFailed",
                    "Access to investigation file was denied.");
                return false;
            }
        }

        var updatedItems = manifest.Investigations
            .Where(item => item.InvestigationId != investigationId)
            .ToArray();

        var updatedManifest = manifest with
        {
            SchemaVersion = _manifestSchemaVersion,
            UpdatedAtUtc = DateTimeOffset.UtcNow,
            Investigations = updatedItems,
        };

        try
        {
            SaveManifest(rootPath, updatedManifest);
        }
        catch (IOException)
        {
            error = new ProjectStoreError(
                "ManifestWriteFailed",
                "Investigation was removed, but the project manifest could not be updated.");
            return false;
        }
        catch (UnauthorizedAccessException)
        {
            error = new ProjectStoreError(
                "ManifestWriteFailed",
                "Access to project manifest storage was denied.");
            return false;
        }

        return true;
    }

    private bool TryLoadManifest(
        string rootPath,
        out ProjectManifest? manifest,
        out ProjectStoreError? error)
    {
        manifest = null;
        error = null;

        string json;
        try
        {
            // Inspect the storage root itself. A missing directory or an
            // unreadable path is not evidence of a symbolic link. Avoid
            // probing a redundant "." path when validating the root.
            var storageRoot = Path.GetFullPath(GetProjectDirectory(rootPath));
            var storageAttributes = File.GetAttributes(storageRoot);
            if ((storageAttributes & FileAttributes.ReparsePoint) != 0 ||
                (storageAttributes & FileAttributes.Directory) == 0)
            {
                error = new ProjectStoreError("InvalidProjectStoragePath",
                    "The .metricbreak storage folder must be a regular directory, not a symbolic link, junction or file.");
                return false;
            }

            var manifestPath = GetManifestPath(rootPath);
            var manifestAttributes = File.GetAttributes(manifestPath);
            if ((manifestAttributes & (FileAttributes.ReparsePoint | FileAttributes.Directory)) != 0)
            {
                error = new ProjectStoreError("InvalidProjectStoragePath",
                    "The project manifest must be a regular file inside the .metricbreak storage folder.");
                return false;
            }

            json = File.ReadAllText(manifestPath);
        }
        catch (Exception exception) when (exception is FileNotFoundException or DirectoryNotFoundException)
        {
            error = new ProjectStoreError(
                "ProjectNotFound",
                "No MetricBreak project was found at the provided path. Check that the .metricbreak folder and project manifest exist.");
            return false;
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            error = new ProjectStoreError(
                "ProjectStorageUnavailable",
                "Unable to read the project storage. Check that the folder is accessible, its permissions allow reading, and the path is not too long.");
            return false;
        }

        try
        {
            var storage = JsonSerializer.Deserialize<ProjectManifestStorage>(
                json,
                _jsonOptions);

            if (storage is null)
            {
                error = new ProjectStoreError(
                    "ManifestCorrupt",
                    "Project manifest could not be parsed.");
                return false;
            }

            manifest = new ProjectManifest(
                storage.SchemaVersion,
                storage.ProjectId,
                storage.ProjectName,
                storage.CreatedAtUtc,
                storage.UpdatedAtUtc,
                storage.Investigations ?? [],
                storage.Recordings ?? [],
                storage.WellApiUwi);
        }
        catch (JsonException)
        {
            error = new ProjectStoreError(
                "ManifestCorrupt",
                "Project manifest contains invalid JSON.");
            return false;
        }

        if (manifest is null)
        {
            error = new ProjectStoreError(
                "ManifestCorrupt",
                "Project manifest could not be parsed.");
            return false;
        }

        if (manifest.SchemaVersion != _manifestSchemaVersion)
        {
            error = new ProjectStoreError(
                "UnsupportedManifestSchema",
                $"Project manifest schema version '{manifest.SchemaVersion}' is not supported.");
            return false;
        }

        if (manifest.Investigations.Any(item =>
                !TryResolveProjectStoragePath(rootPath, item.RelativePath, "investigations", out _)) ||
            manifest.Recordings.Any(item =>
                !TryResolveProjectStoragePath(rootPath, item.RelativePath, "recordings", out _)))
        {
            error = new ProjectStoreError("InvalidManifestPath", "Project manifest contains a path outside project storage.");
            return false;
        }

        return true;
    }

    private static void SaveManifest(
        string rootPath,
        ProjectManifest manifest,
        bool overwrite = true)
    {
        var manifestPath = GetManifestPath(rootPath);
        var json = JsonSerializer.Serialize(manifest, _jsonOptions);
        AtomicJsonFile.Write(manifestPath, json, overwrite: overwrite);
    }

    private static string GetProjectDirectory(string rootPath)
    {
        return Path.Combine(rootPath, ".metricbreak");
    }

    private static bool TryResolveProjectStoragePath(
        string rootPath,
        string relativePath,
        string expectedDirectory,
        out string fullPath)
    {
        fullPath = "";
        if (string.IsNullOrWhiteSpace(relativePath) || Path.IsPathRooted(relativePath))
            return false;

        try
        {
            var storageRoot = Path.GetFullPath(GetProjectDirectory(rootPath));
            var candidate = Path.GetFullPath(Path.Combine(
                storageRoot,
                relativePath.Replace('/', Path.DirectorySeparatorChar)
                    .Replace('\\', Path.DirectorySeparatorChar)));
            var expectedRoot = Path.GetFullPath(Path.Combine(storageRoot, expectedDirectory));
            var comparison = OperatingSystem.IsWindows()
                ? StringComparison.OrdinalIgnoreCase
                : StringComparison.Ordinal;

            if (!candidate.StartsWith(EnsureTrailingSeparator(storageRoot), comparison) ||
                !candidate.StartsWith(EnsureTrailingSeparator(expectedRoot), comparison) ||
                HasReparsePointInPath(storageRoot, candidate))
                return false;

            fullPath = candidate;
            return true;
        }
        catch (Exception exception) when (exception is ArgumentException or IOException or UnauthorizedAccessException or NotSupportedException)
        {
            return false;
        }
    }

    private static string EnsureTrailingSeparator(string path) =>
        Path.EndsInDirectorySeparator(path) ? path : path + Path.DirectorySeparatorChar;

    private static bool HasReparsePointInPath(string root, string candidate)
    {
        var current = root;
        try
        {
            if ((File.GetAttributes(root) & FileAttributes.ReparsePoint) != 0)
                return true;

            var relative = Path.GetRelativePath(root, candidate);
            foreach (var segment in relative.Split(Path.DirectorySeparatorChar, StringSplitOptions.RemoveEmptyEntries))
            {
                current = Path.Combine(current, segment);
                try
                {
                    if ((File.GetAttributes(current) & FileAttributes.ReparsePoint) != 0)
                        return true;
                }
                catch (FileNotFoundException)
                {
                    return false;
                }
                catch (DirectoryNotFoundException)
                {
                    return false;
                }
            }

            return false;
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or ArgumentException)
        {
            return true;
        }
    }

    private static string GetInvestigationsDirectory(string rootPath)
    {
        return Path.Combine(GetProjectDirectory(rootPath), "investigations");
    }

    private static string GetRecordingsDirectory(string rootPath)
    {
        return Path.Combine(GetProjectDirectory(rootPath), "recordings");
    }

    private static string CreateRecordingRelativePath(Guid recordingId)
    {
        return Path.Combine("recordings", $"{recordingId:N}.csv")
            .Replace('\\', '/');
    }

    private static string GetManifestPath(string rootPath)
    {
        return Path.Combine(GetProjectDirectory(rootPath), "project.mbproj.json");
    }

    private void PersistLastOpenedProject(string rootPath)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(_workspaceStatePath)!);

        var state = new WorkspaceState(rootPath);
        var json = JsonSerializer.Serialize(state, _jsonOptions);

        AtomicJsonFile.Write(_workspaceStatePath, json);
    }

    private void TryClearWorkspaceState()
    {
        if (File.Exists(_workspaceStatePath))
        {
            File.Delete(_workspaceStatePath);
        }
    }


    private static string CreateInvestigationRevisionPath(
        Guid investigationId)
    {
        var revisionId = Guid.NewGuid();

        return Path.Combine(
            "investigations",
            $"{investigationId:N}-{revisionId:N}.json");
    }


    private sealed record ProjectManifestStorage(
        int SchemaVersion,
        Guid ProjectId,
        string ProjectName,
        DateTimeOffset CreatedAtUtc,
        DateTimeOffset UpdatedAtUtc,
        IReadOnlyList<ProjectInvestigationIndexItem>? Investigations,
        IReadOnlyList<ProjectRecordingIndexItem>? Recordings,
        string? WellApiUwi = null);

    private sealed record WorkspaceState(string LastProjectRootPath);
    private sealed record KnownProjectRoots(IReadOnlyList<string>? RootPaths);
}
