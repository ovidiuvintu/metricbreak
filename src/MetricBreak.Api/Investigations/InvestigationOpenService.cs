using MetricBreak.Api.Recordings;
using MetricBreak.Api.Sessions;
using MetricBreak.Api.Workspaces;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Investigations;

public sealed class InvestigationOpenService
{
    private readonly ProjectWorkspaceStore _projectStore;
    private readonly RecordingCatalogStore _catalog;
    private readonly CsvRecordingImporter _importer;
    private readonly ReplaySessionManager _sessions;

    public InvestigationOpenService(
        ProjectWorkspaceStore projectStore,
        RecordingCatalogStore catalog,
        CsvRecordingImporter importer,
        ReplaySessionManager sessions)
    {
        _projectStore = projectStore;
        _catalog = catalog;
        _importer = importer;
        _sessions = sessions;
    }

    public bool TryOpen(
        ExportedInvestigation investigation,
        Guid? projectId,
        out OpenInvestigationResponse? response,
        out string? error)
    {
        response = null;
        error = null;

        investigation = InvestigationDocumentNormalizer.Normalize(investigation);

        string archivePath;
        if (InvestigationPersistence.HasProject(projectId))
        {
            if (!_projectStore.TryGetRecordingArchivePath(
                    projectId!.Value,
                    investigation,
                    out var projectArchive,
                    out var archiveError) || projectArchive is null)
            {
                error = archiveError?.Message ?? "Project recording archive could not be found.";
                return false;
            }

            archivePath = projectArchive;
        }
        else if (!TryCatalogArchivePath(investigation, out archivePath))
        {
            error = "Import the CSV again. This investigation's recording is no longer in the workspace catalog.";
            return false;
        }

        var importRecordingId = investigation.Recording.RecordingId;
        var mapping = TimestampMappingSnapshots.ToMapping(investigation.Recording.TimestampMapping);

        ImportedCsvRecording imported;
        try
        {
            imported = _importer.Import(
                archivePath,
                mapping,
                recordingId: importRecordingId != Guid.Empty
                    ? importRecordingId
                    : null,
                channelMappings: investigation.Recording.ChannelMappings,
                expectedContentHash: investigation.Recording.SourceContentHash ?? "",
                expectedSizeInBytes: investigation.Recording.SourceSizeInBytes);
        }
        catch (Exception exception) when (
            exception is ArgumentException or FormatException or InvalidDataException or IOException or UnauthorizedAccessException)
        {
            error = exception.Message;
            return false;
        }

        if (!string.Equals(
                imported.Recording.Source.ContentHash,
                investigation.Recording.SourceContentHash,
                StringComparison.OrdinalIgnoreCase)
            || imported.Recording.Source.SizeInBytes !=
                investigation.Recording.SourceSizeInBytes)
        {
            error = "Project recording does not match the saved investigation.";
            return false;
        }

        if (!_sessions.TryImportInvestigation(
                imported,
                investigation,
                out var sessionId,
                out var importError))
        {
            error = importError ?? "Unable to restore investigation session.";
            return false;
        }

        if (!_sessions.TryGetSnapshot(sessionId, out var snapshot)
            || snapshot is null)
        {
            _sessions.Remove(sessionId);
            error = "Session was created but could not be read.";
            return false;
        }

        response = new OpenInvestigationResponse(
            sessionId,
            investigation.InvestigationId,
            snapshot.RecordingId,
            snapshot.RecordingName,
            investigation.Metadata?.Name,
            snapshot.SampleCount,
            snapshot.Position.SequenceNumber,
            snapshot.ExecutionState.Status.ToString(),
            imported.Metadata);

        return true;
    }

    private bool TryCatalogArchivePath(ExportedInvestigation investigation, out string archivePath)
    {
        archivePath = "";
        var recording = investigation.Recording;
        if (recording.RecordingId != Guid.Empty
            && _catalog.TryGet(recording.RecordingId, out var byId)
            && byId is not null
            && string.Equals(byId.SourceContentHash, recording.SourceContentHash, StringComparison.OrdinalIgnoreCase)
            && byId.SourceSizeInBytes == recording.SourceSizeInBytes)
        {
            archivePath = _catalog.GetArchiveFilePath(byId);
            return File.Exists(archivePath);
        }

        if (_catalog.TryFindBySource(recording.SourceContentHash, recording.SourceSizeInBytes, out var bySource)
            && bySource is not null)
        {
            archivePath = _catalog.GetArchiveFilePath(bySource);
            return File.Exists(archivePath);
        }

        return false;
    }

}
