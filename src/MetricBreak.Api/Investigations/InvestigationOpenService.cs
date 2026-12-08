using MetricBreak.Api.Sessions;
using MetricBreak.Api.Workspaces;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Investigations;

public sealed class InvestigationOpenService
{
    private readonly ProjectWorkspaceStore _projectStore;
    private readonly CsvRecordingImporter _importer;
    private readonly ReplaySessionManager _sessions;

    public InvestigationOpenService(
        ProjectWorkspaceStore projectStore,
        CsvRecordingImporter importer,
        ReplaySessionManager sessions)
    {
        _projectStore = projectStore;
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

        if (projectId is not Guid selectedProjectId)
        {
            error = "A project is required for investigations.";
            return false;
        }

        if (!_projectStore.TryGetRecordingArchivePath(
                selectedProjectId,
                investigation,
                out var archivePath,
                out var archiveError) || archivePath is null)
        {
            error = archiveError?.Message ?? "Project recording archive could not be found.";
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
                    : null);
        }
        catch (Exception exception) when (
            exception is ArgumentException or FormatException or InvalidDataException)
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
            snapshot.ExecutionState.Status.ToString());

        return true;
    }

}
