using System.Globalization;
using System.Text;
using ClosedXML.Excel;
using MetricBreak.Api.Recordings;
using MetricBreak.Api.Sessions;
using MetricBreak.Api.Workspaces;
using static MetricBreak.Api.Investigations.InvestigationExportData;

namespace MetricBreak.Api.Investigations;

/// <summary>
/// Builds an audit cover sheet and one detail worksheet per saved hit or bookmark.
/// </summary>
public sealed class InvestigationBookmarkWorkbookService
{
    private const int _headerRow = 6;

    private static readonly char[] _invalidSheetChars = [':', '\\', '/', '?', '*', '[', ']'];

    private readonly InvestigationExportData _data;
    private readonly RecordingSampleWindowService _samples;

    public InvestigationBookmarkWorkbookService(InvestigationExportData data, RecordingSampleWindowService samples)
    {
        _data = data;
        _samples = samples;
    }

    public bool TryBuild(
        Guid? projectId,
        Guid investigationId,
        out BookmarkWorkbookFile? file,
        out ProjectStoreError? error)
    {
        file = null;
        error = null;

        if (!_data.TryLoad(projectId, investigationId, out var investigation, out error) ||
            investigation is null)
        {
            return false;
        }

        var bookmarks = InvestigationBookmarkMutations.Sort(investigation.Bookmarks!);
        var hit = investigation.Session.BreakpointHit;
        if (bookmarks.Count == 0 && hit is null)
        {
            error = new ProjectStoreError(
                "NoBookmarks",
                "Save a breakpoint hit or bookmark before exporting a workbook.");
            return false;
        }

        if (!_data.TryResolveRecording(investigation, out var recordingId, out var sampleCount, out error))
        {
            return false;
        }

        if (!_samples.TryGetForAudit(recordingId, out var recording, out var auditError) ||
            recording is null || recording.Reader.SampleCount != sampleCount)
        {
            error = new ProjectStoreError("SampleReadFailed", auditError ?? "The archived recording sample count does not match the investigation.");
            return false;
        }

        using var workbook = new XLWorkbook();
        var cover = workbook.Worksheets.Add(InvestigationAuditWorksheet.Name);
        var usedNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { cover.Name, "History" };
        var charts = new List<BookmarkChartRequest>();
        var details = new Dictionary<string, IXLWorksheet>(StringComparer.Ordinal);
        var rule = InvestigationAuditEvidence.Rule(investigation);
        var primaryTitle = InvestigationAuditEvidence.PrimaryTitle(investigation, rule);
        InvestigationReportEpisode? episode = null;

        if (hit is not null)
        {
            var chartState = InvestigationAuditEvidence.PrimaryBookmark(bookmarks, hit.SequenceNumber, sampleCount)?.Chart;
            if (!InvestigationAuditEvidence.TryResolveEvidenceWindow(hit.SequenceNumber, chartState, sampleCount, true, out var start, out var count) ||
                hit.SequenceNumber < start || hit.SequenceNumber - start >= count)
            {
                error = new ProjectStoreError("SampleReadFailed", "The saved breakpoint hit is outside the recording.");
                return false;
            }
            if (!_samples.TryRead(recordingId, start, count, out var window, out var readError, out _) || window is null)
            {
                error = new ProjectStoreError("SampleReadFailed", readError ?? "Unable to read the saved hit samples.");
                return false;
            }
            episode = InvestigationReportEpisode.Measure(rule, window, hit.SequenceNumber);
            var sheet = workbook.Worksheets.Add(UniqueSheetName("Breakpoint hit", hit.SequenceNumber, usedNames));
            details.Add("primary-evidence", sheet);
            WriteIdentity(sheet, primaryTitle, investigation.Metadata?.Description, hit.SequenceNumber,
                recording.Reader.Read(hit.SequenceNumber).Timestamp.UnixNanoseconds);
            WriteDetailContext(sheet, investigation);
            sheet.Cell(1, 4).Value = "Saved rule";
            WorkbookText.Set(sheet.Cell(1, 5), InvestigationAuditEvidence.RuleDefinition(investigation, rule));
            sheet.Cell(2, 4).Value = "Measured duration";
            WorkbookText.Set(sheet.Cell(2, 5), InvestigationAuditSummary.Duration(episode));
            var columns = ResolveColumns(chartState, investigation, window.Channels).ToList();
            // Always include available evidence channels, even if not selected on the chart.
            if (rule is not null)
            {
                IEnumerable<string> names = rule.Conditions is { Count: > 0 } clauses
                    ? clauses.Select(clause => clause.ChannelName) : new[] { rule.ChannelName };
                foreach (var name in names)
                {
                    if (string.IsNullOrWhiteSpace(name)) continue;
                    var matched = Match(name, window.Channels);
                    if (matched is not null && !columns.Any(column => column.ChannelId == matched.ChannelId))
                        columns.Add(new SheetColumn(ColumnHeader(matched), matched.Name, matched.ChannelId));
                }
            }
            var chart = WriteTable(sheet, hit.SequenceNumber, chartState, investigation, sheet.Name, window.Samples, columns, window.Channels, window.Discontinuities, true);
            if (chart is not null) charts.Add(chart);
        }

        foreach (var bookmark in bookmarks)
        {
            var sheetName = UniqueSheetName(bookmark.Title, bookmark.SampleSequence, usedNames);
            var sheet = workbook.Worksheets.Add(sheetName);
            details.Add($"bookmark-{bookmark.BookmarkId:N}", sheet);
            WriteIdentity(sheet, bookmark.Title, bookmark.Annotation, bookmark.SampleSequence, bookmark.TimestampNanoseconds);
            WriteDetailContext(sheet, investigation);

            if (bookmark.SampleSequence < 0 || bookmark.SampleSequence >= sampleCount ||
                !TryResolveWindow(bookmark.SampleSequence, bookmark.Chart, sampleCount, out var start, out var count))
            {
                sheet.Cell(_headerRow, 1).Value = InvestigationPresentation.Text(investigation,
                    "This bookmark has no samples in the recording.", "This bookmark has no samples in the treatment.");
                continue;
            }
            if (bookmark.SampleSequence < start || bookmark.SampleSequence - start >= count)
            {
                // A manually zoomed viewport may not contain the cursor.
                // Center the exported evidence on the bookmark instead.
                TryResolveWindow(bookmark.SampleSequence, null, sampleCount, out start, out count);
                sheet.Cell(5, 4).Value = "Saved viewport excluded the bookmark; using a context window.";
            }

            if (!_samples.TryRead(recordingId, start, count, out var window, out var readError, out _) ||
                window is null)
            {
                error = new ProjectStoreError(
                    "SampleReadFailed",
                    readError ?? "Unable to read the bookmark samples.");
                return false;
            }

            var columns = ResolveColumns(bookmark.Chart, investigation, window.Channels);
            var chart = WriteTable(sheet, bookmark.SampleSequence, bookmark.Chart, investigation, sheetName, window.Samples, columns, window.Channels, window.Discontinuities, false);
            if (chart is not null)
                charts.Add(chart);
        }

        InvestigationAuditWorksheet.Write(cover, investigation, InvestigationAuditSummary.Build(investigation, recording, episode, primaryTitle), details);

        using var stream = new MemoryStream();
        workbook.SaveAs(stream);
        BookmarkWorkbookCharts.Add(stream, charts);
        file = new BookmarkWorkbookFile(stream.ToArray(), WorkbookFileName(investigation));
        return true;
    }

    private static void WriteIdentity(IXLWorksheet sheet, string? title, string? note, long sequence, long nanos)
    {
        sheet.Cell(1, 1).Value = "Title";
        sheet.Cell(2, 1).Value = "Note";
        sheet.Cell(3, 1).Value = "Sample";
        sheet.Cell(4, 1).Value = "Time";
        WorkbookText.Set(sheet.Cell(1, 2), title);
        WorkbookText.Set(sheet.Cell(2, 2), note);
        sheet.Cell(3, 2).Value = sequence;
        WorkbookText.Set(sheet.Cell(4, 2), FormatTime(nanos));

        sheet.Range(1, 1, 4, 1).Style.Font.Bold = true;
        sheet.Column(1).Width = 14;
        sheet.Column(2).Width = 28;
        sheet.Cell(2, 2).Style.Alignment.WrapText = true;
    }

    private static void WriteDetailContext(IXLWorksheet sheet, ExportedInvestigation investigation)
    {
        if (InvestigationPresentation.IsFrac(investigation))
        {
            sheet.Cell(5, 1).Value = "Treatment";
            sheet.Cell(5, 1).Style.Font.Bold = true;
            WorkbookText.Set(sheet.Cell(5, 2), investigation.Recording.RecordingName);
        }
        InvestigationAuditWorksheet.Link(sheet.Cell(5, 3), InvestigationAuditWorksheet.Name, "Back to Audit Summary");
    }

    private static BookmarkChartRequest? WriteTable(
        IXLWorksheet sheet,
        long sequence,
        BookmarkChartSnapshot? chartState,
        ExportedInvestigation investigation,
        string sheetName,
        IReadOnlyList<SampleRangeItemResponse> samples,
        IReadOnlyList<SheetColumn> columns,
        IReadOnlyList<RecordingSampleChannelResponse> channels,
        IReadOnlyList<RecordingDiscontinuityResponse> discontinuities,
        bool primary)
    {
        sheet.Cell(_headerRow, 1).Value = "Sample";
        sheet.Cell(_headerRow, 2).Value = "Timestamp";
        sheet.Cell(_headerRow, 3).Value = "Time";
        for (var index = 0; index < columns.Count; index++)
            WorkbookText.Set(sheet.Cell(_headerRow, 4 + index), columns[index].Header);

        var lastColumn = Math.Max(3, 3 + columns.Count);
        sheet.Range(_headerRow, 1, _headerRow, lastColumn).Style.Font.Bold = true;

        var row = _headerRow + 1;
        var bookmarkRow = -1;
        var boundarySequences = discontinuities.Select(gap => gap.NextSequence).ToHashSet();
        foreach (var sample in samples)
        {
            if (row > _headerRow + 1 && boundarySequences.Contains(sample.Sequence))
                row++;
            sheet.Cell(row, 1).Value = sample.Sequence;
            var timestamp = sheet.Cell(row, 2);
            WorkbookText.Set(timestamp, sample.TimestampNanoseconds);
            WorkbookText.Set(sheet.Cell(row, 3), FormatSampleTime(sample.TimestampNanoseconds));

            for (var index = 0; index < columns.Count; index++)
            {
                var channelId = columns[index].ChannelId;
                if (channelId is Guid id)
                    WriteSampleValue(sheet.Cell(row, 4 + index), sample, id);
            }

            if (sample.Sequence == sequence)
            {
                sheet.Row(row).Style.Font.Bold = true;
                bookmarkRow = row;
            }

            row++;
        }

        sheet.Column(2).Width = 22;
        sheet.Column(3).Width = 26;

        if (samples.Count > 0)
        {
            sheet.Range(_headerRow, 1, row - 1, lastColumn).SetAutoFilter();
        }

        var series = new List<BookmarkChartSeries>();
        for (var index = 0; index < columns.Count; index++)
        {
            var column = columns[index];
            if (column.ChannelId is not Guid channelId || !HasNumericValue(samples, channelId))
                continue;

            series.Add(new BookmarkChartSeries(
                column.Header,
                4 + index,
                IsRightAxis(chartState, primary ? investigation.UiState?.RightAxisChannelNames : null, column.Name),
                channels.FirstOrDefault(channel => channel.ChannelId == channelId)?.Unit));
        }

        if (series.Count == 0 || samples.Count == 0)
            return null;

        var title = $"{(primary ? "Breakpoint hit" : "Bookmark")} at sample {sequence.ToString("N0", CultureInfo.InvariantCulture)}";

        return new BookmarkChartRequest(
            sheetName,
            title,
            _headerRow + 1,
            row - 1,
            bookmarkRow,
            CategoryColumn: 1,
            AnchorColumn: lastColumn + 1,
            series,
            samples[0].Sequence,
            samples[^1].Sequence);
    }

    private static bool HasNumericValue(
        IReadOnlyList<SampleRangeItemResponse> samples,
        Guid channelId)
    {
        foreach (var sample in samples)
        {
            if (sample.Channels.TryGetValue(channelId, out var number) &&
                number is double value &&
                double.IsFinite(value))
            {
                return true;
            }
        }

        return false;
    }

    private static bool IsRightAxis(BookmarkChartSnapshot? chartState, IReadOnlyList<string>? defaultRights, string channelName)
    {
        var pins = chartState?.AxisPins;
        if (pins is not null)
        {
            BookmarkAxisPinSnapshot? last = null;
            foreach (var pin in pins)
            {
                if (string.Equals(pin.ChannelName, channelName, StringComparison.OrdinalIgnoreCase))
                    last = pin;
            }

            if (last is not null)
                return string.Equals(last.Side, "right", StringComparison.OrdinalIgnoreCase);
        }

        var rights = chartState is null ? defaultRights : chartState.RightAxisNames;
        if (rights is null)
            return false;

        foreach (var name in rights)
        {
            if (string.Equals(name, channelName, StringComparison.OrdinalIgnoreCase))
                return true;
        }

        return false;
    }

    private static void WriteSampleValue(
        IXLCell cell,
        SampleRangeItemResponse sample,
        Guid channelId)
    {
        if (sample.Channels.TryGetValue(channelId, out var number) &&
            number is double value &&
            double.IsFinite(value))
        {
            cell.Value = value;
            return;
        }

        if (!sample.TypedChannels.TryGetValue(channelId, out var typed) || typed.Value is null)
            return;

        switch (typed.Value)
        {
            case bool flag:
                cell.Value = flag;
                return;
            case string text:
                WorkbookText.Set(cell, text);
                return;
            case double typedNumber when double.IsFinite(typedNumber):
                cell.Value = typedNumber;
                return;
            default:
                var textValue = Convert.ToString(typed.Value, CultureInfo.InvariantCulture);
                if (!string.IsNullOrEmpty(textValue))
                    WorkbookText.Set(cell, textValue);
                return;
        }
    }

    private static string UniqueSheetName(
        string? title,
        long sequence,
        HashSet<string> used)
    {
        var raw = string.IsNullOrWhiteSpace(title)
            ? $"Sample {sequence.ToString(CultureInfo.InvariantCulture)}"
            : title.Trim();
        raw = WorkbookText.XmlSafe(raw);
        var builder = new StringBuilder(raw.Length);
        var previousSpace = false;
        foreach (var ch in raw)
        {
            var mapped = ch < ' ' || Array.IndexOf(_invalidSheetChars, ch) >= 0 ? ' ' : ch;
            if (mapped == ' ')
            {
                if (previousSpace || builder.Length == 0)
                    continue;
                previousSpace = true;
                builder.Append(' ');
                continue;
            }

            previousSpace = false;
            builder.Append(mapped);
        }

        var cleaned = builder.ToString().Trim(' ', '\'');
        if (cleaned.Length == 0)
            cleaned = $"Sample {sequence.ToString(CultureInfo.InvariantCulture)}";
        if (cleaned.Length > 31)
            cleaned = WorkbookText.Truncate(cleaned, 31).TrimEnd(' ', '\'');
        if (cleaned.Length == 0)
            cleaned = "Bookmark";

        var candidate = cleaned;
        for (var suffix = 2; !used.Add(candidate); suffix++)
        {
            var tail = $" {suffix.ToString(CultureInfo.InvariantCulture)}";
            var stemLength = Math.Max(1, 31 - tail.Length);
            var stem = cleaned.Length <= stemLength
                ? cleaned
                : WorkbookText.Truncate(cleaned, stemLength).TrimEnd();
            if (stem.Length == 0)
                stem = "Bookmark";
            candidate = stem + tail;
            if (candidate.Length > 31)
                candidate = WorkbookText.Truncate(candidate, 31);
        }

        return candidate;
    }

    private static string WorkbookFileName(ExportedInvestigation investigation) =>
        $"{ExportFileStem(investigation)} bookmarks.xlsx";

}

public sealed record BookmarkWorkbookFile(byte[] Content, string FileName);
