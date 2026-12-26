
using MetricBreak.Api.Workspaces;

namespace MetricBreak.Api.Endpoints;

internal static class ProjectEndpoints
{
    private const string _projectTag = "Projects";
    public static WebApplication MapProjectEndpoints(
        this WebApplication app)
    {
        app.MapGet("/api/projects/{projectId:guid}/well-identity",
            (Guid projectId, ProjectWorkspaceStore store) =>
                WithProjectStorageErrors(() => store.TryGetWellIdentity(projectId, out var identity, out var error)
                    ? Results.Ok(identity) : Results.BadRequest(ToErrorBody(error!)), app.Logger, "Unable to read well identity."));
        app.MapPut("/api/projects/{projectId:guid}/well-identity",
            (Guid projectId, UpdateWellIdentityRequest request, ProjectWorkspaceStore store) =>
                WithProjectStorageErrors(() => store.TrySetWellApiUwi(projectId, request.ApiUwi, out var error)
                    ? Results.NoContent() : Results.BadRequest(ToErrorBody(error!)), app.Logger, "Unable to save well identity."));

        app.MapGet("/api/projects/location", (ProjectLocationSettings settings) =>
            WithProjectStorageErrors(() => Results.Ok(settings.Get()), app.Logger, "Unable to read the project folder setting."))
            .WithName("GetProjectLocation")
            .WithTags(_projectTag)
            .Produces<ProjectLocation>();

        app.MapPut("/api/projects/location", (UpdateProjectLocationRequest request, ProjectLocationSettings settings) =>
            WithProjectStorageErrors(() =>
            {
                try
                {
                    return Results.Ok(settings.Save(request.Folder));
                }
                catch (ArgumentException exception)
                {
                    return Results.BadRequest(new { ErrorCode = "InvalidProjectLocation", Error = exception.Message });
                }
            }, app.Logger, "Unable to save the project folder setting."))
            .WithName("UpdateProjectLocation")
            .WithTags(_projectTag)
            .Produces<ProjectLocation>()
            .Produces(StatusCodes.Status400BadRequest);

        app.MapPost(
            "/api/projects",
            (
                CreateProjectRequest request,
                ProjectWorkspaceStore projectStore,
                ProjectLocationSettings settings) =>
            WithProjectStorageErrors(() =>
            {
                var name = request.ProjectName?.Trim();
                if (string.IsNullOrEmpty(name))
                    return Results.BadRequest(new { ErrorCode = "InvalidProjectName", Error = "Project name is required." });
                var rootPath = request.RootPath;
                ProjectSummaryResponse? project;
                ProjectStoreError? error;
                bool created;
                if (string.IsNullOrWhiteSpace(rootPath))
                {
                    if (name is "." or ".."
                        || name.EndsWith('.') || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0
                        || name.Any(char.IsControl)
                        || name.IndexOfAny(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) >= 0
                        || System.Text.RegularExpressions.Regex.IsMatch(name, @"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)", System.Text.RegularExpressions.RegexOptions.IgnoreCase))
                        return Results.BadRequest(new { ErrorCode = "InvalidProjectName", Error = "Enter a project name that can be used as a folder name." });
                    created = projectStore.TryCreateProjectInFolder(name, settings.Get().Folder, out project, out error, request.ApiUwi);
                }
                else
                {
                    created = projectStore.TryCreateProject(name, rootPath, out project, out error, request.ApiUwi);
                }
                if (!created || project is null)
                {
                    return Results.BadRequest(ToErrorBody(
                        error ?? new ProjectStoreError(
                            "ProjectCreateFailed",
                            "Unable to create project.")));
                }

                return Results.Created(
                    $"/api/projects/{project.ProjectId}",
                    project);
            }, app.Logger, "Unable to create the project. Check the projects folder and its permissions."))
            .WithName("CreateProject")
            .WithTags(_projectTag)
            .Produces<ProjectSummaryResponse>(
                StatusCodes.Status201Created)
            .Produces(StatusCodes.Status400BadRequest);

        app.MapGet("/api/projects/available", (ProjectWorkspaceStore store, ProjectLocationSettings settings) =>
            WithProjectStorageErrors(() => Results.Ok(store.GetAvailableProjects(settings.Get().Folder)), app.Logger,
                "Unable to list projects. Check the projects folder, its permissions, and project files."))
            .WithName("GetAvailableProjects")
            .WithTags(_projectTag)
            .Produces<IReadOnlyList<ProjectSummaryResponse>>();

        app.MapPost(
            "/api/projects/open",
            (
                OpenProjectRequest request,
                ProjectWorkspaceStore projectStore) =>
            {
                if (!projectStore.TryOpenProject(
                        request.RootPath,
                        out var project,
                        out var error)
                    || project is null)
                {
                    return Results.NotFound(ToErrorBody(
                        error ?? new ProjectStoreError(
                            "ProjectOpenFailed",
                            "Project not found.")));
                }

                return Results.Ok(project);
            })
            .WithName("OpenProject")
            .WithTags(_projectTag)
            .Produces<ProjectSummaryResponse>(
                StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);

        app.MapGet(
            "/api/projects/open",
            (ProjectWorkspaceStore projectStore) =>
            {
                return Results.Ok(
                    projectStore.GetOpenProjects());
            })
            .WithName("GetOpenProjects")
            .WithTags(_projectTag)
            .Produces<IReadOnlyList<ProjectSummaryResponse>>(
                StatusCodes.Status200OK);

        app.MapPost("/api/projects/{projectId:guid}/activate",
            (Guid projectId, ProjectWorkspaceStore store) => WithProjectStorageErrors(() =>
                store.TryActivateProject(projectId, out var error)
                    ? Results.NoContent() : Results.NotFound(ToErrorBody(error!)),
                app.Logger, "Unable to activate project."))
            .WithName("ActivateProject").WithTags(_projectTag);

        app.MapPost(
            "/api/projects/{projectId:guid}/close",
            (
                Guid projectId,
                ProjectWorkspaceStore projectStore) =>
            {
                if (!projectStore.TryCloseProject(
                        projectId,
                        out var error))
                {
                    return Results.NotFound(ToErrorBody(
                        error ?? new ProjectStoreError(
                            "ProjectCloseFailed",
                            "Project was not open.")));
                }

                return Results.NoContent();
            })
            .WithName("CloseProject")
            .WithTags(_projectTag)
            .Produces(StatusCodes.Status204NoContent)
            .Produces(StatusCodes.Status404NotFound);

        app.MapPost("/api/projects/{projectId:guid}/delete",
            (Guid projectId, DeleteProjectRequest request, ProjectWorkspaceStore store,
                ProjectLocationSettings settings) =>
            WithProjectStorageErrors(() =>
            {
                if (request.Confirmation != "DELETE")
                    return Results.BadRequest(new { ErrorCode = "ConfirmationRequired", Error = "Type DELETE to confirm permanent project deletion." });

                if (!store.TryDeleteProject(projectId, request.RootPath, settings.Get().Folder, out var result, out var error))
                {
                    var failure = error ?? new ProjectStoreError("ProjectDeleteFailed", "Unable to delete the project.");
                    return failure.Code is "ProjectNotOpen" or "ProjectNotFound"
                        ? Results.NotFound(ToErrorBody(failure))
                        : Results.Conflict(ToErrorBody(failure));
                }

                return Results.Ok(result);
            }, app.Logger, "Unable to delete the project safely. Check its files and permissions before retrying."))
            .WithName("DeleteProject")
            .WithTags(_projectTag)
            .Produces<ProjectDeletionResult>()
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);

        app.MapGet(
            "/api/projects/{projectId:guid}/investigations",
            (
                Guid projectId,
                ProjectWorkspaceStore projectStore) =>
            {
                if (!projectStore.TryListInvestigations(
                        projectId,
                        out var investigations,
                        out var error)
                    || investigations is null)
                {
                    return Results.NotFound(ToErrorBody(
                        error ?? new ProjectStoreError(
                            "ProjectNotFound",
                            "Project not found.")));
                }

                return Results.Ok(
                    new ProjectInvestigationsResponse(
                        investigations));
            })
            .WithName("ListProjectInvestigations")
            .WithTags(_projectTag)
            .Produces<ProjectInvestigationsResponse>(
                StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);

        return app;
    }

    private static IResult WithProjectStorageErrors(Func<IResult> action, ILogger logger, string message)
    {
        try
        {
            return action();
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or System.Text.Json.JsonException)
        {
            logger.LogError(exception, "{Message}", message);
            return Results.Json(new { ErrorCode = "ProjectStorageError", Error = message }, statusCode: StatusCodes.Status500InternalServerError);
        }
    }

    private static object ToErrorBody(ProjectStoreError error)
    {
        return new
        {
            ErrorCode = error.Code,
            Error = error.Message
        };
    }
}

