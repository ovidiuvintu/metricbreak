
using Microsoft.AspNetCore.Mvc;
using System.Text.Json;
using MetricBreak.Domain.Calculations;
using MetricBreak.Api.Analysis;
using MetricBreak.Api.Recordings;
using MetricBreak.Api.Sessions;
using MetricBreak.Api.Workspaces;
using MetricBreak.Domain.Analysis;
using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Breakpoints;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Endpoints;

internal static class SessionEndpoints
{
    private sealed record ChangeNavigationRequest(Guid ChannelId);
    private sealed record AnomalyGateClauseRequest(Guid ChannelId, string? Operator, double? Threshold);
    private sealed record AnomalyActiveStateGateRequest(AnomalyGateClauseRequest[]? Clauses, long? TransitionGraceNanoseconds = null);
    private sealed record AnomalyScanRequest(string? Sensitivity, int? MaximumSuggestions, string? AnomalyType, Guid? ChannelId, bool IncludeEpisodes = false,
        double? MinimumSpikeDelta = null, double? MinimumStepDelta = null, long? MinimumFlatlineDurationNanoseconds = null,
        bool SuppressIdleFlatlines = false, double? IdleFlatlineMagnitude = null, AnomalyActiveStateGateRequest? ActiveStateGate = null);

    private static IResult NavigateChange(
        Guid sessionId, ChangeNavigationRequest request, ReplaySessionManager manager, bool forward)
    {
        if (!manager.TryNavigateChangeWithSnapshot(sessionId, request.ChannelId, forward,
                out var unknownChannel, out var foundChange, out var snapshot))
            return Results.NotFound(new { Error = "Replay session not found." });
        if (unknownChannel)
            return Results.BadRequest(new { Error = "Unknown channel ID." });
        return Results.Ok(new
        {
            FoundChange = foundChange,
            Session = SessionStateResponseMapper.Map(snapshot!)
        });
    }

    private const int _maxSampleCount = 5000;

    private const string _sessionTag = "Sessions";

    public static IEndpointRouteBuilder MapSessionEndpoints(
        this IEndpointRouteBuilder app)
    {
        var group = app
            .MapGroup("/api/sessions")
            .WithTags(_sessionTag);

        group.MapPost("/{sessionId:guid}/anomaly-scan", (
            Guid sessionId,
            AnomalyScanRequest request,
            ReplaySessionManager sessions,
            AnomalyScanner scanner,
            AnomalyScanConcurrencyGate scanGate,
            CancellationToken cancellationToken) =>
        {
            var sensitivity = AnomalySensitivity.Balanced;
            if (!string.IsNullOrWhiteSpace(request.Sensitivity) &&
                (!Enum.TryParse(request.Sensitivity, ignoreCase: true, out sensitivity) || !Enum.IsDefined(sensitivity)))
                return Results.BadRequest(new { Error = "Sensitivity must be Conservative, Balanced, or Sensitive." });

            AnomalyType? anomalyType = null;
            if (request.AnomalyType is not null)
            {
                var name = Enum.GetNames<AnomalyType>().FirstOrDefault(name =>
                    string.Equals(name, request.AnomalyType, StringComparison.OrdinalIgnoreCase));
                if (name is null)
                    return Results.BadRequest(new { Error = "Anomaly type must be Spike, Flatline, StepChange, or Dropout." });
                anomalyType = Enum.Parse<AnomalyType>(name);
            }

            AnomalyActiveStateGate? activeStateGate = null;
            if (request.ActiveStateGate is AnomalyActiveStateGateRequest gateRequest)
            {
                if (gateRequest.Clauses is null || gateRequest.Clauses.Length == 0)
                    return Results.BadRequest(new { Error = "An active-state gate requires at least one numeric clause." });
                var clauses = new AnomalyGateClause[gateRequest.Clauses.Length];
                for (var index = 0; index < gateRequest.Clauses.Length; index++)
                {
                    var clause = gateRequest.Clauses[index];
                    var name = Enum.GetNames<ComparisonOperator>().FirstOrDefault(candidate =>
                        string.Equals(candidate, clause.Operator, StringComparison.OrdinalIgnoreCase));
                    if (name is null || clause.Threshold is not double threshold)
                        return Results.BadRequest(new { Error = "Each gate clause needs a numeric comparison operator and a finite threshold." });
                    try
                    {
                        clauses[index] = new AnomalyGateClause(clause.ChannelId, Enum.Parse<ComparisonOperator>(name), threshold);
                    }
                    catch (ArgumentOutOfRangeException exception)
                    {
                        return Results.BadRequest(new { Error = exception.Message });
                    }
                }
                try
                {
                    activeStateGate = new AnomalyActiveStateGate(clauses, gateRequest.TransitionGraceNanoseconds ?? 0);
                }
                catch (ArgumentOutOfRangeException exception)
                {
                    return Results.BadRequest(new { Error = exception.Message });
                }
                catch (ArgumentException exception)
                {
                    return Results.BadRequest(new { Error = exception.Message });
                }
            }

            AnomalyScanOptions options;
            try
            {
                options = new AnomalyScanOptions(sensitivity, maximumSuggestions: request.MaximumSuggestions ?? 1000,
                    anomalyType: anomalyType, channelId: request.ChannelId, includeEpisodes: request.IncludeEpisodes,
                    minimumSpikeDelta: request.MinimumSpikeDelta, minimumStepDelta: request.MinimumStepDelta,
                    minimumFlatlineDurationNanoseconds: request.MinimumFlatlineDurationNanoseconds,
                    suppressIdleFlatlines: request.SuppressIdleFlatlines,
                    idleFlatlineMagnitude: request.IdleFlatlineMagnitude ?? 0,
                    activeStateGate: activeStateGate);
            }
            catch (ArgumentOutOfRangeException exception)
            {
                return Results.BadRequest(new { Error = exception.Message });
            }

            if (!sessions.TryGetAnomalyScanInput(sessionId, out var reader, out var channels) ||
                reader is null || channels is null)
                return Results.NotFound(new { Error = "Replay session not found." });
            if (request.ChannelId is Guid channelId && !channels.Any(channel =>
                channel.Id == channelId && channel.ValueType == MetricBreak.Domain.Recordings.ChannelValueType.Numeric))
                return Results.BadRequest(new { Error = "Channel ID must identify a numeric channel in the recording." });
            if (activeStateGate is not null && activeStateGate.Clauses.Any(clause =>
                    !channels.Any(channel => channel.Id == clause.ChannelId &&
                        channel.ValueType == MetricBreak.Domain.Recordings.ChannelValueType.Numeric)))
                return Results.BadRequest(new { Error = "Each gate clause must identify a numeric channel in the recording." });

            using var scanLease = scanGate.TryEnter();
            if (scanLease is null)
                return Results.StatusCode(StatusCodes.Status429TooManyRequests);

            try
            {
                var result = scanner.Scan(reader, channels, options, cancellationToken: cancellationToken);
                return Results.Ok(AnomalyScanResponseMapper.Map(result));
            }
            catch (ArgumentOutOfRangeException exception)
            {
                return Results.Json(new { Code = "RecordingLimitExceeded", Error = exception.Message },
                    statusCode: StatusCodes.Status413PayloadTooLarge);
            }
        })
            .WithName("ScanSessionAnomalies")
            .Produces<AnomalyScanResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status413PayloadTooLarge)
            .Produces(StatusCodes.Status429TooManyRequests);

        group.MapGet("/{sessionId:guid}/channel-overview", (
            Guid sessionId, [FromQuery] string? channelIds, [FromQuery] bool? includeSamples, ReplaySessionManager sessions) =>
        {
            if (!sessions.TryGetChannels(sessionId, out var channels) || channels is null)
                return Results.NotFound(new { Error = "Replay session not found." });

            var ids = new HashSet<Guid>();
            foreach (var value in (channelIds ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries))
            {
                if (!Guid.TryParse(value, out var id))
                    return Results.BadRequest(new { Error = "Invalid channel ID." });
                ids.Add(id);
            }
            var overview = ChannelOverview.Build(sessions, sessionId,
                channels.Where(channel => ids.Contains(channel.ChannelId)).ToArray(), includeSamples == true);
            return overview is null
                ? Results.NotFound(new { Error = "Replay session not found." })
                : Results.Ok(overview);
        });

        // CREATE SESSION FROM CSV
        group.MapPost(
            "",
            async (
                IFormFile file,
                [FromForm] int? timestampColumn,
                [FromForm] int? timestampTimeColumn,
                [FromForm] string? timestampFormat,
                [FromForm] string? calculatedChannels,
                [FromForm] string? channelMappings,
                CsvSessionImportService importService,
                CancellationToken cancellationToken) =>
            {
                try
                {
                    var mapping = TimestampMappingReader.Read(
                        timestampColumn,
                        timestampFormat, timestampTimeColumn);

                    IReadOnlyList<CalculatedChannel>? definitions = null;
                    if (!string.IsNullOrWhiteSpace(calculatedChannels))
                    {
                        if (calculatedChannels.Length > 32768)
                            return Results.BadRequest(new { Error = "Calculated channel definitions are too large." });
                        try
                        {
                            definitions = JsonSerializer.Deserialize<CalculatedChannel[]>(calculatedChannels,
                                new JsonSerializerOptions(JsonSerializerDefaults.Web));
                        }
                        catch (JsonException)
                        {
                            return Results.BadRequest(new { Error = "Invalid calculated channel definitions." });
                        }
                    }
                    IReadOnlyList<CsvChannelMapping>? mapped = null;
                    if (!string.IsNullOrWhiteSpace(channelMappings))
                    {
                        if (channelMappings.Length > 131072)
                            return Results.BadRequest(new { Error = "CSV channel mappings are too large." });
                        try
                        {
                            mapped = JsonSerializer.Deserialize<CsvChannelMapping[]>(channelMappings,
                                new JsonSerializerOptions(JsonSerializerDefaults.Web))
                                ?? throw new JsonException();
                        }
                        catch (JsonException)
                        {
                            return Results.BadRequest(new { Error = "Invalid CSV channel mappings." });
                        }
                    }
                    var response = await importService.ImportAsync(
                        file, mapping, cancellationToken, definitions, mapped);

                    return Results.Created(
                        $"/api/sessions/{response.SessionId}",
                        response);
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
            .WithName("CreateReplaySession")
            .Accepts<IFormFile>("multipart/form-data")
            .Produces<CreateSessionResponse>(
                StatusCodes.Status201Created)
            .Produces(StatusCodes.Status400BadRequest);

        group.MapPost(
            "/timestamp-preview",
            async (
                IFormFile file,
                [FromForm] int? timestampColumn,
                [FromForm] int? timestampTimeColumn,
                [FromForm] string? timestampFormat,
                CsvSessionImportService importService,
                ProjectWorkspaceStore projects,
                ProjectLocationSettings settings,
                CancellationToken cancellationToken) =>
            {
                try
                {
                    var mapping = TimestampMappingReader.Read(
                        timestampColumn,
                        timestampFormat, timestampTimeColumn);

                    var preview = await importService.PreviewAsync(
                        file,
                        mapping,
                        cancellationToken);

                    return Results.Ok(preview with
                    {
                        WellMatch = WellIdentityMatcher.Match(preview.Metadata,
                            () => projects.GetWellIdentityCandidates(settings.Get().Folder, cancellationToken))
                    });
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
            .WithName("PreviewCsvTimestampMapping")
            .Accepts<IFormFile>("multipart/form-data")
            .Produces<TimestampPreviewResponse>(
                StatusCodes.Status200OK)
            .Produces(StatusCodes.Status400BadRequest);

        group.MapPost("/{sessionId:guid}/lease", (Guid sessionId, ReplaySessionManager manager) =>
                manager.RenewBrowserLease(sessionId)
                    ? Results.NoContent()
                    : Results.NotFound(new { Error = "Replay session not found." }))
            .WithName("RenewReplaySessionLease")
            .Produces(StatusCodes.Status204NoContent)
            .Produces(StatusCodes.Status404NotFound);

        group.MapDelete(
            "/{sessionId:guid}",
            (Guid sessionId, ReplaySessionManager manager) =>
                manager.Remove(sessionId)
                    ? Results.NoContent()
                    : Results.NotFound())
            .WithName("CloseReplaySession")
            .Produces(StatusCodes.Status204NoContent)
            .Produces(StatusCodes.Status404NotFound);

        group.MapGet(
            "/{sessionId:guid}/timeline",
            (Guid sessionId, ReplaySessionManager manager) =>
            {
                if (!manager.TryGetTimeline(sessionId, out var timeline) ||
                    timeline is null)
                {
                    return Results.NotFound();
                }

                return Results.Ok(timeline);
            })
            .WithName("GetSessionRecordingTimeline")
            .Produces<RecordingTimelineResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);

        // GET SESSION STATE
        group.MapGet(
            "/{sessionId:guid}",
            (
                Guid sessionId,
                ReplaySessionManager manager) =>
            {
                if (!manager.TryGetSnapshot(
                        sessionId,
                        out var snapshot) ||
                    snapshot is null)
                {
                    return Results.NotFound();
                }

                return Results.Ok(
                    SessionStateResponseMapper.Map(snapshot));
            })
            .WithName("GetReplaySessionState")
            .Produces<SessionStateResponse>(
                StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);

        // GET READ-ONLY SAMPLE RANGE
        group.MapGet(
            "/{sessionId:guid}/samples",
            (
                [FromRoute] Guid sessionId,
                [FromQuery(Name = "start")] long start,
                [FromQuery(Name = "count")] int count,
                ReplaySessionManager manager) =>
            {
                if (start < 0)
                {
                    return Results.BadRequest(new
                    {
                        Error = "Start must be non-negative."
                    });
                }

                if (count < 1 || count > _maxSampleCount)
                {
                    return Results.BadRequest(new
                    {
                        Error =
                            $"Count must be between 1 and {_maxSampleCount}."
                    });
                }

                if (!manager.TryGetSampleRange(
                        sessionId,
                        start,
                        count,
                        out var response))
                {
                    return Results.NotFound(new
                    {
                        Error = "Replay session not found."
                    });
                }

                return Results.Ok(response);
            })
            .WithName("GetSessionSamples")     
            .Produces<SampleRangeResponse>(
                StatusCodes.Status200OK)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        group.MapGet(
            "/{sessionId:guid}/analysis",
            (
                Guid sessionId,
                [FromQuery] long? start,
                [FromQuery] long? end,
                [FromQuery] Guid[]? channelId,
                [FromQuery] long? cadenceNanoseconds,
                ReplaySessionManager manager) =>
            {
                if (!manager.TryAnalyzeWindow(
                        sessionId,
                        start,
                        end,
                        channelId,
                        cadenceNanoseconds,
                        out var analysis,
                        out var error))
                {
                    return error is null
                        ? Results.NotFound(new { Error = "Replay session not found." })
                        : Results.BadRequest(new { Error = error });
                }

                return Results.Ok(analysis);
            })
            .WithName("AnalyzeSessionWindow")
            .Produces<WindowAnalysisResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        group.MapGet(
            "/{sessionId:guid}/analysis/event",
            (
                Guid sessionId,
                [FromQuery] long? sequence,
                [FromQuery] int? lookback,
                ReplaySessionManager manager) =>
            {
                if (!manager.TryAnalyzeEvent(
                        sessionId,
                        sequence,
                        lookback ?? 10,
                        out var analysis,
                        out var error))
                {
                    return error is null
                        ? Results.NotFound(new { Error = "Replay session not found." })
                        : Results.BadRequest(new { Error = error });
                }

                return Results.Ok(analysis);
            })
            .WithName("AnalyzeSessionEvent")
            .Produces<EventAnalysisResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        group.MapGet(
            "/{sessionId:guid}/analysis/compare",
            (
                Guid sessionId,
                [FromQuery] Guid recordingId,
                [FromQuery] string? alignment,
                [FromQuery] long? subjectAnchorSequence,
                [FromQuery] long? referenceAnchorSequence,
                [FromQuery] long? maximumTimeDifferenceNanoseconds,
                ReplaySessionManager manager,
                RecordingCatalogStore catalog,
                CsvRecordingImporter importer) =>
            {
                if (recordingId == Guid.Empty)
                {
                    return Results.BadRequest(new
                    {
                        Error = "A known-good recording is required."
                    });
                }

                var compareAlignment = RecordingComparisonAlignment.Sequence;
                if (alignment is not null &&
                    (!Enum.TryParse(alignment, ignoreCase: true, out compareAlignment) ||
                     !Enum.IsDefined(compareAlignment)))
                {
                    return Results.BadRequest(new { Error = "Alignment must be sequence, time, or event." });
                }

                if (compareAlignment == RecordingComparisonAlignment.Event &&
                    (subjectAnchorSequence is null || referenceAnchorSequence is null))
                {
                    return Results.BadRequest(new { Error = "Event alignment requires subject and reference event anchors." });
                }

                if (compareAlignment != RecordingComparisonAlignment.Event &&
                    (subjectAnchorSequence is not null || referenceAnchorSequence is not null))
                {
                    return Results.BadRequest(new { Error = "Event anchors can only be used with event alignment." });
                }

                if (maximumTimeDifferenceNanoseconds < 0)
                    return Results.BadRequest(new { Error = "Time tolerance must be non-negative." });
                if (compareAlignment != RecordingComparisonAlignment.Time && maximumTimeDifferenceNanoseconds is not null)
                    return Results.BadRequest(new { Error = "Time tolerance can only be used with time alignment." });

                if (!catalog.TryGet(recordingId, out var entry) || entry is null)
                {
                    return Results.NotFound(new
                    {
                        Error = "Known-good recording was not found."
                    });
                }

                var archivePath = catalog.GetArchiveFilePath(entry);
                if (!File.Exists(archivePath))
                {
                    return Results.Conflict(new
                    {
                        Error = "Known-good recording archive file is missing."
                    });
                }

                ImportedCsvRecording imported;
                try
                {
                    imported = importer.Import(
                        archivePath,
                        entry.ReadTimestampMapping(),
                        recordingId: entry.RecordingId, channelMappings: entry.ChannelMappings,
                        expectedContentHash: entry.SourceContentHash ?? "", expectedSizeInBytes: entry.SourceSizeInBytes).WithCalculatedChannels(entry.CalculatedChannels);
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

                if (!string.Equals(
                        imported.Recording.Source.ContentHash,
                        entry.SourceContentHash,
                        StringComparison.OrdinalIgnoreCase))
                {
                    return Results.Conflict(new
                    {
                        Error = "Archived recording content does not match catalog metadata."
                    });
                }

                if (!manager.TryCompareRecording(
                        sessionId,
                        imported.Reader,
                        imported.Channels,
                        compareAlignment,
                        subjectAnchorSequence,
                        referenceAnchorSequence,
                        maximumTimeDifferenceNanoseconds,
                        out var comparison,
                        out var error))
                {
                    return error is null
                        ? Results.NotFound(new { Error = "Replay session not found." })
                        : Results.BadRequest(new { Error = error });
                }

                return Results.Ok(RecordingComparisonResponse.From(
                    entry.RecordingId,
                    entry.Name,
                    comparison!));
            })
            .WithName("CompareSessionRecording")
            .Produces<RecordingComparisonResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);

        // NAVIGATE TO THE NEXT / PREVIOUS CHANGE OF A SELECTED CHANNEL
        group.MapPost("/{sessionId:guid}/next-change", (
            Guid sessionId, ChangeNavigationRequest request, ReplaySessionManager manager) =>
            NavigateChange(sessionId, request, manager, forward: true));

        group.MapPost("/{sessionId:guid}/previous-change", (
            Guid sessionId, ChangeNavigationRequest request, ReplaySessionManager manager) =>
            NavigateChange(sessionId, request, manager, forward: false));

        return app;
    }
}
