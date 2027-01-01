using MetricBreak.Domain.Analysis;
using MetricBreak.Domain.Recordings;

namespace MetricBreak.Ingestion.Csv;

/// <summary>
/// Reads metadata for many CSV files without opening a replay session.
/// A folder scan includes only the CSV files in that folder, not its subfolders.
/// </summary>
public sealed class CsvCatalogScanner
{
    public const int DefaultMaxFiles = 200;

    public const int PreviewPointCount = 64;

    public const int PreviewChannelCount = 4;

    public const string ScannedStatus = "Scanned";

    public const string FailedStatus = "Failed";

    private readonly int _maxFiles;
    private readonly CsvRecordingImporter _importer;

    public CsvCatalogScanner()
        : this(DefaultMaxFiles)
    {
    }

    public CsvCatalogScanner(int maxFiles)
    {
        if (maxFiles < 1)
            throw new ArgumentOutOfRangeException(nameof(maxFiles));

        _maxFiles = maxFiles;
        _importer = new CsvRecordingImporter();
    }

    public CsvCatalogScan ScanFolder(
        string folderPath,
        IReadOnlyList<CsvTriageRule>? rules = null,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(folderPath))
            throw new ArgumentException("Folder path is required.", nameof(folderPath));

        var fullPath = Path.GetFullPath(folderPath);
        if (!Directory.Exists(fullPath))
        {
            throw new DirectoryNotFoundException(
                $"Folder was not found: {fullPath}");
        }

        cancellationToken.ThrowIfCancellationRequested();

        var csvFiles = Directory.EnumerateFiles(fullPath)
            .Where(path => path.EndsWith(".csv", StringComparison.OrdinalIgnoreCase))
            .OrderBy(path => Path.GetFileName(path), StringComparer.OrdinalIgnoreCase)
            .ToArray();

        var selected = csvFiles.Take(_maxFiles).ToArray();
        var sources = selected
            .Select(path => new CsvCatalogSource(path, path, ReadLastWriteTime: true))
            .ToArray();

        var files = ScanSources(sources, rules, cancellationToken);
        var omitted = csvFiles.Length - selected.Length;

        return new CsvCatalogScan(
            fullPath,
            DateTimeOffset.UtcNow,
            files,
            omitted > 0,
            omitted);
    }

    public CsvCatalogScan ScanPaths(
        IReadOnlyList<CsvCatalogSource> sources,
        IReadOnlyList<CsvTriageRule>? rules = null,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(sources);

        var selected = sources.Take(_maxFiles).ToArray();
        var files = ScanSources(selected, rules, cancellationToken);
        var omitted = sources.Count - selected.Length;

        return new CsvCatalogScan(
            FolderPath: null,
            DateTimeOffset.UtcNow,
            files,
            omitted > 0,
            omitted);
    }

    private CsvCatalogFile[] ScanSources(
        IReadOnlyList<CsvCatalogSource> sources,
        IReadOnlyList<CsvTriageRule>? rules,
        CancellationToken cancellationToken)
    {
        var files = new CsvCatalogFile[sources.Count];
        for (var index = 0; index < sources.Count; index++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            files[index] = ScanSource(sources[index], rules, cancellationToken);
        }

        return files;
    }

    private CsvCatalogFile ScanSource(
        CsvCatalogSource source,
        IReadOnlyList<CsvTriageRule>? rules,
        CancellationToken cancellationToken)
    {
        var displayPath = string.IsNullOrWhiteSpace(source.DisplayPath)
            ? source.FilePath
            : source.DisplayPath;
        var fileName = FileNameFrom(displayPath);
        if (string.IsNullOrWhiteSpace(fileName))
            fileName = FileNameFrom(source.FilePath);
        if (string.IsNullOrWhiteSpace(fileName))
            fileName = "recording.csv";

        long size = 0;
        DateTimeOffset? lastWrite = null;

        try
        {
            var info = new FileInfo(source.FilePath);
            if (!info.Exists)
            {
                return Failed(fileName, displayPath, 0, null, "File was not found.");
            }

            size = info.Length;
            if (source.ReadLastWriteTime)
            {
                lastWrite = new DateTimeOffset(
                    DateTime.SpecifyKind(info.LastWriteTimeUtc, DateTimeKind.Utc));
            }
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            return Failed(fileName, displayPath, size, lastWrite, exception.Message);
        }

        if (!fileName.EndsWith(".csv", StringComparison.OrdinalIgnoreCase))
        {
            return Failed(
                fileName,
                displayPath,
                size,
                lastWrite,
                "Only CSV files can be cataloged.");
        }

        if (size == 0)
        {
            return Failed(
                fileName,
                displayPath,
                0,
                lastWrite,
                "The CSV file is empty.");
        }

        try
        {
            var imported = _importer.Import(
                source.FilePath,
                mapping: null,
                cancellationToken: cancellationToken);

            return Describe(fileName, displayPath, size, lastWrite, imported, rules, cancellationToken);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            return Failed(fileName, displayPath, size, lastWrite, exception.Message);
        }
    }

    /// <summary>Apply the same triage evaluator to an already imported archive.
    /// Well-wide scans omit previews to keep the result small.</summary>
    public static CsvCatalogFile DescribeArchived(
        string sourceName,
        ImportedCsvRecording imported,
        IReadOnlyList<CsvTriageRule> rules,
        CancellationToken cancellationToken = default) =>
        Describe(sourceName, sourceName, imported.Recording.Source.SizeInBytes,
            null, imported, rules, cancellationToken, includePreview: false);

    private static CsvCatalogFile Describe(
        string fileName,
        string displayPath,
        long size,
        DateTimeOffset? lastWrite,
        ImportedCsvRecording imported,
        IReadOnlyList<CsvTriageRule>? rules,
        CancellationToken cancellationToken,
        bool includePreview = true)
    {
        cancellationToken.ThrowIfCancellationRequested();
        SamplingHealth? health = null;
        if (imported.Reader.SampleCount > 0 && imported.Channels.Count > 0)
        {
            health = SamplingHealthAnalyzer.Analyze(
                imported.Reader,
                imported.Channels,
                declaredCadenceNanoseconds: null);
        }

        var missingByChannel = new Dictionary<Guid, long>();
        if (health is not null)
        {
            foreach (var coverage in health.MissingChannels)
                missingByChannel[coverage.ChannelId] = coverage.MissingCount;
        }

        var channels = new CsvCatalogChannel[imported.Channels.Count];
        long missingValueCount = 0;
        var channelsWithMissing = 0;
        for (var index = 0; index < imported.Channels.Count; index++)
        {
            var channel = imported.Channels[index];
            var missing = missingByChannel.GetValueOrDefault(channel.Id);
            if (missing > 0)
            {
                missingValueCount += missing;
                channelsWithMissing++;
            }

            channels[index] = new CsvCatalogChannel(
                channel.Name,
                channel.Unit,
                channel.ValueType.ToString(),
                missing);
        }

        string? timestampStart = null;
        string? timestampEnd = null;
        long? startNanoseconds = null;
        long? endNanoseconds = null;
        if (health is not null)
        {
            startNanoseconds = health.StartTimestampNanoseconds;
            endNanoseconds = health.EndTimestampNanoseconds;
            var elapsed = imported.TimestampOrigin == TimestampOrigin.Elapsed;
            timestampStart = FormatTimestamp(startNanoseconds.Value, elapsed);
            timestampEnd = FormatTimestamp(endNanoseconds.Value, elapsed);
        }

        CsvCatalogTimestampQuality? quality = null;
        if (health is not null)
        {
            quality = new CsvCatalogTimestampQuality(
                health.CadenceSource,
                health.CadenceNanoseconds,
                health.DuplicateGroupCount,
                health.GapCount,
                health.MissingTimestampCount,
                health.IntervalMinimumNanoseconds,
                health.IntervalMaximumNanoseconds);
        }

        IReadOnlyList<CsvTriageRuleResult> ruleResults = [];
        int? matchedRuleCount = null;
        long? firstRuleSample = null;
        string? firstRuleTimestamp = null;
        if (rules is { Count: > 0 })
        {
            ruleResults = CsvTriageRuleEvaluator.Evaluate(
                imported,
                rules,
                cancellationToken,
                health);
            ruleResults = CsvTriageEvidenceCapture.Attach(imported, rules, ruleResults, cancellationToken);
            matchedRuleCount = 0;
            foreach (var result in ruleResults)
            {
                if (result.Status != CsvTriageRuleEvaluator.MatchedStatus)
                    continue;

                matchedRuleCount++;
                if (result.FirstSampleSequence is not long sequence)
                    continue;

                if (firstRuleSample is null || sequence < firstRuleSample)
                {
                    firstRuleSample = sequence;
                    firstRuleTimestamp = result.FirstTimestamp;
                }
            }
        }

        return new CsvCatalogFile(
            fileName,
            displayPath,
            size,
            lastWrite,
            ScannedStatus,
            Error: null,
            imported.Reader.SampleCount,
            startNanoseconds,
            endNanoseconds,
            timestampStart,
            timestampEnd,
            imported.TimestampOrigin.ToString(),
            channels,
            quality,
            new CsvCatalogMissingData(missingValueCount, channelsWithMissing),
            imported.ImportIssues,
            ruleResults,
            matchedRuleCount,
            firstRuleSample,
            firstRuleTimestamp,
            includePreview ? BuildPreview(imported) : null)
        {
            SourceContentHash = imported.Recording.Source.ContentHash,
            Metadata = imported.Metadata,
        };
    }

    private static IReadOnlyList<CsvCatalogPreviewSeries> BuildPreview(ImportedCsvRecording imported)
    {
        var sampleCount = imported.Reader.SampleCount;
        if (sampleCount <= 0)
            return [];

        var channels = new List<ChannelDefinition>(PreviewChannelCount);
        foreach (var channel in imported.Channels)
        {
            if (channel.ValueType != ChannelValueType.Numeric)
                continue;

            channels.Add(channel);
            if (channels.Count == PreviewChannelCount)
                break;
        }

        if (channels.Count == 0)
            return [];

        var pointCount = (int)Math.Min(PreviewPointCount, sampleCount);
        var sequences = new SortedSet<long>();
        for (var point = 0; point < pointCount; point++)
            sequences.Add(pointCount == 1 ? 0 : (long)Math.Round(point * (sampleCount - 1) / (double)(pointCount - 1)));
        var boundaries = imported.Continuity.Discontinuities;
        foreach (var boundary in boundaries)
        {
            sequences.Add(boundary.PreviousSequence);
            sequences.Add(boundary.NextSequence);
        }

        // Preserve missing runs even when uniform sampling would skip them.
        var previousMissing = new bool[channels.Count];
        for (long sequence = 0; sequence < sampleCount; sequence++)
        {
            var sample = imported.Reader.Read(sequence);
            for (var channel = 0; channel < channels.Count; channel++)
            {
                var value = sample.GetValue(channels[channel].Id);
                var missing = value is null || !double.IsFinite(value.Value);
                if (sequence > 0 && missing != previousMissing[channel])
                {
                    sequences.Add(sequence - 1);
                    sequences.Add(sequence);
                }
                previousMissing[channel] = missing;
            }
        }

        var boundarySequences = boundaries.Select(boundary => boundary.NextSequence).ToHashSet();
        var series = new CsvCatalogPreviewSeries[channels.Count];
        for (var channelIndex = 0; channelIndex < channels.Count; channelIndex++)
        {
            var points = new List<CsvCatalogPreviewPoint>();
            foreach (var sequence in sequences)
            {
                var value = imported.Reader.Read(sequence).GetValue(channels[channelIndex].Id);
                points.Add(new CsvCatalogPreviewPoint(sequence, value is double number && double.IsFinite(number) ? number : null,
                    boundarySequences.Contains(sequence)));
            }
            series[channelIndex] = new CsvCatalogPreviewSeries(channels[channelIndex].Name, points.Select(point => point.Value).ToArray())
            {
                Points = points,
            };
        }

        return series;
    }

    private static string FormatTimestamp(long nanoseconds, bool elapsed) =>
        elapsed
            ? TimestampFormatter.FormatElapsed(nanoseconds)
            : TimestampFormatter.FormatUtc(nanoseconds);

    private static CsvCatalogFile Failed(
        string fileName,
        string displayPath,
        long size,
        DateTimeOffset? lastWrite,
        string error) =>
        new(
            fileName,
            displayPath,
            size,
            lastWrite,
            FailedStatus,
            error,
            SampleCount: null,
            StartTimestampNanoseconds: null,
            EndTimestampNanoseconds: null,
            TimestampStart: null,
            TimestampEnd: null,
            TimestampOrigin: null,
            Channels: [],
            TimestampQuality: null,
            MissingData: null,
            ImportIssues: []);

    private static string FileNameFrom(string path)
    {
        var normalized = path.Replace('/', Path.DirectorySeparatorChar);
        return Path.GetFileName(normalized);
    }
}

public sealed record CsvCatalogSource(
    string FilePath,
    string DisplayPath,
    bool ReadLastWriteTime);

public sealed record CsvCatalogScan(
    string? FolderPath,
    DateTimeOffset ScannedAtUtc,
    IReadOnlyList<CsvCatalogFile> Files,
    bool Truncated,
    int OmittedFileCount,
    Guid? ManifestId = null,
    string? RulesVersion = null,
    string? ParserVersion = null);

public sealed record CsvCatalogFile(
    string FileName,
    string FilePath,
    long SizeInBytes,
    DateTimeOffset? LastWriteTimeUtc,
    string Status,
    string? Error,
    long? SampleCount,
    long? StartTimestampNanoseconds,
    long? EndTimestampNanoseconds,
    string? TimestampStart,
    string? TimestampEnd,
    string? TimestampOrigin,
    IReadOnlyList<CsvCatalogChannel> Channels,
    CsvCatalogTimestampQuality? TimestampQuality,
    CsvCatalogMissingData? MissingData,
    IReadOnlyList<string> ImportIssues,
    IReadOnlyList<CsvTriageRuleResult>? RuleResults = null,
    int? MatchedRuleCount = null,
    long? FirstRuleSampleSequence = null,
    string? FirstRuleTimestamp = null,
    IReadOnlyList<CsvCatalogPreviewSeries>? Preview = null)
{
    public string? SourceContentHash { get; init; }
    public IReadOnlyList<RecordingMetadataValue>? Metadata { get; init; }
    public Guid? AuditReceiptId { get; init; }
}

public sealed record CsvCatalogPreviewSeries(
    string Name,
    IReadOnlyList<double?> Values)
{
    public IReadOnlyList<CsvCatalogPreviewPoint>? Points { get; init; }
}

public sealed record CsvCatalogPreviewPoint(long Sequence, double? Value, bool BreakBefore = false);

public sealed record CsvCatalogChannel(
    string Name,
    string? Unit,
    string ValueType,
    long MissingCount);

public sealed record CsvCatalogTimestampQuality(
    string? CadenceSource,
    long? CadenceNanoseconds,
    long DuplicateGroupCount,
    long GapCount,
    long? MissingTimestampCount,
    long? IntervalMinimumNanoseconds,
    long? IntervalMaximumNanoseconds);

public sealed record CsvCatalogMissingData(
    long MissingValueCount,
    int ChannelsWithMissingValues);
