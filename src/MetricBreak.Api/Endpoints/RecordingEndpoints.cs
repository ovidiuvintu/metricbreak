using MetricBreak.Api.Recordings;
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

        app.MapPost(
            "/api/recordings/{recordingId:guid}/open",
            (
                Guid recordingId,
                RecordingCatalogStore catalog,
                ReplaySessionManager manager,
                CsvRecordingImporter importer) =>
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
                        recordingId: entry.RecordingId, channelMappings: entry.ChannelMappings).WithCalculatedChannels(entry.CalculatedChannels);
                }
                catch (Exception exception) when (
                    exception is ArgumentException or FormatException or InvalidDataException)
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
                        CsvImportWarnings.ForResponse(imported.ImportIssues)));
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
}

public sealed record RecordingListResponse(
    IReadOnlyList<RecordingCatalogItemResponse> Recordings);
