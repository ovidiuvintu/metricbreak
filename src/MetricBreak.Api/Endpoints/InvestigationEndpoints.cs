
using Microsoft.AspNetCore.Mvc;
using System.Text.Json;
using MetricBreak.Api.Investigations;
using MetricBreak.Api.Recordings;
using MetricBreak.Api.Sessions;
using MetricBreak.Api.Workspaces;

namespace MetricBreak.Api.Endpoints;

internal static class InvestigationEndpoints
{
    private const string _investigationTag = "Investigations";

    public static IEndpointRouteBuilder MapInvestigationEndpoints(
        this IEndpointRouteBuilder app)
    {
        app.MapInvestigationZipEndpoints();

        app.MapGet("/api/investigations", (
            [FromQuery] string? recordingName,
            WorkspaceInvestigationStore workspaceStore) =>
            Results.Ok(new ProjectInvestigationsResponse(workspaceStore.List(recordingName))))
            .WithName("ListWorkspaceInvestigations")
            .WithTags(_investigationTag)
            .Produces<ProjectInvestigationsResponse>(StatusCodes.Status200OK);

        app.MapGet(
            "/api/investigations/{investigationId:guid}",
            (
                Guid investigationId,
                [FromQuery] Guid? projectId,
                ProjectWorkspaceStore projectStore,
                WorkspaceInvestigationStore workspaceStore) =>
            {
                if (!TryLoadStoredInvestigation(
                        projectId,
                        investigationId,
                        projectStore,
                        workspaceStore,
                        out var investigation,
                        out var error)
                    || investigation is null)
                {
                    return error?.Code == "InvestigationNotFound"
                        ? Results.NotFound(ToErrorBody(error!))
                        : Results.BadRequest(ToErrorBody(
                            error ?? new ProjectStoreError(
                                "InvestigationLoadFailed",
                                "Unable to load investigation.")));
                }

                return Results.Ok(InvestigationDocumentNormalizer.Normalize(investigation));
            })
            .WithName("GetInvestigation")
            .WithTags(_investigationTag)
            .Produces<ExportedInvestigation>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);

        app.MapGet("/api/investigations/{investigationId:guid}/channel-overview", (
            Guid investigationId, [FromQuery] Guid? projectId, [FromQuery] bool? includeSamples,
            ProjectWorkspaceStore projectStore,
            WorkspaceInvestigationStore workspaceStore,
            InvestigationOpenService investigationOpen, ReplaySessionManager sessions) =>
        {
            if (!TryLoadStoredInvestigation(projectId, investigationId, projectStore, workspaceStore,
                    out var investigation, out var error) || investigation is null)
                return error?.Code == "InvestigationNotFound"
                    ? Results.NotFound(ToErrorBody(error!))
                    : Results.BadRequest(ToErrorBody(error ?? new ProjectStoreError(
                        "InvestigationLoadFailed", "Unable to load investigation.")));

            if (!investigationOpen.TryOpen(investigation!, projectId, out var opened, out var openError)
                || opened is null)
                return Results.BadRequest(new { Error = openError });

            try
            {
                if (!sessions.TryGetChannels(opened.SessionId, out var channels) || channels is null)
                    return Results.BadRequest(new { Error = "Unable to read investigation channels." });

                var uiState = investigation!.UiState;
                var names = uiState?.SelectedChannelNames ?? Array.Empty<string>();
                var ids = uiState?.SelectedChannelIds ?? Array.Empty<string>();
                var selected = uiState is null
                    ? channels.Take(3).ToArray()
                    : names.Select(name => channels.LastOrDefault(channel => channel.Name == name))
                        .Where(channel => channel is not null).Select(channel => channel!).ToArray();
                if (uiState is not null && selected.Length == 0)
                    selected = ids.Select(id => channels.FirstOrDefault(channel =>
                            string.Equals(channel.ChannelId.ToString(), id, StringComparison.OrdinalIgnoreCase)))
                        .Where(channel => channel is not null).Select(channel => channel!).ToArray();
                if (uiState is not null && selected.Length == 0 && (names.Count > 0 || ids.Count > 0))
                    return Results.BadRequest(new { Error = "The saved selected channels are not available in this recording." });
                var overview = ChannelOverview.Build(sessions, opened.SessionId, selected, includeSamples == true);
                return overview is null
                    ? Results.BadRequest(new { Error = "Unable to read investigation samples." })
                    : Results.Ok(overview);
            }
            finally
            {
                sessions.Remove(opened.SessionId);
            }
        });

        app.MapGet("/api/investigations/{investigationId:guid}/samples", (
            Guid investigationId, [FromQuery] Guid? projectId,
            [FromQuery] long start, [FromQuery] int count,
            ProjectWorkspaceStore projectStore,
            WorkspaceInvestigationStore workspaceStore,
            InvestigationOpenService investigationOpen, ReplaySessionManager sessions) =>
        {
            if (start < 0 || count < 1 || count > 5000)
                return Results.BadRequest(new { Error = "Start must be non-negative and count must be between 1 and 5000." });
            if (!TryLoadStoredInvestigation(projectId, investigationId, projectStore, workspaceStore,
                    out var investigation, out var error) || investigation is null)
                return error?.Code == "InvestigationNotFound"
                    ? Results.NotFound(ToErrorBody(error!))
                    : Results.BadRequest(ToErrorBody(error ?? new ProjectStoreError(
                        "InvestigationLoadFailed", "Unable to load investigation.")));
            if (!investigationOpen.TryOpen(investigation!, projectId, out var opened, out var openError) || opened is null)
                return Results.BadRequest(new { Error = openError });
            try
            {
                if (!sessions.TryGetChannels(opened.SessionId, out var channels) || channels is null ||
                    !sessions.TryGetSampleRange(opened.SessionId, start, count, out var samples) || samples is null)
                    return Results.BadRequest(new { Error = "Unable to read investigation samples." });
                return Results.Ok(new RecordingSampleWindowResponse(
                    opened.RecordingId, samples.Start, samples.Count, samples.TotalSamples,
                    channels.Select(channel => new RecordingSampleChannelResponse(channel.ChannelId, channel.Name, channel.Unit, channel.Calculation)).ToArray(),
                    samples.Samples));
            }
            finally
            {
                sessions.Remove(opened.SessionId);
            }
        })
            .WithName("GetInvestigationSamples")
            .WithTags(_investigationTag)
            .Produces<RecordingSampleWindowResponse>()
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        app.MapPost(
            "/api/investigations/{investigationId:guid}/open",
            (
                Guid investigationId,
                [FromQuery] Guid? projectId,
                [FromQuery] Guid? closeSessionId,
                ProjectWorkspaceStore projectStore,
                WorkspaceInvestigationStore workspaceStore,
                InvestigationOpenService investigationOpen,
                ReplaySessionManager sessionManager) =>
            {
                if (!TryLoadStoredInvestigation(
                        projectId,
                        investigationId,
                        projectStore,
                        workspaceStore,
                        out var investigation,
                        out var error)
                    || investigation is null)
                {
                    return error?.Code == "InvestigationNotFound"
                        ? Results.NotFound(ToErrorBody(error!))
                        : Results.BadRequest(ToErrorBody(
                            error ?? new ProjectStoreError(
                                "InvestigationLoadFailed",
                                "Unable to load investigation.")));
                }

                if (!investigationOpen.TryOpen(
                        investigation!,
                        projectId,
                        out var response,
                        out var openError)
                    || response is null)
                {
                    return Results.BadRequest(new { Error = openError });
                }

                var touched = InvestigationPersistence.WithLastOpenedUtc(
                    investigation!,
                    DateTimeOffset.UtcNow);
                if (!InvestigationPersistence.TrySave(
                        touched,
                        projectId,
                        projectStore,
                        workspaceStore,
                        out var persistError))
                {
                    sessionManager.Remove(response.SessionId);
                    return Results.BadRequest(ToErrorBody(
                        persistError ?? new ProjectStoreError(
                            "InvestigationSaveFailed",
                            "Unable to update investigation metadata.")));
                }

                // Preserve the legacy explicit replacement parameter, but
                // only after all backend initialization/persistence succeeded.
                if (closeSessionId is Guid previousSessionId)
                    sessionManager.Remove(previousSessionId);

                return Results.Created(
                    $"/api/sessions/{response.SessionId}",
                    response);
            })
            .TrackBrowserSessionCreation()
            .WithName("OpenInvestigation")
            .WithTags(_investigationTag)
            .Produces<OpenInvestigationResponse>(StatusCodes.Status201Created)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status400BadRequest);

        // EXPORT INVESTIGATION
        app.MapPost(
            "/api/sessions/{sessionId:guid}/export",
            (
                Guid sessionId,
                [FromQuery] Guid? projectId,
                [FromBody] ExportInvestigationRequest? request,
                ReplaySessionManager manager,
                ProjectWorkspaceStore projectStore,
                WorkspaceInvestigationStore workspaceStore,
                RecordingCatalogStore catalog) =>
            {
                var exportRequest = request ?? new ExportInvestigationRequest();
                if (projectId is Guid queryProjectId && queryProjectId != Guid.Empty)
                {
                    exportRequest = exportRequest with { ProjectId = queryProjectId };
                }

                if (!manager.TryExportInvestigation(
                        sessionId,
                        exportRequest,
                        out var investigation)
                    || investigation is null)
                {
                    return Results.NotFound();
                }

                var prior = LoadPriorInvestigation(
                    investigation.InvestigationId,
                    exportRequest.ProjectId ?? projectId,
                    projectStore,
                    workspaceStore);

                investigation = MergeExistingBookmarks(investigation, prior);
                investigation = MergeExistingTimeline(investigation, prior);
                investigation = InvestigationPersistence.MergePriorMetadata(
                    investigation,
                    prior);

                if (exportRequest.Bookmarks is not null ||
                    exportRequest.DeletedBookmarkIds is not null)
                {
                    var bookmarks = new List<ExportBookmarkSnapshot>();
                    foreach (var bookmark in exportRequest.Bookmarks ?? [])
                    {
                        if (!InvestigationBookmarkMutations.TryValidateSequence(investigation, bookmark.SampleSequence, out var sequenceError))
                            return Results.BadRequest(new { Error = sequenceError });

                        if (!manager.TryGetSampleTimestamp(sessionId, bookmark.SampleSequence, out var timestamp))
                            return Results.BadRequest(new { Error = "The bookmarked sample is unavailable in this recording." });

                        bookmarks.Add(bookmark with { TimestampNanoseconds = timestamp });
                    }

                    if (!InvestigationBookmarkMutations.TryApplyTransaction(
                            investigation,
                            exportRequest.Bookmarks is null ? null : bookmarks,
                            exportRequest.DeletedBookmarkIds,
                            out var withBookmarks,
                            out var bookmarkError)
                        || withBookmarks is null)
                    {
                        return Results.BadRequest(new
                        {
                            Error = bookmarkError ?? "Unable to save bookmarks.",
                        });
                    }

                    investigation = withBookmarks;
                }

                investigation = InvestigationDocumentNormalizer.Normalize(investigation);

                string filePath;

                var selectedProjectId = exportRequest.ProjectId ?? projectId;
                if (InvestigationPersistence.HasProject(selectedProjectId))
                {
                    var resolvedProjectId = selectedProjectId!.Value;
                    if (!projectStore.TryGetRecordingArchivePath(
                            resolvedProjectId,
                            investigation,
                            out _,
                            out _))
                    {
                        if (!TryResolveCatalogArchivePath(
                                catalog,
                                investigation,
                                out var workspaceArchivePath)
                            || workspaceArchivePath is null)
                        {
                            return Results.BadRequest(ToErrorBody(
                                new ProjectStoreError(
                                    "RecordingArchiveMissing",
                                    "Recording must be available in the project or workspace catalog before saving.")));
                        }

                        if (!projectStore.TryEnsureRecordingArchive(
                                resolvedProjectId,
                                investigation.Recording.RecordingId,
                                investigation.Recording.SourceContentHash,
                                investigation.Recording.SourceSizeInBytes,
                                investigation.Recording.SourceName,
                                workspaceArchivePath,
                                out var archiveError, investigation.Recording))
                        {
                            return Results.BadRequest(ToErrorBody(
                                archiveError ?? new ProjectStoreError(
                                    "RecordingArchiveFailed",
                                    "Unable to archive recording in the project.")));
                        }
                    }

                    if (!projectStore.TrySaveInvestigation(
                            resolvedProjectId,
                            investigation,
                            out var projectPath,
                            out var error)
                        || projectPath is null)
                    {
                        return Results.BadRequest(ToErrorBody(
                            error ?? new ProjectStoreError(
                                "InvestigationSaveFailed",
                                "Unable to save investigation to project.")));
                    }

                    filePath = projectPath;
                    RemoveInvestigationFromOtherStores(
                        investigation.InvestigationId,
                        resolvedProjectId,
                        projectStore,
                        workspaceStore);
                }
                else if (!TryResolveCatalogArchivePath(catalog, investigation, out _))
                {
                    return Results.BadRequest(ToErrorBody(new ProjectStoreError(
                        "RecordingArchiveMissing",
                        "Recording must be available in the workspace catalog before saving.")));
                }
                else if (!workspaceStore.TrySave(investigation, out var workspacePath, out var workspaceError)
                    || workspacePath is null)
                {
                    return Results.BadRequest(ToErrorBody(
                        workspaceError ?? new ProjectStoreError(
                            "InvestigationSaveFailed",
                            "Unable to save investigation.")));
                }
                else
                {
                    filePath = workspacePath;
                    RemoveInvestigationFromOtherStores(
                        investigation.InvestigationId,
                        null,
                        projectStore,
                        workspaceStore);
                }

                return Results.Created(
                    $"/api/investigations/{investigation.InvestigationId}",
                    new ExportSessionResponse(
                        investigation.InvestigationId,
                        filePath));
            })
            .WithName("ExportReplaySession")
            .WithTags(_investigationTag)
            .Produces<ExportSessionResponse>(
                StatusCodes.Status201Created)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        // IMPORT INVESTIGATION
        app.MapPost(
            "/api/sessions/import",
            async (
                [FromForm] Guid? projectId,
                [FromForm] Guid investigationId,
                IFormFile file,
                ReplaySessionManager manager,
                ProjectWorkspaceStore projectStore,
                WorkspaceInvestigationStore workspaceStore,
                CsvSessionImportService importService,
                CancellationToken cancellationToken) =>
            {
                if (!TryLoadStoredInvestigation(
                        projectId,
                        investigationId,
                        projectStore,
                        workspaceStore,
                        out var investigation,
                        out var error)
                    || investigation is null)
                {
                    return Results.NotFound(ToErrorBody(
                        error ?? new ProjectStoreError(
                            "InvestigationNotFound",
                            "Investigation was not found.")));
                }

                try
                {
                    var imported =
                        await importService.ImportRecordingAsync(
                            file,
                            TimestampMappingSnapshots.ToMapping(investigation.Recording.TimestampMapping),
                            cancellationToken,
                            investigation.Recording.RecordingId,
                            investigation.Recording.ChannelMappings);

                    if (!manager.TryImportInvestigation(
                            imported,
                            investigation,
                            out var sessionId,
                            out var importError))
                    {
                        return Results.BadRequest(new
                        {
                            Error = importError ??
                                "Unable to import investigation."
                        });
                    }

                    if (!manager.TryGetSnapshot(
                            sessionId,
                            out var snapshot)
                        || snapshot is null)
                    {
                        manager.Remove(sessionId);
                        return Results.Problem(
                            "Imported session was created but could not be read.");
                    }

                    return Results.Created(
                        $"/api/sessions/{sessionId}",
                        new CreateSessionResponse(
                            SessionId: sessionId,
                            RecordingId: snapshot.RecordingId,
                            RecordingName: snapshot.RecordingName,
                            SampleCount: snapshot.SampleCount,
                            Status: "Imported",
                            Metadata: imported.Metadata));
                }
                catch (ArgumentException exception)
                {
                    return Results.BadRequest(new
                    {
                        Error = exception.Message
                    });
                }
                catch (FormatException exception)
                {
                    return Results.BadRequest(new
                    {
                        Error = exception.Message
                    });
                }
                catch (InvalidDataException exception)
                {
                    return Results.BadRequest(new
                    {
                        Error = exception.Message
                    });
                }
            })
            .DisableAntiforgery()
            .TrackBrowserSessionCreation()
            .WithName("ImportReplaySession")
            .WithTags(_investigationTag)
            .Accepts<IFormFile>("multipart/form-data")
            .Produces<CreateSessionResponse>(
                StatusCodes.Status201Created)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        app.MapGet(
            "/api/investigations/{investigationId:guid}/bookmarks",
            (
                Guid investigationId,
                [FromQuery] Guid? projectId,
                InvestigationBookmarkService bookmarks) =>
            {
                if (!bookmarks.TryList(
                        projectId,
                        investigationId,
                        out var response,
                        out var error)
                    || response is null)
                {
                    return ToBookmarkErrorResult(error);
                }

                return Results.Ok(response);
            })
            .WithName("ListInvestigationBookmarks")
            .WithTags(_investigationTag)
            .Produces<InvestigationBookmarksResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status400BadRequest);

        app.MapGet(
            "/api/investigations/{investigationId:guid}/investigation.json",
            (
                Guid investigationId,
                [FromQuery] Guid? projectId,
                ProjectWorkspaceStore projectStore,
                WorkspaceInvestigationStore workspaceStore) =>
            {
                if (!TryLoadStoredInvestigation(
                        projectId,
                        investigationId,
                        projectStore,
                        workspaceStore,
                        out var investigation,
                        out var error)
                    || investigation is null)
                {
                    return ToBookmarkErrorResult(error);
                }

                var json = JsonSerializer.SerializeToUtf8Bytes(
                    investigation,
                    new JsonSerializerOptions
                    {
                        WriteIndented = true,
                        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
                    });

                return Results.File(
                    json,
                    "application/json; charset=utf-8",
                    $"investigation-{investigationId:N}.json");
            })
            .WithName("ExportInvestigationJson")
            .WithTags(_investigationTag)
            .Produces(StatusCodes.Status200OK, contentType: "application/json")
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status400BadRequest);

        app.MapGet(
            "/api/investigations/{investigationId:guid}/report.html",
            (
                Guid investigationId,
                [FromQuery] Guid? projectId,
                InvestigationHtmlReportService reports) =>
            {
                if (!reports.TryBuild(projectId, investigationId, out var file, out var error) || file is null)
                    return ToBookmarkErrorResult(error);

                return Results.File(file.Content, "text/html; charset=utf-8", file.FileName);
            })
            .WithName("ExportInvestigationHtmlReport")
            .WithTags(_investigationTag)
            .Produces(StatusCodes.Status200OK, contentType: "text/html")
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status400BadRequest);

        app.MapGet(
            "/api/investigations/{investigationId:guid}/bookmarks.xlsx",
            (
                Guid investigationId,
                [FromQuery] Guid? projectId,
                InvestigationBookmarkWorkbookService workbooks) =>
            {
                if (!workbooks.TryBuild(
                        projectId,
                        investigationId,
                        out var file,
                        out var error)
                    || file is null)
                {
                    return ToBookmarkErrorResult(error);
                }

                return Results.File(
                    file.Content,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    file.FileName);
            })
            .WithName("ExportInvestigationBookmarkWorkbook")
            .WithTags(_investigationTag)
            .Produces(StatusCodes.Status200OK, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status400BadRequest);

        app.MapPost(
            "/api/investigations/{investigationId:guid}/bookmarks",
            (
                Guid investigationId,
                [FromQuery] Guid? projectId,
                CreateInvestigationBookmarkRequest request,
                InvestigationBookmarkService bookmarks) =>
            {
                if (!bookmarks.TryCreate(
                        projectId,
                        investigationId,
                        request,
                        out var bookmark,
                        out var error)
                    || bookmark is null)
                {
                    return ToBookmarkErrorResult(error);
                }

                return Results.Created(
                    $"/api/investigations/{investigationId}/bookmarks/{bookmark.BookmarkId}",
                    bookmark);
            })
            .WithName("CreateInvestigationBookmark")
            .WithTags(_investigationTag)
            .Produces<InvestigationBookmarkItemResponse>(StatusCodes.Status201Created)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status400BadRequest);

        app.MapPut(
            "/api/investigations/{investigationId:guid}/bookmarks/{bookmarkId:guid}",
            (
                Guid investigationId,
                Guid bookmarkId,
                [FromQuery] Guid? projectId,
                UpdateInvestigationBookmarkRequest request,
                InvestigationBookmarkService bookmarks) =>
            {
                if (!bookmarks.TryUpdate(
                        projectId,
                        investigationId,
                        bookmarkId,
                        request,
                        out var bookmark,
                        out var error)
                    || bookmark is null)
                {
                    return ToBookmarkErrorResult(error);
                }

                return Results.Ok(bookmark);
            })
            .WithName("UpdateInvestigationBookmark")
            .WithTags(_investigationTag)
            .Produces<InvestigationBookmarkItemResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status400BadRequest);

        app.MapDelete(
            "/api/investigations/{investigationId:guid}/bookmarks/{bookmarkId:guid}",
            (
                Guid investigationId,
                Guid bookmarkId,
                [FromQuery] Guid? projectId,
                InvestigationBookmarkService bookmarks) =>
            {
                if (!bookmarks.TryDelete(
                        projectId,
                        investigationId,
                        bookmarkId,
                        out var error))
                {
                    return ToBookmarkErrorResult(error);
                }

                return Results.NoContent();
            })
            .WithName("DeleteInvestigationBookmark")
            .WithTags(_investigationTag)
            .Produces(StatusCodes.Status204NoContent)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status400BadRequest);

        app.MapDelete(
            "/api/investigations/{investigationId:guid}",
            (
                Guid investigationId,
                [FromQuery] Guid? projectId,
                ProjectWorkspaceStore projectStore,
                WorkspaceInvestigationStore workspaceStore) =>
            {
                var deleted = InvestigationPersistence.HasProject(projectId)
                    ? projectStore.TryDeleteInvestigation(projectId!.Value, investigationId, out var deleteError)
                    : workspaceStore.TryDelete(investigationId, out deleteError);
                if (!deleted)
                {
                    return deleteError?.Code == "InvestigationNotFound"
                        ? Results.NotFound(ToErrorBody(deleteError!))
                        : Results.BadRequest(ToErrorBody(
                            deleteError ?? new ProjectStoreError(
                                "InvestigationDeleteFailed",
                                "Unable to delete investigation.")));
                }

                return Results.NoContent();
            })
            .WithName("DeleteInvestigation")
            .WithTags(_investigationTag)
            .Produces(StatusCodes.Status204NoContent)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status400BadRequest);

        return app;
    }

    private static bool TryLoadStoredInvestigation(
        Guid? projectId,
        Guid investigationId,
        ProjectWorkspaceStore projectStore,
        WorkspaceInvestigationStore workspaceStore,
        out ExportedInvestigation? investigation,
        out ProjectStoreError? error)
    {
        return InvestigationPersistence.HasProject(projectId)
            ? projectStore.TryLoadInvestigation(projectId!.Value, investigationId, out investigation, out error)
            : workspaceStore.TryLoad(investigationId, out investigation, out error);
    }

    private static IResult ToBookmarkErrorResult(ProjectStoreError? error)
    {
        if (error is null)
            return Results.BadRequest(new { Error = "Request failed." });

        if (error.Code is "InvestigationNotFound" or "BookmarkNotFound" or "RecordingNotFound")
        {
            return Results.NotFound(ToErrorBody(error));
        }

        return Results.BadRequest(ToErrorBody(error));
    }

    private static object ToErrorBody(ProjectStoreError error)
    {
        return new
        {
            ErrorCode = error.Code,
            Error = error.Message
        };
    }

    private static bool TryResolveCatalogArchivePath(
        RecordingCatalogStore catalog,
        ExportedInvestigation investigation,
        out string? archivePath)
    {
        archivePath = null;
        var recording = investigation.Recording;

        if (recording.RecordingId != Guid.Empty
            && catalog.TryGet(recording.RecordingId, out var byId)
            && byId is not null)
        {
            archivePath = catalog.GetArchiveFilePath(byId);
            return true;
        }

        if (catalog.TryFindBySource(
                recording.SourceContentHash,
                recording.SourceSizeInBytes,
                out var bySource)
            && bySource is not null)
        {
            archivePath = catalog.GetArchiveFilePath(bySource);
            return true;
        }

        return false;
    }

    private static ExportedInvestigation? LoadPriorInvestigation(
        Guid investigationId,
        Guid? projectId,
        ProjectWorkspaceStore projectStore,
        WorkspaceInvestigationStore workspaceStore)
    {
        if (TryLoadStoredInvestigation(
                projectId,
                investigationId,
                projectStore,
                workspaceStore,
                out var previous,
                out _)
            && previous is not null)
        {
            return previous;
        }

        if (InvestigationPersistence.HasProject(projectId)
            && workspaceStore.TryLoad(investigationId, out previous, out _)
            && previous is not null)
        {
            return previous;
        }

        foreach (var project in projectStore.GetOpenProjects())
        {
            if (InvestigationPersistence.HasProject(projectId) && project.ProjectId == projectId)
                continue;

            if (projectStore.TryLoadInvestigation(
                    project.ProjectId,
                    investigationId,
                    out previous,
                    out _)
                && previous is not null)
            {
                return previous;
            }
        }

        return null;
    }

    private static void RemoveInvestigationFromOtherStores(
        Guid investigationId,
        Guid? destinationProjectId,
        ProjectWorkspaceStore projectStore,
        WorkspaceInvestigationStore workspaceStore)
    {
        if (InvestigationPersistence.HasProject(destinationProjectId))
            workspaceStore.TryDelete(investigationId, out _);

        foreach (var project in projectStore.GetOpenProjects())
        {
            if (InvestigationPersistence.HasProject(destinationProjectId)
                && project.ProjectId == destinationProjectId)
            {
                continue;
            }

            projectStore.TryDeleteInvestigation(project.ProjectId, investigationId, out _);
        }
    }

    private static ExportedInvestigation MergeExistingBookmarks(
        ExportedInvestigation investigation,
        ExportedInvestigation? previous)
    {
        if (previous?.Bookmarks is not { Count: > 0 } bookmarks)
            return investigation;

        return investigation with { Bookmarks = bookmarks };
    }

    private static ExportedInvestigation MergeExistingTimeline(
        ExportedInvestigation investigation,
        ExportedInvestigation? previous)
    {
        if (investigation.Timeline is not null && !investigation.Timeline.IsEmpty)
            return investigation;

        if (previous?.Timeline is not { IsEmpty: false } priorTimeline)
            return investigation;

        return investigation with { Timeline = priorTimeline };
    }
}
