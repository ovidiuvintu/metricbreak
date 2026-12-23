using MetricBreak.Api.Investigations;
using MetricBreak.Api.CsvMappings;
using MetricBreak.Api.Recordings;
using MetricBreak.Api.Sessions;
using MetricBreak.Api.Triage;

namespace MetricBreak.Api.Workspaces;

internal sealed class WorkspaceReset(
    ProjectWorkspaceStore projects,
    WorkspaceInvestigationStore investigations,
    RecordingCatalogStore recordings,
    RecordingSampleWindowService samples,
    ReplaySessionManager sessions,
    TriageScanManifestStore triage,
    ProjectLocationSettings projectLocation,
    CsvMappingStore csvMappings)
{
    internal const string Route = "/api/workspace/reset";
    internal const string Confirmation = "DELETE";

    internal IReadOnlyList<string> DeleteLocalData()
    {
        sessions.CloseAll();
        samples.ClearCache();

        var failures = new List<string>();
        Delete("Projects", () => failures.AddRange(projects.DeleteAllProjectDirectories(projectLocation.Get().Folder)));
        Delete("Saved investigations", investigations.DeleteAll);
        Delete("Imported recordings", recordings.DeleteAll);
        Delete("Saved Triage scans", triage.DeleteAll);
        Delete("CSV mappings", csvMappings.DeleteAll);
        return failures;

        void Delete(string label, Action action)
        {
            try
            {
                action();
            }
            catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
            {
                failures.Add($"{label}: {exception.Message}");
            }
        }
    }
}

internal sealed record ResetWorkspaceRequest(string? Confirmation);
