using MetricBreak.Api.Recordings;
using MetricBreak.Api.Workspaces;
using MetricBreak.Api.Triage;
using MetricBreak.Api.Investigations;
using MetricBreak.Domain.Recordings;
using MetricBreak.Api.Sessions;
using MetricBreak.Ingestion.Csv;
using Microsoft.AspNetCore.Mvc;

namespace MetricBreak.Api.Endpoints;

internal static class RecordingEndpoints
{
    private const string _recordingTag = "Recordings";

    public static IEndpointRouteBuilder MapRecordingEndpoints(
        this IEndpointRouteBuilder app)
    {
        app.MapGet(
            "/api/recordings",
            (RecordingCatalogStore catalog) =>
                Results.Ok(new RecordingListResponse(catalog.List())))
            .WithName("ListRecordings")
            .WithTags(_recordingTag)
            .Produces<RecordingListResponse>(StatusCodes.Status200OK);

        app.MapGet("/api/recordings/unassigned",
            (RecordingCatalogStore catalog, ProjectWorkspaceStore projects, ProjectLocationSettings settings,
                CancellationToken cancellationToken) =>
            {
                try
                {
                    var assigned = projects.GetAssignedRecordingIds(settings.Get().Folder, cancellationToken);
                    return Results.Ok(new RecordingListResponse(catalog.ListVerified()
                        .Where(item => !assigned.Contains(item.RecordingId)).ToArray()));
                }
                catch (Exception exception) when (IsCatalogReadError(exception))
                {
                    return Results.Conflict(new { Error = "Unable to verify well membership. The unassigned list could not be loaded." });
                }
            }).WithName("ListUnassignedRecordings").WithTags(_recordingTag)
              .Produces<RecordingListResponse>(StatusCodes.Status200OK)
              .Produces(StatusCodes.Status409Conflict);

        app.MapGet("/api/recordings/well-destinations",
            (ProjectWorkspaceStore projects, ProjectLocationSettings settings, CancellationToken cancellationToken) =>
            {
                try
                {
                    return Results.Ok(projects.GetWellIdentityCandidates(settings.Get().Folder, cancellationToken)
                        .Select(well => new WellAssignmentDestination(well.ProjectId, well.WellName, well.ApiUwi, well.RootPath))
                        .OrderBy(well => well.WellName, StringComparer.OrdinalIgnoreCase)
                        .ThenBy(well => well.RootPath, StringComparer.Ordinal).ToArray());
                }
                catch (Exception exception) when (IsCatalogReadError(exception))
                {
                    return Results.Conflict(new { Error = "Unable to read the local well catalog." });
                }
            }).WithName("ListWellAssignmentDestinations").WithTags(_recordingTag)
              .Produces<WellAssignmentDestination[]>(StatusCodes.Status200OK)
              .Produces(StatusCodes.Status409Conflict);

        app.MapPost("/api/recordings/{recordingId:guid}/create-well",
            (Guid recordingId, CreateWellFromRecordingRequest request, RecordingCatalogStore catalog,
                ProjectWorkspaceStore projects, ProjectLocationSettings settings) =>
            {
                if (!request.Confirmed)
                    return Results.BadRequest(new { Error = "Confirm the detected identity before creating a well." });
                try
                {
                    if (!catalog.TryGetVerified(recordingId, out var entry) || entry is null)
                        return Results.NotFound(new { Error = "Recording is not in the local catalog." });
                    if (!projects.TryCreateWellFromRecording(settings.Get().Folder, Snapshot(entry),
                            catalog.GetArchiveFilePath(entry), request.WellName, request.ApiUwi, request.Confirmed,
                            out var well, out var error) || well is null)
                        return Results.Conflict(new { Code = error?.Code, Error = error?.Message });
                    return Results.Created($"/api/projects/{well.ProjectId}",
                        new WellAssignmentDestination(well.ProjectId, well.WellName, well.ApiUwi, well.RootPath));
                }
                catch (Exception exception) when (IsCatalogReadError(exception))
                {
                    return Results.Conflict(new { Error = "Unable to safely create the well. Refresh the well review and check project storage." });
                }
            }).WithName("CreateWellFromRecording").WithTags(_recordingTag)
            .Produces<WellAssignmentDestination>(StatusCodes.Status201Created)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);

        app.MapGet("/api/recordings/well-destinations/{projectId:guid}/related",
            (Guid projectId, RecordingCatalogStore catalog, ProjectWorkspaceStore projects,
                ProjectLocationSettings settings, CancellationToken cancellationToken) =>
            {
                try
                {
                    return projects.TryGetRelatedUnassignedRecordings(settings.Get().Folder, projectId,
                        catalog.ListVerified(), cancellationToken, out var related, out var error)
                        ? Results.Ok(new RecordingListResponse(related))
                        : Results.Conflict(new { Code = error?.Code, Error = error?.Message });
                }
                catch (Exception exception) when (IsCatalogReadError(exception))
                {
                    return Results.Conflict(new { Error = "Unable to verify related recordings. Review local well storage." });
                }
            }).WithName("ListRelatedUnassignedRecordings").WithTags(_recordingTag)
            .Produces<RecordingListResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status409Conflict);

        app.MapPost("/api/recordings/{recordingId:guid}/assign/{projectId:guid}",
            (Guid recordingId, Guid projectId, RecordingCatalogStore catalog,
                ProjectWorkspaceStore projects, ProjectLocationSettings settings, [FromBody] AssignRecordingRequest? request) =>
            {
                if (request is not null && string.IsNullOrWhiteSpace(request.TreatmentName))
                    return Results.BadRequest(new { Error = "Treatment name is required when providing treatment labels." });
                if (!catalog.TryGet(recordingId, out var entry) || entry is null)
                    return Results.NotFound(new { Error = "Recording is not in the local catalog." });
                try
                {
                    return projects.TryAssignUnassignedRecording(settings.Get().Folder, projectId, Snapshot(entry),
                        catalog.GetArchiveFilePath(entry), out var error, request?.TreatmentName, request?.StageNumber,
                        request?.ExpectedWellName, request?.ExpectedApiUwi)
                        ? Results.NoContent()
                        : Results.Conflict(new { Code = error?.Code, Error = error?.Message });
                }
                catch (Exception exception) when (IsCatalogReadError(exception))
                {
                    return Results.Conflict(new { Error = "Unable to verify well membership or archive the recording safely." });
                }
            }).WithName("AssignUnassignedRecording").WithTags(_recordingTag)
              .Produces(StatusCodes.Status204NoContent)
              .Produces(StatusCodes.Status400BadRequest)
              .Produces(StatusCodes.Status404NotFound)
              .Produces(StatusCodes.Status409Conflict);

        app.MapGet("/api/recordings/{recordingId:guid}/well-match",
            (Guid recordingId, RecordingCatalogStore catalog, ProjectWorkspaceStore projects,
                ProjectLocationSettings settings, CancellationToken cancellationToken) =>
            {
                if (!catalog.TryGet(recordingId, out var entry) || entry is null)
                    return Results.NotFound();
                return Results.Ok(WellIdentityMatcher.Match(entry.Metadata,
                    () => projects.GetWellIdentityCandidates(settings.Get().Folder, cancellationToken)));
            }).WithName("MatchRecordingWell").WithTags(_recordingTag)
            .Produces<WellMatchResult>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);

        app.MapGet("/api/projects/{projectId:guid}/recordings",
            (Guid projectId, ProjectWorkspaceStore projects, RecordingCatalogStore catalog) =>
            {
                if (!projects.TryListRecordings(projectId, out var items, out var error))
                    return Results.NotFound(new { Error = error?.Message });
                var recordings = items.Select(item =>
                {
                    var snapshot = ResolveProjectSnapshot(projectId, item, projects, catalog);
                    return new RecordingCatalogItemResponse(item.RecordingId,
                        snapshot?.RecordingName ?? Path.GetFileNameWithoutExtension(item.SourceName),
                        item.SourceName, item.SourceContentHash, item.SourceSizeInBytes,
                        snapshot?.SampleCount ?? 0, item.ArchivedAtUtc, item.TreatmentMetadata, snapshot?.Metadata);
                }).ToArray();
                return Results.Ok(new RecordingListResponse(recordings));
            }).WithName("ListProjectRecordings").WithTags(_recordingTag);

        // Register a successfully imported recording independently of any investigation.
        app.MapPost("/api/projects/{projectId:guid}/recordings/{recordingId:guid}",
            (Guid projectId, Guid recordingId, ProjectWorkspaceStore projects, RecordingCatalogStore catalog) =>
            {
                if (projects.TryResolveRecording(projectId, recordingId, out _, out _, out _))
                    return Results.NoContent();
                if (!catalog.TryGet(recordingId, out var entry) || entry is null)
                    return Results.NotFound(new { Error = "Recording is not in the local catalog." });
                return projects.TryEnsureRecordingArchive(projectId, recordingId, entry.SourceContentHash,
                    entry.SourceSizeInBytes, entry.SourceName, catalog.GetArchiveFilePath(entry),
                    out var error, Snapshot(entry))
                    ? Results.NoContent() : Results.BadRequest(new { Error = error?.Message });
            }).WithName("RegisterProjectRecording").WithTags(_recordingTag);

        app.MapPost("/api/projects/{projectId:guid}/recordings/{recordingId:guid}/treatment",
            (Guid projectId, Guid recordingId, RegisterTreatmentRequest request,
                ProjectWorkspaceStore projects, RecordingCatalogStore catalog) =>
            {
                if (string.IsNullOrWhiteSpace(request.TreatmentName))
                    return Results.BadRequest(new { Error = "Treatment name is required." });
                if (!catalog.TryGet(recordingId, out var entry) || entry is null)
                    return Results.NotFound(new { Error = "Recording is not in the local catalog." });
                var metadata = new TreatmentMetadataRecord(request.TreatmentName.Trim(),
                    NormalizeOptional(request.StageNumber), NormalizeOptional(request.WellName),
                    NormalizeOptional(request.ApiUwi), NormalizeOptional(request.DetectionSource) ?? "Manual",
                    request.WellConflictConfirmed, entry.SourceContentHash, entry.SourceSizeInBytes, DateTimeOffset.UtcNow, NormalizeOptional(request.DetectedWellName), NormalizeOptional(request.DetectedApiUwi), NormalizeOptional(request.OverrideReason));
                return projects.TryEnsureRecordingArchive(projectId, recordingId, entry.SourceContentHash,
                    entry.SourceSizeInBytes, entry.SourceName, catalog.GetArchiveFilePath(entry),
                    out var error, Snapshot(entry), metadata)
                    ? Results.NoContent() : Results.BadRequest(new { Error = error?.Message });
            }).WithName("RegisterProjectTreatment").WithTags(_recordingTag);

        app.MapPut("/api/projects/{projectId:guid}/recordings/{recordingId:guid}/metadata",
            (Guid projectId, Guid recordingId, TreatmentMetadataRequest request,
                ProjectWorkspaceStore projects) =>
            {
                var metadata = new TreatmentMetadataRecord(
                    request.TreatmentName.Trim(),
                    NormalizeOptional(request.StageNumber),
                    NormalizeOptional(request.WellName),
                    NormalizeOptional(request.ApiUwi),
                    NormalizeOptional(request.DetectionSource) ?? "Manual",
                    request.WellConflictConfirmed,
                    request.SourceContentHash,
                    request.SourceSizeInBytes,
                    DateTimeOffset.UtcNow, OverrideReason: NormalizeOptional(request.OverrideReason));

                return projects.TryUpdateRecordingMetadata(projectId, recordingId, metadata, out var error)
                    ? Results.NoContent()
                    : Results.BadRequest(new { Error = error?.Message });
            }).WithName("UpdateProjectRecordingMetadata").WithTags(_recordingTag);

        // The well preflight uses the same verified archive and mapping as a scan.
        // Return only the final channel names, units and value types; no replay session,
        // sampling analysis, or QA/QC rule evaluation is performed.
        app.MapGet("/api/projects/{projectId:guid}/recordings/{recordingId:guid}/triage-channels",
            (Guid projectId, Guid recordingId, ProjectWorkspaceStore projects, RecordingCatalogStore catalog,
                CsvRecordingImporter importer, CancellationToken cancellationToken) =>
            {
                if (!projects.TryResolveRecording(projectId, recordingId, out var item, out var path, out var error)
                    || item is null || path is null)
                    return Results.NotFound(new { Error = error?.Message });
                var snapshot = ResolveProjectSnapshot(projectId, item, projects, catalog);
                if (snapshot is null)
                    return Results.Conflict(new { Error = "Recording mapping metadata is unavailable. Reimport the original CSV." });
                try
                {
                    var imported = ImportForTriage(importer, recordingId, item, path, snapshot, cancellationToken);
                    var channels = imported.Channels.Select(channel =>
                        new TriageChannelDescriptor(channel.Name, channel.Unit, channel.ValueType.ToString())).ToArray();
                    if (!projects.TryResolveRecording(projectId, recordingId, out _, out _, out _))
                        return Results.NotFound(new { Error = "Recording project is no longer open." });
                    return Results.Ok(channels);
                }
                catch (RecordingIntegrityException exception)
                {
                    return Results.Conflict(new { Code = "RecordingIntegrityFailure", Error = exception.Message });
                }
                catch (Exception exception) when (exception is ArgumentException or FormatException or InvalidDataException or IOException or UnauthorizedAccessException)
                {
                    return Results.BadRequest(new { Error = exception.Message });
                }
            }).WithName("GetProjectRecordingTriageChannels").WithTags("Triage")
            .Produces<TriageChannelDescriptor[]>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);

        // Scan an archived recording using exactly its saved import configuration,
        // without creating a replay session or accepting a filesystem path from the browser.
        app.MapPost("/api/projects/{projectId:guid}/recordings/{recordingId:guid}/triage",
            (Guid projectId, Guid recordingId, ScanProjectRecordingRequest request,
                ProjectWorkspaceStore projects, RecordingCatalogStore catalog,
                CsvRecordingImporter importer, TriageScanManifestStore manifestStore, CancellationToken cancellationToken) =>
            {
                if (!projects.TryResolveRecording(projectId, recordingId, out var item, out var path, out var error)
                    || item is null || path is null)
                    return Results.NotFound(new { Error = error?.Message });
                var snapshot = ResolveProjectSnapshot(projectId, item, projects, catalog);
                if (snapshot is null)
                    return Results.Conflict(new { Error = "Recording mapping metadata is unavailable. Reimport the original CSV." });
                try
                {
                    var rules = CsvTriageRuleReader.Read(request.Rules);
                    var imported = ImportForTriage(importer, recordingId, item, path, snapshot, cancellationToken);
                    var result = CsvCatalogScanner.DescribeArchived(item.SourceName, imported, rules, cancellationToken);
                    // Do not return a completed scan for a well that was closed while scanning.
                    if (!projects.TryResolveRecording(projectId, recordingId, out _, out _, out _))
                        return Results.NotFound(new { Error = "Recording project is no longer open." });
                    if (request.AuditBatchId is Guid batchId && batchId != Guid.Empty &&
                        projects.TryListRecordings(projectId, out var auditCatalog, out _))
                    {
                        var receipt = new WellAuditReceipt(projectId, recordingId, batchId, item.SourceContentHash, item.SourceSizeInBytes,
                            WellAuditReceipt.Version(auditCatalog));
                        var auditScan = new CsvCatalogScan(null, DateTimeOffset.UtcNow, [result], false, 0);
                        if (manifestStore.TrySave(auditScan, rules, out var info, receipt))
                            result = result with { AuditReceiptId = info.ManifestId };
                    }
                    return Results.Ok(result);
                }
                catch (TriageRuleException exception)
                {
                    return Results.BadRequest(new { Code = "InvalidRules", Error = exception.Message });
                }
                catch (RecordingIntegrityException exception)
                {
                    return Results.Conflict(new { Code = "RecordingIntegrityFailure", Error = exception.Message });
                }
                catch (Exception exception) when (exception is ArgumentException or FormatException or InvalidDataException or IOException or UnauthorizedAccessException)
                {
                    return Results.BadRequest(new { Error = exception.Message });
                }
            }).WithName("ScanProjectRecording").WithTags("Triage")
            .Produces<CsvCatalogFile>(StatusCodes.Status200OK);

        app.MapPost("/api/projects/{projectId:guid}/recordings/{recordingId:guid}/open",
                (Guid projectId, Guid recordingId, ProjectWorkspaceStore projects, RecordingCatalogStore catalog,
                    ReplaySessionManager manager, CsvRecordingImporter importer, CancellationToken cancellationToken) =>
                {
                    if (!projects.TryResolveRecording(projectId, recordingId, out var item, out var path, out var error)
                        || item is null || path is null)
                        return Results.NotFound(new { Error = error?.Message });

                    var contentHash = item.SourceContentHash;

                    if (string.IsNullOrWhiteSpace(contentHash))
                        return Results.Conflict(new
                        {
                            Code = "RecordingIntegrityFailure",
                            Error = "The archived recording does not have a valid content checksum."
                        });

                    var snapshot = ResolveProjectSnapshot(projectId, item, projects, catalog);

                    if (snapshot is null)
                        return Results.Conflict(new
                        {
                            Error = "Recording mapping metadata is unavailable. Reimport the original CSV."
                        });

                    try
                    {
                        TimestampMapping? mapping = null;

                        if (snapshot.TimestampMapping is { } saved)
                        {
                            if (!Enum.TryParse<TimestampFormat>(saved.Format, true, out var format)
                                || !Enum.IsDefined(format))
                                return Results.BadRequest(new
                                {
                                    Error = "Invalid archived timestamp mapping."
                                });

                            mapping = new TimestampMapping(saved.ColumnIndex, format, saved.TimeColumnIndex);
                        }

                        var raw = importer.Import(
                            path,
                            mapping,
                            recordingId: recordingId,
                            cancellationToken: cancellationToken,
                            channelMappings: snapshot.ChannelMappings,
                            expectedContentHash: contentHash,
                            expectedSizeInBytes: item.SourceSizeInBytes);

                        if (!string.Equals(
                                raw.Recording.Source.ContentHash,
                                contentHash,
                                StringComparison.OrdinalIgnoreCase)
                            || raw.Recording.Source.SizeInBytes != item.SourceSizeInBytes)
                            return Results.Conflict(new
                            {
                                Code = "RecordingIntegrityFailure",
                                Error = "Archived recording content does not match project metadata."
                            });

                        var recording = new Recording(
                            recordingId,
                            snapshot.RecordingName,
                            new RecordingSource(
                                item.SourceName,
                                contentHash,
                                item.SourceSizeInBytes),
                            item.ArchivedAtUtc);

                        var imported = new ImportedCsvRecording(
                                recording,
                                raw.Channels,
                                raw.Reader,
                                raw.TimestampOrigin,
                                raw.Timeline,
                                raw.TimestampMapping,
                                raw.ImportIssues,
                                raw.ChannelMappings,
                                raw.Metadata)
                            .WithCalculatedChannels(snapshot.CalculatedChannels);

                        var sessionId = manager.Create(imported);

                        return Results.Created(
                            $"/api/sessions/{sessionId}",
                            new CreateSessionResponse(
                                sessionId,
                                recordingId,
                                recording.Name,
                                imported.Reader.SampleCount,
                                "Ready",
                                CsvImportWarnings.ForResponse(imported.ImportIssues),
                                imported.Metadata));
                    }
                    catch (RecordingIntegrityException exception)
                    {
                        return Results.Conflict(new
                        {
                            Code = "RecordingIntegrityFailure",
                            Error = exception.Message
                        });
                    }
                    catch (Exception exception) when (
                        exception is ArgumentException
                            or FormatException
                            or InvalidDataException
                            or IOException
                            or UnauthorizedAccessException)
                    {
                        return Results.BadRequest(new { Error = exception.Message });
                    }
                })
                .TrackBrowserSessionCreation()
                .WithName("OpenProjectRecording")
                .WithTags(_recordingTag);

        app.MapPost(
            "/api/recordings/{recordingId:guid}/open",
            (
                Guid recordingId,
                RecordingCatalogStore catalog,
                ReplaySessionManager manager,
                CsvRecordingImporter importer, CancellationToken cancellationToken) =>
            {
                if (!catalog.TryGet(recordingId, out var entry) || entry is null)
                    return Results.NotFound();

                var archivePath = catalog.GetArchiveFilePath(entry);
                if (!File.Exists(archivePath))
                {
                    return Results.Problem(
                        "Recording archive file is missing.",
                        statusCode: StatusCodes.Status409Conflict);
                }

                ImportedCsvRecording imported;
                try
                {
                    imported = importer.Import(
                        archivePath,
                        entry.ReadTimestampMapping(),
                        recordingId: entry.RecordingId, cancellationToken: cancellationToken, channelMappings: entry.ChannelMappings,
                        expectedContentHash: entry.SourceContentHash ?? "", expectedSizeInBytes: entry.SourceSizeInBytes).WithCalculatedChannels(entry.CalculatedChannels, cancellationToken);
                }
                catch (RecordingIntegrityException exception)
                {
                    return Results.Conflict(new { Code = "RecordingIntegrityFailure", Error = exception.Message });
                }
                catch (Exception exception) when (
                    exception is ArgumentException or FormatException or InvalidDataException or IOException or UnauthorizedAccessException)
                {
                    return Results.BadRequest(new { Error = exception.Message });
                }

                if (imported.Recording.Source.ContentHash != entry.SourceContentHash)
                {
                    return Results.Conflict(new
                    {
                        Error = "Archived recording content does not match catalog metadata.",
                    });
                }

                var sessionId = manager.Create(imported);

                return Results.Created(
                    $"/api/sessions/{sessionId}",
                    new CreateSessionResponse(
                        sessionId,
                        imported.Recording.Id,
                        imported.Recording.Name,
                        imported.Reader.SampleCount,
                        "Ready",
                        CsvImportWarnings.ForResponse(imported.ImportIssues),
                        imported.Metadata));
            })
            .TrackBrowserSessionCreation()
            .WithName("OpenCatalogRecording")
            .WithTags(_recordingTag)
            .Produces<CreateSessionResponse>(StatusCodes.Status201Created)
            .Produces(StatusCodes.Status404NotFound);

        app.MapGet(
            "/api/recordings/{recordingId:guid}/timeline",
            (Guid recordingId, RecordingSampleWindowService samples) =>
            {
                if (!samples.TryGetTimeline(recordingId, out var timeline, out var error, out var statusCode))
                    return Results.Json(new { Error = error }, statusCode: statusCode);

                return Results.Ok(timeline);
            })
            .WithName("GetCatalogRecordingTimeline")
            .WithTags(_recordingTag)
            .Produces<RecordingTimelineResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);

        app.MapGet(
            "/api/recordings/{recordingId:guid}/samples",
            (
                Guid recordingId,
                [FromQuery(Name = "start")] long start,
                [FromQuery(Name = "count")] int count,
                RecordingSampleWindowService samples) =>
            {
                if (!samples.TryRead(
                        recordingId,
                        start,
                        count,
                        out var response,
                        out var error,
                        out var statusCode))
                {
                    return Results.Json(new { Error = error }, statusCode: statusCode);
                }

                return Results.Ok(response);
            })
            .WithName("GetRecordingSamples")
            .WithTags(_recordingTag)
            .Produces<RecordingSampleWindowResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        return app;
    }

    private static bool IsCatalogReadError(Exception exception) =>
        exception is IOException or UnauthorizedAccessException or InvalidDataException
            or System.Text.Json.JsonException or ArgumentException;

    private static string? NormalizeOptional(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static ImportedCsvRecording ImportForTriage(CsvRecordingImporter importer, Guid recordingId,
        ProjectRecordingIndexItem item, string path, RecordingExportSnapshot snapshot, CancellationToken cancellationToken)
    {
        TimestampMapping? mapping = null;
        if (snapshot.TimestampMapping is { } saved)
        {
            if (!Enum.TryParse<TimestampFormat>(saved.Format, true, out var format) || !Enum.IsDefined(format))
                throw new ArgumentException("Invalid archived timestamp mapping.");
            mapping = new TimestampMapping(saved.ColumnIndex, format, saved.TimeColumnIndex);
        }
        var imported = importer.Import(path, mapping, recordingId: recordingId,
            cancellationToken: cancellationToken, channelMappings: snapshot.ChannelMappings,
            expectedContentHash: item.SourceContentHash ?? "", expectedSizeInBytes: item.SourceSizeInBytes);
        if (!string.Equals(imported.Recording.Source.ContentHash, item.SourceContentHash, StringComparison.OrdinalIgnoreCase)
            || imported.Recording.Source.SizeInBytes != item.SourceSizeInBytes)
            throw new RecordingIntegrityException("Archived recording content does not match project metadata.");
        return imported.WithCalculatedChannels(snapshot.CalculatedChannels, cancellationToken);
    }

    private static RecordingExportSnapshot Snapshot(RecordingCatalogStore.RecordingCatalogEntry entry) =>
        new(entry.SourceName, entry.SourceContentHash, entry.SourceSizeInBytes, entry.Name,
            entry.SampleCount, entry.RecordingId,
            entry.ReadTimestampMapping() is { } mapping ? new TimestampMappingSnapshot(mapping.ColumnIndex, mapping.Format.ToString(), mapping.TimeColumnIndex) : null,
            entry.CalculatedChannels, entry.ChannelMappings, entry.Metadata);

    private static RecordingExportSnapshot? ResolveProjectSnapshot(Guid projectId, ProjectRecordingIndexItem item,
        ProjectWorkspaceStore projects, RecordingCatalogStore catalog)
    {
        if (item.Recording is { } snapshot) return snapshot;
        if (catalog.TryGet(item.RecordingId, out var entry) && entry is not null
            && entry.SourceContentHash == item.SourceContentHash && entry.SourceSizeInBytes == item.SourceSizeInBytes)
            return Snapshot(entry);

        // Older manifests did not embed the mapping. Recover it from an exact saved recording identity,
        // never from a filename or an unrelated treatment with the same number.
        if (projects.TryListInvestigations(projectId, out var investigations, out _) && investigations is not null)
            foreach (var investigation in investigations.Where(inv =>
                inv.RecordingId == item.RecordingId || (inv.RecordingId is null && inv.SourceContentHash == item.SourceContentHash)))
                if (projects.TryLoadInvestigation(projectId, investigation.InvestigationId, out var document, out _)
                    && document?.Recording.RecordingId == item.RecordingId)
                    return document.Recording;
        return null;
    }
}

public sealed record RecordingListResponse(
    IReadOnlyList<RecordingCatalogItemResponse> Recordings);

public sealed record TriageChannelDescriptor(string Name, string? Unit, string ValueType);

public sealed record ScanProjectRecordingRequest(IReadOnlyList<CsvTriageRuleRequest>? Rules = null, Guid? AuditBatchId = null);

public sealed record TreatmentMetadataRequest(
    string TreatmentName,
    string? StageNumber,
    string? WellName,
    string? ApiUwi,
    string? DetectionSource,
    bool WellConflictConfirmed,
    string SourceContentHash,
    long SourceSizeInBytes, string? OverrideReason = null);

public sealed record RegisterTreatmentRequest(string TreatmentName, string? StageNumber,
    string? WellName, string? ApiUwi, string? DetectionSource, bool WellConflictConfirmed, string? DetectedWellName = null, string? DetectedApiUwi = null, string? OverrideReason = null);


public sealed record WellAssignmentDestination(Guid ProjectId, string WellName, string? ApiUwi, string RootPath);

// Only descriptive labels may be supplied; source/destination identity is resolved by the server.
public sealed record AssignRecordingRequest(string TreatmentName, string? StageNumber = null,
    string? ExpectedWellName = null, string? ExpectedApiUwi = null);

public sealed record CreateWellFromRecordingRequest(string? WellName, string? ApiUwi, bool Confirmed);
