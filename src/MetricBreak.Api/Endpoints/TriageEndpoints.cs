using Microsoft.AspNetCore.Mvc;
using MetricBreak.Api.Recordings;
using MetricBreak.Api.Sessions;
using MetricBreak.Api.Triage;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Endpoints;

internal static class TriageEndpoints
{
    private const string _triageTag = "Triage";

    public static IEndpointRouteBuilder MapTriageEndpoints(
        this IEndpointRouteBuilder app)
    {
        app.MapPost(
            "/api/triage/scans",
            (
                ScanTriageFolderRequest request,
                CsvCatalogScanner scanner,
                TriageScanManifestStore manifestStore,
                CancellationToken cancellationToken) =>
            {
                try
                {
                    var rules = CsvTriageRuleReader.Read(request.Rules);
                    var scan = scanner.ScanFolder(request.FolderPath, rules, cancellationToken);

                    _ = manifestStore.TrySave(scan, rules, out var manifestInfo);
                    scan = scan with
                    {
                        ManifestId = manifestInfo.ManifestId,
                        RulesVersion = manifestInfo.RulesVersion,
                        ParserVersion = manifestInfo.ParserVersion,
                    };

                    return Results.Ok(scan);
                }
                catch (TriageRuleException exception)
                {
                    return Results.BadRequest(new
                    {
                        Code = "InvalidRules",
                        Error = exception.Message,
                    });
                }
                catch (ArgumentException exception)
                {
                    return Results.BadRequest(new
                    {
                        Code = "InvalidFolder",
                        Error = exception.Message,
                    });
                }
                catch (DirectoryNotFoundException exception)
                {
                    return Results.BadRequest(new
                    {
                        Code = "FolderNotFound",
                        Error = exception.Message,
                    });
                }
                catch (Exception exception) when (
                    exception is IOException or UnauthorizedAccessException)
                {
                    return Results.BadRequest(new
                    {
                        Code = "FolderNotAccessible",
                        Error = exception.Message,
                    });
                }
            })
            .WithName("ScanTriageFolder")
            .WithTags(_triageTag)
            .Produces<CsvCatalogScan>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status400BadRequest);

        app.MapPost(
            "/api/triage/scans/files",
            async (
                IFormFileCollection files,
                [FromForm] string? rules,
                CsvCatalogScanner scanner,
                TriageScanManifestStore manifestStore,
                CancellationToken cancellationToken) =>
            {
                IReadOnlyList<CsvTriageRule> parsedRules;
                try
                {
                    parsedRules = CsvTriageRuleReader.ReadJson(rules);
                }
                catch (TriageRuleException exception)
                {
                    return Results.BadRequest(new
                    {
                        Code = "InvalidRules",
                        Error = exception.Message,
                    });
                }

                if (files.Count == 0)
                {
                    return Results.BadRequest(new
                    {
                        Code = "NoFiles",
                        Error = "Choose at least one CSV file.",
                    });
                }

                var temporaryDirectory = Path.Combine(
                    Path.GetTempPath(),
                    "metricbreak",
                    Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(temporaryDirectory);

                try
                {
                    var sources = new CsvCatalogSource[files.Count];
                    for (var index = 0; index < files.Count; index++)
                    {
                        var file = files[index];
                        var displayPath = DisplayPath(file.FileName);
                        var storedPath = Path.Combine(
                            temporaryDirectory,
                            $"{index:D4}-{SanitizeFileName(displayPath)}");

                        await using (var stream = new FileStream(
                            storedPath,
                            FileMode.CreateNew,
                            FileAccess.Write,
                            FileShare.None))
                        {
                            await file.CopyToAsync(stream, cancellationToken);
                        }

                        sources[index] = new CsvCatalogSource(
                            storedPath,
                            displayPath,
                            ReadLastWriteTime: false);
                    }

                    var scan = scanner.ScanPaths(sources, parsedRules, cancellationToken);

                    _ = manifestStore.TrySave(scan, parsedRules, out var manifestInfo);
                    scan = scan with
                    {
                        ManifestId = manifestInfo.ManifestId,
                        RulesVersion = manifestInfo.RulesVersion,
                        ParserVersion = manifestInfo.ParserVersion,
                    };

                    return Results.Ok(scan);
                }
                finally
                {
                    if (Directory.Exists(temporaryDirectory))
                        Directory.Delete(temporaryDirectory, recursive: true);
                }
            })
            .DisableAntiforgery()
            .WithName("ScanTriageFiles")
            .WithTags(_triageTag)
            .Accepts<IFormFile>("multipart/form-data")
            .Produces<CsvCatalogScan>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status400BadRequest);

        app.MapPost(
            "/api/triage/open",
            (
                OpenTriageFileRequest request,
                ReplaySessionManager manager,
                RecordingCatalogStore catalog,
                CsvRecordingImporter importer) =>
            {
                if (string.IsNullOrWhiteSpace(request.FilePath))
                {
                    return Results.BadRequest(new
                    {
                        Code = "InvalidFilePath",
                        Error = "File path is required.",
                    });
                }

                string fullPath;
                try
                {
                    fullPath = Path.GetFullPath(request.FilePath);
                }
                catch (Exception exception) when (exception is ArgumentException or NotSupportedException)
                {
                    return Results.BadRequest(new
                    {
                        Code = "InvalidFilePath",
                        Error = exception.Message,
                    });
                }

                if (!File.Exists(fullPath))
                {
                    return Results.Conflict(new
                    {
                        Code = "FileNotFound",
                        Error = "The CSV file is no longer available. Scan again before opening.",
                    });
                }

                FileInfo sourceInfo;
                try
                {
                    sourceInfo = new FileInfo(fullPath);
                }
                catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
                {
                    return Results.BadRequest(new
                    {
                        Code = "FileNotAccessible",
                        Error = exception.Message,
                    });
                }

                if (request.ExpectedSizeInBytes is long expectedSize && sourceInfo.Length != expectedSize)
                {
                    return Results.Conflict(new
                    {
                        Code = "FileChanged",
                        Error = "The CSV file changed after scan (size mismatch). Scan again before opening.",
                    });
                }

                if (request.ExpectedLastWriteTimeUtc is DateTimeOffset expectedLastWrite)
                {
                    var actualLastWrite = new DateTimeOffset(
                        DateTime.SpecifyKind(sourceInfo.LastWriteTimeUtc, DateTimeKind.Utc));

                    if (actualLastWrite.UtcDateTime != expectedLastWrite.UtcDateTime)
                    {
                        return Results.Conflict(new
                        {
                            Code = "FileChanged",
                            Error = "The CSV file changed after scan (timestamp mismatch). Scan again before opening.",
                        });
                    }
                }

                ImportedCsvRecording imported;
                try
                {
                    imported = importer.Import(fullPath, mapping: null);
                }
                catch (Exception exception) when (
                    exception is ArgumentException or FormatException or InvalidDataException)
                {
                    return Results.BadRequest(new
                    {
                        Code = "ImportFailed",
                        Error = exception.Message,
                    });
                }

                catalog.RegisterImportedRecording(imported, fullPath);
                var sessionId = manager.Create(imported);

                if (request.InitialSequence is long initialSequence)
                {
                    if (initialSequence < 0 || initialSequence >= imported.Reader.SampleCount)
                    {
                        return Results.BadRequest(new
                        {
                            Code = "InvalidSequence",
                            Error = "Initial sequence is outside the recording.",
                        });
                    }

                    _ = manager.TrySeekWithSnapshot(
                        sessionId,
                        initialSequence,
                        out _,
                        out _);
                }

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
            .WithName("OpenTriageFile")
            .WithTags(_triageTag)
            .Produces<CreateSessionResponse>(StatusCodes.Status201Created)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status409Conflict);

        app.MapPost(
            "/api/triage/stale-check",
            (CheckTriageStaleRequest request, TriageScanManifestStore manifestStore) =>
            {
                if (request.ManifestId == Guid.Empty)
                {
                    return Results.BadRequest(new
                    {
                        Code = "InvalidManifestId",
                        Error = "Manifest ID is required.",
                    });
                }

                if (!manifestStore.TryGetStaleReport(request.ManifestId, out var report) || report is null)
                {
                    return Results.NotFound(new
                    {
                        Code = "ManifestNotFound",
                        Error = "Triage scan manifest was not found. Run a new scan.",
                    });
                }

                return Results.Ok(new CheckTriageStaleResponse(
                    report.ManifestId,
                    report.ScannedAtUtc,
                    report.Files.Select(file => new CheckTriageStaleFileResponse(
                        file.FilePath,
                        file.IsStale,
                        file.Reason)).ToArray()));
            })
            .WithName("CheckTriageStale")
            .WithTags(_triageTag)
            .Produces<CheckTriageStaleResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        app.MapGet(
            "/api/triage/manifests/{manifestId:guid}",
            (Guid manifestId, TriageScanManifestStore manifestStore) =>
            {
                if (manifestId == Guid.Empty)
                {
                    return Results.BadRequest(new
                    {
                        Code = "InvalidManifestId",
                        Error = "Manifest ID is required.",
                    });
                }

                if (!manifestStore.TryGetScan(manifestId, out var scan) || scan is null)
                {
                    return Results.NotFound(new
                    {
                        Code = "ManifestNotFound",
                        Error = "Triage scan manifest was not found. Run a new scan.",
                    });
                }

                return Results.Ok(scan);
            })
            .WithName("GetTriageScanManifest")
            .WithTags(_triageTag)
            .Produces<CsvCatalogScan>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        return app;
    }

    private static string DisplayPath(string? fileName)
    {
        var name = (fileName ?? "").Replace('\\', '/').Trim().TrimStart('/');
        if (string.IsNullOrWhiteSpace(name) || name.Contains("..", StringComparison.Ordinal))
            return "recording.csv";

        return name;
    }

    private static string SanitizeFileName(string displayPath)
    {
        var name = Path.GetFileName(displayPath.Replace('/', Path.DirectorySeparatorChar));
        if (string.IsNullOrWhiteSpace(name))
            return "recording.csv";

        foreach (var invalid in Path.GetInvalidFileNameChars())
            name = name.Replace(invalid, '_');

        return name;
    }
}

public sealed record ScanTriageFolderRequest(
    string FolderPath,
    IReadOnlyList<CsvTriageRuleRequest>? Rules = null);

public sealed record OpenTriageFileRequest(
    string FilePath,
    long? InitialSequence = null,
    long? ExpectedSizeInBytes = null,
    DateTimeOffset? ExpectedLastWriteTimeUtc = null);

public sealed record CheckTriageStaleRequest(Guid ManifestId);

public sealed record CheckTriageStaleResponse(
    Guid ManifestId,
    DateTimeOffset ScannedAtUtc,
    IReadOnlyList<CheckTriageStaleFileResponse> Files);

public sealed record CheckTriageStaleFileResponse(
    string FilePath,
    bool IsStale,
    string? Reason);
