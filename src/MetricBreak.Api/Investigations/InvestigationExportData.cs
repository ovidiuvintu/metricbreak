using System.Globalization;
using System.Text;
using MetricBreak.Api.Recordings;
using MetricBreak.Api.Workspaces;
using MetricBreak.Domain.Recordings;

namespace MetricBreak.Api.Investigations;

public sealed class InvestigationExportData(
    ProjectWorkspaceStore projectStore,
    RecordingCatalogStore catalog,
    WorkspaceInvestigationStore workspaceStore)
{
    private const int _spanBefore = 40;
    private const int _spanAfter = 10;
    private const int _maxWindow = 5000;
    private const int _maxChannels = 64;

    internal bool TryLoad(
        Guid? projectId,
        Guid investigationId,
        out ExportedInvestigation? investigation,
        out ProjectStoreError? error)
    {
        investigation = null;
        error = null;

        var loaded = InvestigationPersistence.HasProject(projectId)
            ? projectStore.TryLoadInvestigation(projectId!.Value, investigationId, out investigation, out error)
            : workspaceStore.TryLoad(investigationId, out investigation, out error);
        if (!loaded || investigation is null)
            return false;

        investigation = InvestigationBookmarkMutations.Normalize(investigation);
        return true;
    }

    internal bool TryResolveRecording(
        ExportedInvestigation investigation,
        out Guid recordingId,
        out long sampleCount,
        out ProjectStoreError? error)
    {
        error = null;
        var recording = investigation.Recording;
        recordingId = recording.RecordingId;
        sampleCount = recording.SampleCount;

        bool MatchesInterpretation(RecordingCatalogStore.RecordingCatalogEntry entry) =>
            (entry.ChannelMappings ?? []).SequenceEqual(recording.ChannelMappings ?? []) &&
            (entry.CalculatedChannels ?? []).SequenceEqual(recording.CalculatedChannels ?? []) &&
            (recording.TimestampMapping is null ||
                (entry.TimestampColumnIndex == recording.TimestampMapping.ColumnIndex &&
                 entry.TimestampFormat == recording.TimestampMapping.Format &&
                 entry.TimestampTimeColumnIndex == recording.TimestampMapping.TimeColumnIndex));

        if (recordingId != Guid.Empty &&
            catalog.TryGet(recordingId, out var byId) &&
            byId is not null &&
            string.Equals(byId.SourceContentHash, recording.SourceContentHash, StringComparison.OrdinalIgnoreCase) &&
            byId.SourceSizeInBytes == recording.SourceSizeInBytes &&
            MatchesInterpretation(byId))
        {
            if (byId.SampleCount > 0)
                sampleCount = byId.SampleCount;
        }
        else if (catalog.TryFindBySource(
                     recording.SourceContentHash,
                     recording.SourceSizeInBytes,
                     out var bySource, MatchesInterpretation) &&
                 bySource is not null)
        {
            recordingId = bySource.RecordingId;
            if (bySource.SampleCount > 0)
                sampleCount = bySource.SampleCount;
        }
        else
        {
            error = new ProjectStoreError(
                "RecordingNotFound",
                "Recording was not found.");
            return false;
        }

        if (sampleCount < 1)
        {
            error = new ProjectStoreError(
                "RecordingEmpty",
                "This recording has no samples.");
            return false;
        }

        return true;
    }

    internal static bool TryResolveWindow(
        long sequence,
        BookmarkChartSnapshot? chart,
        long sampleCount,
        out long start,
        out int count)
    {
        start = 0;
        count = 0;
        if (sampleCount < 1)
            return false;

        if (chart is { WindowCount: > 0, ChannelNames.Count: > 0 } &&
            chart.WindowStart >= 0 &&
            chart.WindowStart < sampleCount)
        {
            var available = (int)Math.Min(
                chart.WindowCount,
                Math.Min(_maxWindow, sampleCount - chart.WindowStart));
            if (available > 0)
            {
                start = chart.WindowStart;
                count = available;
                return true;
            }
        }

        var fallbackStart = Math.Max(0, sequence - _spanBefore);
        if (fallbackStart >= sampleCount)
            fallbackStart = sampleCount - 1;

        var end = Math.Min(sampleCount, sequence + _spanAfter + 1);
        if (end <= fallbackStart)
            end = Math.Min(sampleCount, fallbackStart + 1);

        start = fallbackStart;
        count = (int)(end - fallbackStart);
        return count > 0;
    }

    internal static IReadOnlyList<SheetColumn> ResolveColumns(
        BookmarkChartSnapshot? chart,
        ExportedInvestigation investigation,
        IReadOnlyList<RecordingSampleChannelResponse> available)
    {
        IReadOnlyList<string> names;
        if (chart?.ChannelNames is { Count: > 0 } saved)
            names = saved;
        else if (investigation.UiState?.SelectedChannelNames is { Count: > 0 } selected)
            names = selected;
        else
            names = available.Take(3).Select(channel => channel.Name).ToArray();

        var columns = new List<SheetColumn>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var raw in names)
        {
            if (columns.Count >= _maxChannels)
                break;

            var name = raw?.Trim();
            if (string.IsNullOrEmpty(name) || !seen.Add(name))
                continue;

            var matched = Match(name, available);
            var header = matched is null ? name : ColumnHeader(matched);
            columns.Add(new SheetColumn(header, matched?.Name ?? name, matched?.ChannelId));
        }

        return columns;
    }

    internal static RecordingSampleChannelResponse? Match(
        string name,
        IReadOnlyList<RecordingSampleChannelResponse> channels)
    {
        RecordingSampleChannelResponse? ignoreCase = null;
        foreach (var channel in channels)
        {
            if (string.Equals(channel.Name, name, StringComparison.Ordinal))
                return channel;

            if (ignoreCase is null &&
                string.Equals(channel.Name, name, StringComparison.OrdinalIgnoreCase))
            {
                ignoreCase = channel;
            }
        }

        return ignoreCase;
    }

    internal static string ColumnHeader(RecordingSampleChannelResponse channel)
    {
        var name = channel.Calculation is null ? channel.Name : $"{channel.Name} [Calculated]";
        if (string.IsNullOrWhiteSpace(channel.Unit))
            return name;

        return $"{name} ({channel.Unit.Trim()})";
    }

    internal static string FormatSampleTime(string timestampNanoseconds)
    {
        if (!long.TryParse(
                timestampNanoseconds,
                NumberStyles.Integer,
                CultureInfo.InvariantCulture,
                out var nanoseconds))
        {
            return timestampNanoseconds;
        }

        return FormatTime(nanoseconds);
    }

    internal static string FormatTime(long nanoseconds)
    {
        try
        {
            var instant = new TelemetryTimestamp(nanoseconds).ToDateTimeOffset();
            if (instant.Year is >= 1980 and <= 2200)
            {
                return instant.ToString(
                    "yyyy-MM-dd HH:mm:ss.fff' UTC'",
                    CultureInfo.InvariantCulture);
            }
        }
        catch (ArgumentOutOfRangeException)
        {
        }

        var negative = nanoseconds < 0;
        var magnitude = negative ? -nanoseconds : nanoseconds;
        var seconds = magnitude / 1_000_000_000L;
        var fraction = (magnitude % 1_000_000_000L)
            .ToString("D9", CultureInfo.InvariantCulture)
            .TrimEnd('0');
        var body = fraction.Length == 0
            ? seconds.ToString(CultureInfo.InvariantCulture)
            : string.Concat(seconds.ToString(CultureInfo.InvariantCulture), ".", fraction);
        return string.Concat(negative ? "-" : "", body, " s");
    }

    internal static string ExportFileStem(ExportedInvestigation investigation)
    {
        var name = investigation.Metadata?.Name;
        if (string.IsNullOrWhiteSpace(name))
            name = investigation.Recording.RecordingName;
        if (string.IsNullOrWhiteSpace(name))
            name = "investigation";

        var invalid = Path.GetInvalidFileNameChars();
        var builder = new StringBuilder(name.Length);
        foreach (var ch in name.Trim())
            builder.Append(Array.IndexOf(invalid, ch) >= 0 ? '-' : ch);

        var cleaned = builder.ToString().Trim().TrimEnd('.');
        if (cleaned.Length == 0)
            cleaned = "investigation";
        if (cleaned.Length > 80)
            cleaned = cleaned[..80].TrimEnd();

        return cleaned;
    }

    internal sealed record SheetColumn(string Header, string Name, Guid? ChannelId);
}
