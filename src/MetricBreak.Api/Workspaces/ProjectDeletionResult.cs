namespace MetricBreak.Api.Workspaces;

internal sealed record DeleteProjectRequest(string? Confirmation, string? RootPath);

internal sealed record ProjectDeletionResult(bool ProjectFolderRetained, string? CleanupWarning);
