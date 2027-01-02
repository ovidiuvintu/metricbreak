using MetricBreak.Api.Triage;
using MetricBreak.Api.Workspaces;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Endpoints;

internal static class PadAuditReportEndpoints
{
    internal static void MapPadAuditReportEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/triage/manifests/{manifestId:guid}/report.html",
            (Guid manifestId, TriageScanManifestStore store, CancellationToken cancellationToken) =>
            {
                if (!store.TryLoad(manifestId, out var manifest) || manifest is null || manifest.Scan is not { } scan || manifest.WellReceipt is not null)
                    return Results.NotFound(new { Error = "Saved batch scan not found. Run a new scan." });
                if (manifest.Rules is null)
                    return Results.Conflict(new { Error = "This scan predates audit evidence capture. Run a new scan to export an audit report." });

                var treatments = scan.Files.Select(file => new PadAuditTreatment(file.FileName, file.FileName, file,
                    Identity: DeclaredIdentity(file))).ToArray();
                var snapshot = new PadAuditSnapshot("Batch QA/QC Exception Report",
                    "Manual-file scan · all files in the saved scan, in scan order; well assignment is not verified.",
                    manifestId.ToString("D"), manifest.ScannedAtUtc, manifest.RulesVersion, manifest.ParserVersion,
                    manifest.Rules, treatments, scan.OmittedFileCount);
                return Results.File(PadAuditHtmlReportService.Build(snapshot, cancellationToken),
                    "text/html; charset=utf-8", "MetricBreak-batch-qaqc-report.html");
            })
            .WithName("ExportBatchAuditHtmlReport").WithTags("Triage")
            .Produces(StatusCodes.Status200OK, contentType: "text/html")
            .Produces(StatusCodes.Status404NotFound).Produces(StatusCodes.Status409Conflict);

        app.MapPost("/api/projects/{projectId:guid}/triage/report.html",
            (Guid projectId, WellAuditReportRequest request, ProjectWorkspaceStore projects,
                TriageScanManifestStore store, CancellationToken cancellationToken) =>
            {
                if (request.BatchId == Guid.Empty || request.ReceiptIds is not { Count: > 0 } || request.RecordingIds is not { Count: > 0 } ||
                    request.ReceiptIds.Distinct().Count() != request.ReceiptIds.Count ||
                    request.RecordingIds.Distinct().Count() != request.RecordingIds.Count)
                    return Results.BadRequest(new { Error = "A well scan batch and its saved audit receipts are required." });

                if (!projects.TryGetWellIdentity(projectId, out var identity, out var error) || identity is null ||
                    !projects.TryListRecordings(projectId, out var recordings, out error))
                    return Results.NotFound(new { Error = error?.Message ?? "Open the well first." });
                var catalog = recordings.ToDictionary(item => item.RecordingId);
                var catalogVersion = WellAuditReceipt.Version(recordings);
                if (!catalog.Keys.ToHashSet().SetEquals(request.RecordingIds))
                    return Results.Conflict(new { Error = "The treatment catalog changed after this scan. Scan the well again before exporting." });

                var results = new Dictionary<Guid, CsvCatalogFile>();
                TriageScanManifest? reference = null;
                DateTimeOffset? lastScan = null;
                foreach (var receiptId in request.ReceiptIds)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    if (!store.TryLoad(receiptId, out var manifest) || manifest is null || manifest.WellReceipt is not { } receipt ||
                        manifest.Scan?.Files is not { Count: 1 } files || manifest.Rules is null ||
                        receipt.ProjectId != projectId || receipt.BatchId != request.BatchId || receipt.CatalogVersion != catalogVersion ||
                        !catalog.TryGetValue(receipt.RecordingId, out var recording) ||
                        !string.Equals(receipt.SourceContentHash, recording.SourceContentHash, StringComparison.OrdinalIgnoreCase) ||
                        receipt.SourceSizeInBytes != recording.SourceSizeInBytes ||
                        !string.Equals(files[0].SourceContentHash, receipt.SourceContentHash, StringComparison.OrdinalIgnoreCase) ||
                        !results.TryAdd(receipt.RecordingId, files[0]))
                        return Results.Conflict(new { Error = "An audit receipt is unavailable or does not match this well scan. Scan the well again." });

                    if (reference is not null &&
                        (reference.RulesVersion != manifest.RulesVersion || reference.ParserVersion != manifest.ParserVersion))
                        return Results.Conflict(new { Error = "Audit receipts use different rules or parser versions. Scan the well again." });
                    reference ??= manifest;
                    if (lastScan is null || manifest.ScannedAtUtc > lastScan.Value) lastScan = manifest.ScannedAtUtc;
                }

                if (reference is null || reference.Rules is not { } rules || lastScan is not DateTimeOffset scannedAt)
                    return Results.Conflict(new { Error = "No matching scan receipts are available." });
                var treatments = request.RecordingIds.Select(id =>
                {
                    var item = catalog[id];
                    results.TryGetValue(id, out var file);
                    var metadata = item.TreatmentMetadata;
                    var displayName = metadata?.TreatmentName ?? item.Recording?.RecordingName ?? Path.GetFileNameWithoutExtension(item.SourceName);
                    var coverage = file is null ? "No saved result: treatment was not scanned, scan failed, or receipt could not be saved." : null;
                    var sourceIdentity = metadata is null ? (file is null ? null : DeclaredIdentity(file)) :
                        $"Assigned well: {metadata.WellName ?? "Not declared"} · API/UWI: {metadata.ApiUwi ?? "Not declared"} · identity: {metadata.IdentityStatus ?? "Not verified"}";
                    return new PadAuditTreatment(displayName, item.SourceName, file, coverage, sourceIdentity);
                }).ToArray();
                var snapshot = new PadAuditSnapshot("Well QA/QC Exception Report",
                    $"{identity.WellName} · API/UWI: {identity.ApiUwi ?? "Not declared"} · archived treatment scan; treatment names use the current catalog. Missing receipts remain not evaluated.",
                    request.BatchId.ToString("D"), scannedAt, reference.RulesVersion, reference.ParserVersion, rules, treatments);
                return Results.File(PadAuditHtmlReportService.Build(snapshot, cancellationToken),
                    "text/html; charset=utf-8", "MetricBreak-well-qaqc-report.html");
            })
            .WithName("ExportWellAuditHtmlReport").WithTags("Triage")
            .Produces(StatusCodes.Status200OK, contentType: "text/html")
            .Produces(StatusCodes.Status400BadRequest).Produces(StatusCodes.Status404NotFound).Produces(StatusCodes.Status409Conflict);
    }

    private static string? DeclaredIdentity(CsvCatalogFile file)
    {
        var identity = (file.Metadata ?? []).Where(value => value.Field is "wellName" or "apiUwi" or "padName")
            .Select(value => $"{value.Field}: {value.Value} ({value.Source})").Distinct(StringComparer.Ordinal).ToArray();
        return identity.Length == 0 ? null : "Declared identity: " + string.Join(" · ", identity);
    }
}

public sealed record WellAuditReportRequest(Guid BatchId, IReadOnlyList<Guid>? ReceiptIds, IReadOnlyList<Guid>? RecordingIds);
