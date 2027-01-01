using ClosedXML.Excel;

namespace MetricBreak.Api.Investigations;

internal static class InvestigationAuditWorksheet
{
    internal const string Name = "Audit Summary";
    private static readonly XLColor _navy = XLColor.FromHtml("#193247");
    private static readonly XLColor _pale = XLColor.FromHtml("#EDF3F6");

    internal static void Write(IXLWorksheet sheet, ExportedInvestigation investigation, InvestigationAuditSummary summary,
        IReadOnlyDictionary<string, IXLWorksheet> details)
    {
        double[] widths = [20, 13, 33, 33, 20, 35, 45, 26];
        for (var i = 0; i < widths.Length; i++)
            sheet.Column(i + 1).Width = widths[i];
        sheet.Style.Alignment.Vertical = XLAlignmentVerticalValues.Top;
        sheet.Style.Font.FontName = "Calibri";
        sheet.Style.Font.FontSize = 11;

        Band(sheet, 1, "MetricBreak | QA/QC Exception Report", _navy, XLColor.White, 19);
        Band(sheet, 2, summary.Verdict, summary.HasHit ? XLColor.FromHtml("#FFF0D9") : XLColor.FromHtml("#EAF5FA"),
            summary.HasHit ? XLColor.FromHtml("#783E05") : _navy, 14);
        MergedText(sheet, 3, 1, 8, "Saved investigation evidence only. Not a new scan, a compliance determination, or proof of equipment failure.");
        sheet.Row(3).Height = 26;

        var row = 5;
        Metadata("Investigation", investigation.Metadata?.Name ?? investigation.Recording.RecordingName);
        Metadata(InvestigationPresentation.Text(investigation, "Recording", "Treatment"), investigation.Recording.RecordingName);
        Metadata("Source file", investigation.Recording.SourceName);
        var totalRow = row++;
        Label(sheet, totalRow, 1, 2, "Total samples");
        sheet.Cell(totalRow, 3).Value = investigation.Recording.SampleCount;
        sheet.Cell(totalRow, 3).Style.NumberFormat.Format = "#,##0";
        Metadata("Exported UTC", DateTimeOffset.UtcNow.ToString("O"));
        Metadata("Investigation saved UTC", investigation.ExportedAtUtc.ToUniversalTime().ToString("O"));
        Metadata("Source content hash", investigation.Recording.SourceContentHash);
        Metadata("Investigation ID", investigation.InvestigationId.ToString());
        foreach (var identity in summary.Identity)
            Metadata(identity.Label, identity.Value);

        row++;
        Band(sheet, row++, "Executive scorecard", _navy, XLColor.White, 13);
        Label(sheet, row, 1, 2, "Metric");
        Label(sheet, row, 3, 3, "Value");
        Label(sheet, row, 4, 4, "Unit");
        Label(sheet, row++, 5, 8, "Measurement basis");
        foreach (var metric in summary.Metrics)
        {
            MergedText(sheet, row, 1, 2, metric.Label);
            if (metric.NumericValue is double number)
            {
                sheet.Cell(row, 3).Value = number;
                sheet.Cell(row, 3).Style.NumberFormat.Format = "0.#########";
                WorkbookText.Set(sheet.Cell(row, 4), metric.Unit);
            }
            else
            {
                MergedText(sheet, row, 3, 4, metric.Value);
            }
            MergedText(sheet, row, 5, 8, metric.Detail);
            if (row % 2 == 0)
                sheet.Range(row, 1, row, 8).Style.Fill.BackgroundColor = _pale;
            sheet.Row(row++).Height = 34;
        }

        row++;
        Band(sheet, row++, "Findings ledger", _navy, XLColor.White, 13);
        var header = row++;
        string[] headers = ["Type", "Sample #", "Timestamp", "Finding title", "Duration", "Extreme value", "Engineer notes", "Detail tab"];
        for (var i = 0; i < headers.Length; i++)
            Label(sheet, header, i + 1, i + 1, headers[i]);
        foreach (var finding in summary.Findings)
        {
            WorkbookText.Set(sheet.Cell(row, 1), finding.Type);
            sheet.Cell(row, 2).Value = finding.Sequence;
            sheet.Cell(row, 2).Style.NumberFormat.Format = "#,##0";
            WorkbookText.Set(sheet.Cell(row, 3), finding.Timestamp);
            WorkbookText.Set(sheet.Cell(row, 4), finding.Title);
            WorkbookText.Set(sheet.Cell(row, 5), finding.Duration);
            WorkbookText.Set(sheet.Cell(row, 6), finding.Extreme);
            WorkbookText.Set(sheet.Cell(row, 7), finding.Notes);
            if (details.TryGetValue(finding.EvidenceAnchor, out var detail))
                Link(sheet.Cell(row, 8), detail.Name, detail.Name);
            sheet.Range(row, 1, row, 8).Style.Alignment.WrapText = true;
            // Reserve space for longer notes while keeping the ledger compact.
            var noteLines = (finding.Notes ?? "").Split('\n').Sum(line => Math.Max(1, (int)Math.Ceiling(line.Length / 40d)));
            sheet.Row(row++).Height = Math.Clamp(15d * noteLines, 42, 180);
        }
        if (row > header + 1)
            sheet.Range(header, 1, row - 1, 8).SetAutoFilter();
        sheet.SheetView.FreezeRows(3);

        void Metadata(string label, string? value)
        {
            Label(sheet, row, 1, 2, label);
            MergedText(sheet, row, 3, 8, value);
            sheet.Row(row++).Height = 22;
        }
    }

    internal static void Link(IXLCell cell, string sheetName, string label)
    {
        WorkbookText.Set(cell, label);
        var escaped = sheetName.Replace("'", "''", StringComparison.Ordinal);
        cell.SetHyperlink(new XLHyperlink($"'{escaped}'!A1"));
        cell.Style.Font.FontColor = XLColor.FromHtml("#075985");
        cell.Style.Font.Underline = XLFontUnderlineValues.Single;
    }

    private static void MergedText(IXLWorksheet sheet, int row, int first, int last, string? value)
    {
        if (first != last) sheet.Range(row, first, row, last).Merge();
        var cell = sheet.Cell(row, first);
        WorkbookText.Set(cell, value);
        cell.Style.Alignment.WrapText = true;
    }

    private static void Label(IXLWorksheet sheet, int row, int first, int last, string value)
    {
        MergedText(sheet, row, first, last, value);
        var range = sheet.Range(row, first, row, last);
        range.Style.Font.Bold = true;
        range.Style.Fill.BackgroundColor = _pale;
    }

    private static void Band(IXLWorksheet sheet, int row, string value, XLColor fill, XLColor text, double size)
    {
        MergedText(sheet, row, 1, 8, value);
        var range = sheet.Range(row, 1, row, 8);
        range.Style.Fill.BackgroundColor = fill;
        range.Style.Font.FontColor = text;
        range.Style.Font.Bold = true;
        range.Style.Font.FontSize = size;
        sheet.Row(row).Height = 30;
    }
}
