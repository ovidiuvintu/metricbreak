using Microsoft.AspNetCore.Mvc;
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
            (ScanTriageFolderRequest request, CsvCatalogScanner scanner, CancellationToken cancellationToken) =>
            {
                try
                {
                    var rules = CsvTriageRuleReader.Read(request.Rules);
                    return Results.Ok(scanner.ScanFolder(request.FolderPath, rules, cancellationToken));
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

                    return Results.Ok(scanner.ScanPaths(sources, parsedRules, cancellationToken));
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
