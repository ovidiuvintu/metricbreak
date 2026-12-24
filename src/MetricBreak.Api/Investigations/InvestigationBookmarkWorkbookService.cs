using System.Globalization;
using System.Text;
using ClosedXML.Excel;
using MetricBreak.Api.Recordings;
using MetricBreak.Api.Sessions;
using MetricBreak.Api.Workspaces;
using static MetricBreak.Api.Investigations.InvestigationExportData;

namespace MetricBreak.Api.Investigations;

/// <summary>
/// Builds a workbook of bookmark charts: one sheet per bookmark, with the
/// saved title and note, the sample values inside that window, and a line chart.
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
        if (bookmarks.Count == 0)
        {
            error = new ProjectStoreError(
                "NoBookmarks",
                "Save a bookmark before exporting a workbook.");
            return false;
        }

        if (!_data.TryResolveRecording(investigation, out var recordingId, out var sampleCount, out error))
        {
            return false;
        }

        using var workbook = new XLWorkbook();
        var usedNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var charts = new List<BookmarkChartRequest>();

        foreach (var bookmark in bookmarks)
        {
            var sheetName = UniqueSheetName(bookmark.Title, bookmark.SampleSequence, usedNames);
            var sheet = workbook.Worksheets.Add(sheetName);
            WriteIdentity(sheet, bookmark);
            if (InvestigationPresentation.IsFrac(investigation))
            {
                sheet.Cell(5, 1).Value = "Treatment";
                sheet.Cell(5, 1).Style.Font.Bold = true;
                sheet.Cell(5, 2).Value = investigation.Recording.RecordingName;
            }

            if (!TryResolveWindow(bookmark.SampleSequence, bookmark.Chart, sampleCount, out var start, out var count))
            {
                sheet.Cell(_headerRow, 1).Value = InvestigationPresentation.Text(investigation,
                    "This bookmark has no samples in the recording.", "This bookmark has no samples in the treatment.");
                continue;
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
            var chart = WriteTable(sheet, bookmark, sheetName, window.Samples, columns, window.Discontinuities);
            if (chart is not null)
                charts.Add(chart);
        }

        using var stream = new MemoryStream();
        workbook.SaveAs(stream);
        BookmarkWorkbookCharts.Add(stream, charts);
        file = new BookmarkWorkbookFile(stream.ToArray(), WorkbookFileName(investigation));
        return true;
    }

    private static void WriteIdentity(IXLWorksheet sheet, InvestigationBookmarkSnapshot bookmark)
    {
        sheet.Cell(1, 1).Value = "Title";
        sheet.Cell(2, 1).Value = "Note";
        sheet.Cell(3, 1).Value = "Sample";
        sheet.Cell(4, 1).Value = "Time";
        sheet.Cell(1, 2).Value = bookmark.Title ?? "";
        sheet.Cell(2, 2).Value = bookmark.Annotation ?? "";
        sheet.Cell(3, 2).Value = bookmark.SampleSequence;
        sheet.Cell(4, 2).Value = FormatTime(bookmark.TimestampNanoseconds);

        sheet.Range(1, 1, 4, 1).Style.Font.Bold = true;
        sheet.Column(1).Width = 14;
        sheet.Column(2).Width = 28;
        sheet.Cell(2, 2).Style.Alignment.WrapText = true;
    }

    private static BookmarkChartRequest? WriteTable(
        IXLWorksheet sheet,
        InvestigationBookmarkSnapshot bookmark,
        string sheetName,
        IReadOnlyList<SampleRangeItemResponse> samples,
        IReadOnlyList<SheetColumn> columns,
        IReadOnlyList<RecordingDiscontinuityResponse> discontinuities)
    {
        sheet.Cell(_headerRow, 1).Value = "Sample";
        sheet.Cell(_headerRow, 2).Value = "Timestamp";
        sheet.Cell(_headerRow, 3).Value = "Time";
        for (var index = 0; index < columns.Count; index++)
            sheet.Cell(_headerRow, 4 + index).Value = columns[index].Header;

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
            timestamp.Style.NumberFormat.Format = "@";
            timestamp.Value = sample.TimestampNanoseconds;
            sheet.Cell(row, 3).Value = FormatSampleTime(sample.TimestampNanoseconds);

            for (var index = 0; index < columns.Count; index++)
            {
                var channelId = columns[index].ChannelId;
                if (channelId is Guid id)
                    WriteSampleValue(sheet.Cell(row, 4 + index), sample, id);
            }

            if (sample.Sequence == bookmark.SampleSequence)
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
                IsRightAxis(bookmark, column.Name)));
        }

        if (series.Count == 0 || samples.Count == 0)
            return null;

        var title = $"Bookmark at sample {bookmark.SampleSequence.ToString("N0", CultureInfo.InvariantCulture)}";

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

    private static bool IsRightAxis(InvestigationBookmarkSnapshot bookmark, string channelName)
    {
        var pins = bookmark.Chart?.AxisPins;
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

        var rights = bookmark.Chart?.RightAxisNames;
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
                cell.Value = text;
                return;
            case double typedNumber when double.IsFinite(typedNumber):
                cell.Value = typedNumber;
                return;
            default:
                var textValue = Convert.ToString(typed.Value, CultureInfo.InvariantCulture);
                if (!string.IsNullOrEmpty(textValue))
                    cell.Value = textValue;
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

        var cleaned = builder.ToString().Trim().Trim('\'');
        if (cleaned.Length == 0)
            cleaned = $"Sample {sequence.ToString(CultureInfo.InvariantCulture)}";
        if (cleaned.Length > 31)
            cleaned = cleaned[..31].TrimEnd();
        if (cleaned.Length == 0)
            cleaned = "Bookmark";

        var candidate = cleaned;
        for (var suffix = 2; !used.Add(candidate); suffix++)
        {
            var tail = $" {suffix.ToString(CultureInfo.InvariantCulture)}";
            var stemLength = Math.Max(1, 31 - tail.Length);
            var stem = cleaned.Length <= stemLength
                ? cleaned
                : cleaned[..stemLength].TrimEnd();
            if (stem.Length == 0)
                stem = "Bookmark";
            candidate = stem + tail;
            if (candidate.Length > 31)
                candidate = candidate[..31];
        }

        return candidate;
    }

    private static string WorkbookFileName(ExportedInvestigation investigation) =>
        $"{ExportFileStem(investigation)} bookmarks.xlsx";

}

public sealed record BookmarkWorkbookFile(byte[] Content, string FileName);
