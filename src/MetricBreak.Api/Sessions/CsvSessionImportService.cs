using MetricBreak.Api.Recordings;
using MetricBreak.Domain.Calculations;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Sessions;

public sealed class CsvSessionImportService
{
    private readonly ReplaySessionManager _manager;
    private readonly RecordingCatalogStore _catalog;
    private readonly CsvRecordingImporter _importer = new();

    public CsvSessionImportService(
        ReplaySessionManager manager,
        RecordingCatalogStore catalog)
    {
        ArgumentNullException.ThrowIfNull(manager);
        ArgumentNullException.ThrowIfNull(catalog);
        _manager = manager;
        _catalog = catalog;
    }

    public Task<CreateSessionResponse> ImportAsync(
        IFormFile file,
        CancellationToken cancellationToken = default) =>
        ImportAsync(file, mapping: null, cancellationToken);

    public async Task<CreateSessionResponse> ImportAsync(
        IFormFile file,
        TimestampMapping? mapping,
        CancellationToken cancellationToken = default,
        IReadOnlyList<CalculatedChannel>? calculatedChannels = null)
    {
        return await UseTemporaryFileAsync(
            file,
            path =>
            {
                var imported = _importer.Import(
                    path,
                    mapping,
                    cancellationToken: cancellationToken).WithCalculatedChannels(calculatedChannels, cancellationToken);
                cancellationToken.ThrowIfCancellationRequested();
                _catalog.RegisterImportedRecording(imported, path);
                cancellationToken.ThrowIfCancellationRequested();
                var sessionId = _manager.Create(imported);

                return Task.FromResult(new CreateSessionResponse(
                    sessionId,
                    imported.Recording.Id,
                    imported.Recording.Name,
                    imported.Reader.SampleCount,
                    "Ready",
                    CsvImportWarnings.ForResponse(imported.ImportIssues)));
            },
            cancellationToken);
    }

    public Task<TimestampPreviewResponse> PreviewAsync(
        IFormFile file,
        TimestampMapping? mapping,
        CancellationToken cancellationToken = default)
    {
        return UseTemporaryFileAsync(file, path =>
        {
            using var reader = OpenReader(path);
            TimestampInspection inspection;
            try
            {
                inspection = CsvTimestampInspector.Inspect(
                    reader,
                    mapping,
                    cancellationToken);
            }
            catch (Exception exception)
            {
                CsvText.ThrowIfUnsupportedEncoding(exception);
                throw;
            }
            var detection = inspection.Detection;
            var applied = inspection.Applied;

            return Task.FromResult(new TimestampPreviewResponse(
                detection.Columns
                    .Select(column => new TimestampColumnResponse(
                        column.Index,
                        column.Name))
                    .ToArray(),
                detection.ColumnIndex,
                detection.ColumnName,
                detection.Format.ToString(),
                detection.Ambiguous,
                applied.ColumnIndex,
                applied.Format.ToString(),
                applied.Origin.ToString(),
                inspection.Preview
                    .Select(row => new TimestampPreviewRowResponse(
                        row.SampleIndex,
                        row.Raw,
                        row.Normalized))
                    .ToArray(),
                inspection.Note));
        }, cancellationToken);
    }

    public Task<ImportedCsvRecording> ImportRecordingAsync(
        IFormFile file,
        CancellationToken cancellationToken = default) =>
        ImportRecordingAsync(file, mapping: null, cancellationToken);

    public Task<ImportedCsvRecording> ImportRecordingAsync(
        IFormFile file,
        TimestampMapping? mapping,
        CancellationToken cancellationToken = default,
        Guid? recordingId = null)
    {
        return UseTemporaryFileAsync(
            file,
            path => Task.FromResult(_importer.Import(
                path,
                mapping,
                recordingId: recordingId,
                cancellationToken: cancellationToken)),
            cancellationToken);
    }

    private static async Task<T> UseTemporaryFileAsync<T>(
        IFormFile file,
        Func<string, Task<T>> useFile,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(file);
        ArgumentNullException.ThrowIfNull(useFile);

        if (file.Length == 0)
        {
            throw new ArgumentException(
                "The uploaded CSV file is empty.",
                nameof(file));
        }

        await using var upload = file.OpenReadStream();
        return await UseTemporaryCsvAsync(
            upload,
            file.FileName,
            useFile,
            cancellationToken);
    }

    internal static async Task<T> UseTemporaryCsvAsync<T>(
        Stream content,
        string fileName,
        Func<string, Task<T>> useFile,
        CancellationToken cancellationToken,
        string? parentDirectory = null)
    {
        ArgumentNullException.ThrowIfNull(content);
        ArgumentNullException.ThrowIfNull(useFile);

        var root = parentDirectory ?? Path.Combine(Path.GetTempPath(), "metricbreak");
        var temporaryDirectory = Path.Combine(root, Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(temporaryDirectory);

        var originalName = Path.GetFileName(fileName);
        var temporaryPath = Path.Combine(
            temporaryDirectory,
            string.IsNullOrWhiteSpace(originalName)
                ? "recording.csv"
                : originalName);

        try
        {
            await using (var stream = new FileStream(
                temporaryPath,
                FileMode.CreateNew,
                FileAccess.Write,
                FileShare.None))
            {
                await content.CopyToAsync(stream, cancellationToken);
            }

            cancellationToken.ThrowIfCancellationRequested();
            return await useFile(temporaryPath);
        }
        finally
        {
            if (Directory.Exists(temporaryDirectory))
            {
                Directory.Delete(temporaryDirectory, recursive: true);
            }
        }
    }

    private static StreamReader OpenReader(string path)
    {
        var stream = File.OpenRead(path);
        try
        {
            return CsvText.Open(stream);
        }
        catch
        {
            stream.Dispose();
            throw;
        }
    }
}

internal static class CsvImportWarnings
{
    public static IReadOnlyList<string>? ForResponse(IReadOnlyList<string>? issues)
    {
        if (issues is null || issues.Count == 0)
            return null;

        const int limit = 12;
        if (issues.Count <= limit)
            return issues;

        var reported = new string[limit + 1];
        for (var index = 0; index < limit; index++)
            reported[index] = issues[index];

        reported[limit] = $"{issues.Count - limit} more CSV problems were found.";
        return reported;
    }
}
