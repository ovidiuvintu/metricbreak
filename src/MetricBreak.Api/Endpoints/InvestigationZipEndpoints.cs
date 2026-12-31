using System.IO.Compression;
using System.Security.Cryptography;
using System.Text.Json;
using MetricBreak.Api.Investigations;
using MetricBreak.Api.Recordings;
using MetricBreak.Api.Sessions;
using MetricBreak.Api.Workspaces;
using MetricBreak.Domain.Recordings;
using MetricBreak.Ingestion.Csv;
using Microsoft.AspNetCore.Mvc;

namespace MetricBreak.Api.Endpoints;

/// <summary>Portable copies of a single saved investigation. No ZIP paths are extracted.</summary>
internal static class InvestigationZipEndpoints
{
    private const string DocumentEntry = "investigation.json";
    private const string RecordingEntry = "recording.csv";
    private const long MaxDocumentBytes = 16 * 1024 * 1024;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
    };

    public static void MapInvestigationZipEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/investigations/{investigationId:guid}/investigation.zip", ExportAsync)
            .WithName("ExportInvestigationZip").WithTags("Investigations")
            .Produces(StatusCodes.Status200OK, contentType: "application/zip")
            .Produces(StatusCodes.Status400BadRequest).Produces(StatusCodes.Status404NotFound);

        app.MapPost("/api/investigations/import-zip", ImportAsync)
            .DisableAntiforgery().WithName("ImportInvestigationZip").WithTags("Investigations")
            .Accepts<IFormFile>("multipart/form-data")
            .Produces<ImportedInvestigationZip>(StatusCodes.Status201Created)
            .Produces(StatusCodes.Status400BadRequest);
    }

    private static async Task<IResult> ExportAsync(
        Guid investigationId, [FromQuery] Guid? projectId,
        InvestigationExportData data, ProjectWorkspaceStore projects,
        RecordingCatalogStore catalog, CancellationToken cancellationToken)
    {
        if (!data.TryLoad(projectId, investigationId, out var document, out var error) || document is null)
            return error?.Code == "InvestigationNotFound"
                ? Results.NotFound(new { Error = error.Message })
                : BadRequest(error?.Message ?? "Unable to load the saved investigation.");

        string? path;
        if (InvestigationPersistence.HasProject(projectId))
        {
            if (!projects.TryGetRecordingArchivePath(projectId!.Value, document, out path, out error))
                return BadRequest(error?.Message ?? "The project recording is missing.");
        }
        else
        {
            if ((!catalog.TryGet(document.Recording.RecordingId, out var entry) || entry is null ||
                 !Matches(entry, document.Recording)) &&
                (!catalog.TryFindBySource(document.Recording.SourceContentHash, document.Recording.SourceSizeInBytes, out entry) || entry is null))
                return BadRequest("The original recording is no longer available.");
            path = catalog.GetArchiveFilePath(entry!);
        }

        FileStream? package = null;
        try
        {
            ValidateDocument(document);
            var json = JsonSerializer.SerializeToUtf8Bytes(document, JsonOptions);
            if (json.LongLength > MaxDocumentBytes)
                return BadRequest("The investigation document exceeds 16 MiB.");

            // A bounded, disk-backed ZIP avoids holding the full recording in API memory.
            // ASP.NET disposes the returned stream, deleting the temporary ZIP.
            package = new FileStream(Path.Combine(Path.GetTempPath(), $"metricbreak-share-{Guid.NewGuid():N}.zip"),
                FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None, 81920,
                FileOptions.Asynchronous | FileOptions.DeleteOnClose);
            using (var zip = new ZipArchive(package, ZipArchiveMode.Create, leaveOpen: true))
            {
                await using (var metadata = zip.CreateEntry(DocumentEntry).Open())
                    await metadata.WriteAsync(json, cancellationToken);
                await using var source = File.OpenRead(path!);
                if (source.Length != document.Recording.SourceSizeInBytes)
                    throw new InvalidDataException("The original recording size no longer matches the investigation.");
                await using var destination = zip.CreateEntry(RecordingEntry, CompressionLevel.Fastest).Open();
                var hash = await CopyAndHashAsync(source, destination, document.Recording.SourceSizeInBytes, cancellationToken);
                if (!string.Equals(hash, document.Recording.SourceContentHash, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("The original recording content no longer matches the investigation.");
            }
            if (package.Length > UploadLimits.MaxFileBytes)
                return BadRequest("The ZIP exceeds the 512 MiB sharing limit.");

            package.Position = 0;
            var title = document.Metadata?.Name ?? document.Recording.RecordingName;
            var safeName = new string(title.Take(72).Select(c => char.IsAsciiLetterOrDigit(c) || c == '-' || c == '_' ? c : '-').ToArray()).Trim('-');
            var result = Results.File(package, "application/zip",
                string.IsNullOrEmpty(safeName) ? $"investigation-{investigationId:N}.zip" : $"{safeName}-investigation.zip");
            package = null; // FileStreamHttpResult owns it now.
            return result;
        }
        catch (InvalidDataException ex) { return BadRequest(ex.Message); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return BadRequest("Unable to read the original recording or create the investigation ZIP.");
        }
        finally
        {
            if (package is not null) await package.DisposeAsync();
        }
    }

    private static async Task<IResult> ImportAsync(
        IFormFile file, [FromForm] Guid? projectId,
        ProjectWorkspaceStore projects, WorkspaceInvestigationStore workspace,
        RecordingCatalogStore catalog, CsvRecordingImporter importer,
        ReplaySessionManager sessions, CancellationToken cancellationToken)
    {
        if (file.Length <= 0 || file.Length > UploadLimits.MaxFileBytes)
            return BadRequest("Choose a non-empty investigation ZIP of at most 512 MiB.");
        projectId = InvestigationPersistence.HasProject(projectId) ? projectId : null;
        if (projectId is Guid target && !projects.GetOpenProjects().Any(project => project.ProjectId == target))
            return BadRequest("Open the destination project before importing.");

        var directory = Path.Combine(Path.GetTempPath(), $"metricbreak-share-{Guid.NewGuid():N}");
        try
        {
            // Never extract arbitrary entry names, follow archive paths, or trust a
            // sender's project/recording/investigation identity on this machine.
            using var input = file.OpenReadStream();
            using var zip = new ZipArchive(input, ZipArchiveMode.Read);
            if (zip.Entries.Count != 2 ||
                zip.Entries.Count(entry => entry.FullName == DocumentEntry) != 1 ||
                zip.Entries.Count(entry => entry.FullName == RecordingEntry) != 1)
                return BadRequest("The ZIP must contain only investigation.json and recording.csv.");

            var metadata = zip.GetEntry(DocumentEntry)!;
            var csv = zip.GetEntry(RecordingEntry)!;
            if (metadata.Length <= 0 || metadata.Length > MaxDocumentBytes ||
                csv.Length <= 0 || csv.Length > UploadLimits.MaxFileBytes)
                return BadRequest("The ZIP exceeds the investigation document or recording size limit.");

            ExportedInvestigation? source;
            await using (var documentStream = metadata.Open())
            using (var buffer = new MemoryStream())
            {
                await CopyAndHashAsync(documentStream, buffer, metadata.Length, cancellationToken);
                buffer.Position = 0;
                source = await JsonSerializer.DeserializeAsync<ExportedInvestigation>(buffer, JsonOptions, cancellationToken);
            }
            if (source is null) return BadRequest("The investigation document is empty.");
            ValidateDocument(source);
            if (csv.Length != source.Recording.SourceSizeInBytes)
                return BadRequest("The CSV size does not match the saved investigation.");

            Directory.CreateDirectory(directory);
            var csvPath = Path.Combine(directory, RecordingEntry);
            await using (var csvStream = csv.Open())
            await using (var output = File.Create(csvPath))
            {
                var hash = await CopyAndHashAsync(csvStream, output, csv.Length, cancellationToken);
                if (!string.Equals(hash, source.Recording.SourceContentHash, StringComparison.OrdinalIgnoreCase))
                    return BadRequest("The CSV content does not match the saved investigation.");
            }

            var recordingId = Guid.NewGuid();
            var mapping = TimestampMappingSnapshots.ToMapping(source.Recording.TimestampMapping);
            if (source.Recording.TimestampMapping is not null && mapping is null)
                return BadRequest("The saved timestamp mapping is invalid.");
            var parsed = importer.Import(csvPath, mapping, recordingId, cancellationToken,
                channelMappings: source.Recording.ChannelMappings);
            if (parsed.Reader.SampleCount != source.Recording.SampleCount)
                return BadRequest("The parsed sample count does not match the saved investigation.");

            // Restore the descriptive identity without using any supplied name as a disk path.
            var original = source.Recording;
            var imported = new ImportedCsvRecording(
                new Recording(recordingId, original.RecordingName,
                    new RecordingSource(original.SourceName, parsed.Recording.Source.ContentHash, parsed.Recording.Source.SizeInBytes),
                    DateTimeOffset.UtcNow),
                parsed.Channels, parsed.Reader, parsed.TimestampOrigin, parsed.Timeline, parsed.TimestampMapping, parsed.ImportIssues, parsed.ChannelMappings, parsed.Metadata);
            var now = DateTimeOffset.UtcNow;
            var copy = InvestigationDocumentNormalizer.Normalize(source) with
            {
                InvestigationId = Guid.NewGuid(),
                ExportedAtUtc = now,
                Recording = original with
                {
                    RecordingId = recordingId,
                    SourceContentHash = parsed.Recording.Source.ContentHash,
                    // Source metadata comes from the verified CSV, never from the ZIP manifest.
                    Metadata = parsed.Metadata,
                },
                Metadata = new InvestigationMetadataSnapshot(
                    source.Metadata?.Name ?? original.RecordingName, source.Metadata?.Description, projectId, now),
            };

            // Reuse the normal restore path to validate calculation and breakpoint definitions.
            if (!sessions.TryImportInvestigation(imported, copy, out var validationId, out var importError))
                return BadRequest(importError ?? "Unable to restore the investigation.");
            try
            {
                foreach (var bookmark in copy.Bookmarks!)
                {
                    if (!sessions.TryGetSampleTimestamp(validationId, bookmark.SampleSequence, out var timestamp) ||
                        timestamp != bookmark.TimestampNanoseconds)
                        return BadRequest("A bookmark does not match its recorded sample.");
                }
                if (copy.UiState is { } ui)
                {
                    if (!sessions.TryGetChannels(validationId, out var channels) || channels is null)
                        return BadRequest("Unable to restore the saved chart channels.");
                    var byName = channels.ToDictionary(channel => channel.Name, channel => channel.ChannelId.ToString(), StringComparer.Ordinal);
                    var selected = ui.SelectedChannelNames ?? [];
                    var right = ui.RightAxisChannelNames ?? [];
                    if (selected.Any(name => !byName.ContainsKey(name)) ||
                        right.Any(name => !byName.ContainsKey(name) || !selected.Contains(name)))
                        return BadRequest("A saved chart channel is not available in the recording.");
                    // Raw channel GUIDs change between imports. Store their new IDs
                    // alongside the portable names, as with a normal local save.
                    copy = copy with { UiState = ui with
                    {
                        SelectedChannelIds = selected.Select(name => byName[name]).ToArray(),
                        RightAxisChannelIds = right.Select(name => byName[name]).ToArray(),
                    } };
                }
            }
            finally { sessions.Remove(validationId); }

            cancellationToken.ThrowIfCancellationRequested();
            // Only publish validated data. Use the usual stores so reports, subsequent
            // editing and reopen work exactly like locally created investigations.
            var catalogRecording = imported.WithCalculatedChannels(copy.Recording.CalculatedChannels, cancellationToken);
            catalog.RegisterImportedRecording(catalogRecording, csvPath);
            if (projectId is Guid destination && !projects.TryEnsureRecordingArchive(destination, recordingId,
                    copy.Recording.SourceContentHash, copy.Recording.SourceSizeInBytes,
                    copy.Recording.SourceName, csvPath, out var archiveError, copy.Recording))
                return BadRequest(archiveError?.Message ?? "Unable to archive the recording.");
            if (!InvestigationPersistence.TrySave(copy, projectId, projects, workspace, out var saveError))
                return BadRequest(saveError?.Message ?? "Unable to save the imported investigation.");

            return Results.Created($"/api/investigations/{copy.InvestigationId}",
                new ImportedInvestigationZip(copy.InvestigationId, projectId, copy.Metadata!.Name ?? original.RecordingName));
        }
        catch (JsonException) { return BadRequest("The investigation JSON is invalid."); }
        catch (InvalidDataException ex) { return BadRequest(ex.Message); }
        catch (Exception ex) when (ex is ArgumentException or FormatException or OverflowException or InvalidOperationException or NotSupportedException)
        {
            return BadRequest("The ZIP contains an invalid or unsupported investigation.");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return BadRequest("Unable to read the ZIP or save the imported investigation.");
        }
        finally
        {
            if (Directory.Exists(directory)) Directory.Delete(directory, recursive: true);
        }
    }

    private static void ValidateDocument(ExportedInvestigation document)
    {
        if (!InvestigationSchema.IsSupported(document))
            throw new InvalidDataException("This investigation uses an unsupported schema version.");
        if (document.Recording is not { } recording || document.Session is null ||
            document.Breakpoints is null || document.InvestigationId == Guid.Empty ||
            recording.RecordingId == Guid.Empty || string.IsNullOrWhiteSpace(recording.SourceName) ||
            string.IsNullOrWhiteSpace(recording.RecordingName) ||
            recording.SourceContentHash is not { Length: 64 } || !recording.SourceContentHash.All(Uri.IsHexDigit) ||
            recording.SourceSizeInBytes <= 0 || recording.SourceSizeInBytes > UploadLimits.MaxFileBytes ||
            recording.SampleCount <= 0 ||
            document.Session.SequenceNumber < 0 || document.Session.SequenceNumber >= recording.SampleCount ||
            document.Breakpoints.Any(rule => rule is null || rule.BreakpointId == Guid.Empty ||
                rule.Operator is null || rule.ChannelName is null ||
                (rule.Conditions?.Any(clause => clause is null || clause.Operator is null || clause.ChannelName is null) ?? false)) ||
            document.Breakpoints.Select(rule => rule.BreakpointId).Distinct().Count() != document.Breakpoints.Count ||
            (recording.CalculatedChannels?.Any(channel => channel is null) ?? false) ||
            (recording.ChannelMappings?.Any(channel => channel is null) ?? false))
            throw new InvalidDataException("The saved investigation document is incomplete or invalid.");

        if (document.Session.BreakpointHit is { } hit &&
            (hit.SequenceNumber < 0 || hit.SequenceNumber >= recording.SampleCount))
            throw new InvalidDataException("The saved breakpoint hit is outside the recording.");

        var bookmarks = document.Bookmarks ?? [];
        if (bookmarks.Any(bookmark => bookmark is null || bookmark.BookmarkId == Guid.Empty ||
                !InvestigationBookmarkMutations.TryValidateSequence(document, bookmark.SampleSequence, out _) ||
                InvestigationBookmarkMutations.ValidateText(bookmark.Title, bookmark.Annotation) is not null ||
                !InvestigationBookmarkMutations.TryNormalizeChart(bookmark.Chart, recording.SampleCount, out _, out _)) ||
            bookmarks.Select(bookmark => bookmark.BookmarkId).Distinct().Count() != bookmarks.Count)
            throw new InvalidDataException("The saved bookmarks are invalid.");
        if (document.Timeline is { } timeline && (timeline.Events is null || timeline.Stages is null ||
            timeline.Events.Concat(timeline.Stages).Any(item => item is null || item.SampleSequence < 0 ||
                item.SampleSequence >= recording.SampleCount || item.Name is null)))
            throw new InvalidDataException("The saved timeline is invalid.");
        if (document.UiState is { } ui && (ui.SelectedChannelIds is null || ui.RightAxisChannelIds is null ||
            ui.SelectedChannelIds.Any(id => id is null) || ui.RightAxisChannelIds.Any(id => id is null) ||
            (ui.SelectedChannelNames?.Any(name => name is null) ?? false) ||
            (ui.RightAxisChannelNames?.Any(name => name is null) ?? false)))
            throw new InvalidDataException("The saved chart configuration is invalid.");
        if (document.UiState is { } layout &&
            ((layout.SelectedChannelIds.Count > 0 && layout.SelectedChannelNames is not { Count: > 0 }) ||
             (layout.RightAxisChannelIds.Count > 0 && layout.RightAxisChannelNames is not { Count: > 0 })))
            throw new InvalidDataException("This investigation has an ID-only chart layout. Reopen and save it in the current MetricBreak version before sharing.");
    }

    private static bool Matches(RecordingCatalogStore.RecordingCatalogEntry entry, RecordingExportSnapshot recording) =>
        entry.SourceSizeInBytes == recording.SourceSizeInBytes &&
        string.Equals(entry.SourceContentHash, recording.SourceContentHash, StringComparison.OrdinalIgnoreCase);

    // Bound actual expanded bytes, not just the untrusted ZIP directory's lengths.
    private static async Task<string> CopyAndHashAsync(Stream source, Stream destination, long expectedBytes, CancellationToken ct)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        var buffer = new byte[81920];
        long total = 0;
        int read;
        while ((read = await source.ReadAsync(buffer, ct)) != 0)
        {
            total += read;
            if (total > expectedBytes) throw new InvalidDataException("An archive entry exceeds its declared size.");
            hash.AppendData(buffer, 0, read);
            await destination.WriteAsync(buffer.AsMemory(0, read), ct);
        }
        if (total != expectedBytes) throw new InvalidDataException("An archive entry is incomplete.");
        return Convert.ToHexString(hash.GetHashAndReset());
    }

    private static IResult BadRequest(string message) => Results.BadRequest(new { Error = message });
}

public sealed record ImportedInvestigationZip(Guid InvestigationId, Guid? ProjectId, string InvestigationName);
