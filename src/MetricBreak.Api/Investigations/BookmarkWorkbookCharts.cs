using System.Globalization;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;
using A = DocumentFormat.OpenXml.Drawing;
using C = DocumentFormat.OpenXml.Drawing.Charts;
using Xdr = DocumentFormat.OpenXml.Drawing.Spreadsheet;

namespace MetricBreak.Api.Investigations;

internal sealed record BookmarkChartSeries(string Name, int Column, bool RightAxis);

internal sealed record BookmarkChartRequest(
    string SheetName,
    string Title,
    int FirstDataRow,
    int LastDataRow,
    int BookmarkRow,
    int CategoryColumn,
    int AnchorColumn,
    IReadOnlyList<BookmarkChartSeries> Series);

/// <summary>
/// Adds a line chart beside each bookmark table. ClosedXML writes the
/// values, and the chart is attached to those cells afterwards.
/// </summary>
internal static class BookmarkWorkbookCharts
{
    public static void Add(Stream workbook, IReadOnlyList<BookmarkChartRequest> charts)
    {
        if (charts.Count == 0)
            return;

        workbook.Position = 0;
        using var document = SpreadsheetDocument.Open(workbook, true);
        var workbookPart = document.WorkbookPart
            ?? throw new InvalidOperationException("Workbook is missing its package part.");

        foreach (var chart in charts)
        {
            if (chart.Series.Count == 0 || chart.LastDataRow < chart.FirstDataRow)
                continue;

            var sheet = workbookPart.Workbook.Descendants<Sheet>()
                .FirstOrDefault(item => item.Name == chart.SheetName);
            if (sheet?.Id is null)
                continue;

            var worksheetPart = (WorksheetPart)workbookPart.GetPartById(sheet.Id!);
            AddChart(worksheetPart, chart);
        }

        workbookPart.Workbook.Save();
    }

    private static void AddChart(WorksheetPart worksheetPart, BookmarkChartRequest chart)
    {
        var drawingsPart = worksheetPart.AddNewPart<DrawingsPart>();
        var chartPart = drawingsPart.AddNewPart<ChartPart>();
        chartPart.ChartSpace = BuildChartSpace(chart);
        chartPart.ChartSpace.Save();

        var anchor = new Xdr.TwoCellAnchor { EditAs = Xdr.EditAsValues.OneCell };
        anchor.Append(Marker<Xdr.FromMarker>(chart.AnchorColumn, 0));
        anchor.Append(Marker<Xdr.ToMarker>(chart.AnchorColumn + 10, 16));
        anchor.Append(GraphicFrame(drawingsPart.GetIdOfPart(chartPart)));
        anchor.Append(new Xdr.ClientData());

        drawingsPart.WorksheetDrawing = new Xdr.WorksheetDrawing(anchor);
        drawingsPart.WorksheetDrawing.Save();

        var drawing = new Drawing { Id = worksheetPart.GetIdOfPart(drawingsPart) };
        var worksheet = worksheetPart.Worksheet;
        var tableParts = worksheet.GetFirstChild<TableParts>();
        if (tableParts is not null)
            worksheet.InsertBefore(drawing, tableParts);
        else
            worksheet.Append(drawing);

        worksheet.Save();
    }

    private static OpenXmlElement Marker<T>(int column, int row)
        where T : OpenXmlCompositeElement, new()
    {
        var marker = new T();
        marker.Append(new Xdr.ColumnId(column.ToString(CultureInfo.InvariantCulture)));
        marker.Append(new Xdr.ColumnOffset("0"));
        marker.Append(new Xdr.RowId(row.ToString(CultureInfo.InvariantCulture)));
        marker.Append(new Xdr.RowOffset("0"));
        return marker;
    }

    private static Xdr.GraphicFrame GraphicFrame(string chartPartId)
    {
        var frame = new Xdr.GraphicFrame { Macro = "" };
        var properties = new Xdr.NonVisualGraphicFrameProperties();
        properties.Append(new Xdr.NonVisualDrawingProperties
        {
            Id = 2U,
            Name = "Bookmark chart",
        });
        properties.Append(new Xdr.NonVisualGraphicFrameDrawingProperties());
        frame.Append(properties);

        var transform = new Xdr.Transform();
        transform.Append(new A.Offset { X = 0L, Y = 0L });
        transform.Append(new A.Extents { Cx = 0L, Cy = 0L });
        frame.Append(transform);

        var data = new A.GraphicData
        {
            Uri = "http://schemas.openxmlformats.org/drawingml/2006/chart",
        };
        data.Append(new C.ChartReference { Id = chartPartId });
        frame.Append(new A.Graphic(data));
        return frame;
    }

    private static C.ChartSpace BuildChartSpace(BookmarkChartRequest chart)
    {
        var plot = new C.PlotArea(new C.Layout());
        var left = chart.Series.Where(series => !series.RightAxis).ToArray();
        var right = chart.Series.Where(series => series.RightAxis).ToArray();
        if (left.Length == 0)
        {
            left = right;
            right = [];
        }

        var nextIndex = 0u;
        plot.Append(LineChart(chart, left, categoryAxisId: 1U, valueAxisId: 2U, ref nextIndex));
        if (right.Length > 0)
            plot.Append(LineChart(chart, right, categoryAxisId: 3U, valueAxisId: 4U, ref nextIndex));

        plot.Append(CategoryAxis(1U, 2U, delete: false, right: false));
        plot.Append(ValueAxis(2U, 1U, right: false));
        if (right.Length > 0)
        {
            plot.Append(CategoryAxis(3U, 4U, delete: true, right: true));
            plot.Append(ValueAxis(4U, 3U, right: true));
        }

        var chartElement = new C.Chart();
        chartElement.Append(Title(chart.Title));
        chartElement.Append(plot);
        chartElement.Append(new C.Legend(new C.LegendPosition { Val = C.LegendPositionValues.Bottom }));
        chartElement.Append(new C.PlotVisibleOnly { Val = true });
        chartElement.Append(new C.DisplayBlanksAs { Val = C.DisplayBlanksAsValues.Gap });

        return new C.ChartSpace(new C.RoundedCorners { Val = false }, chartElement);
    }

    private static C.LineChart LineChart(
        BookmarkChartRequest chart,
        IReadOnlyList<BookmarkChartSeries> series,
        uint categoryAxisId,
        uint valueAxisId,
        ref uint nextIndex)
    {
        var line = new C.LineChart(
            new C.Grouping { Val = C.GroupingValues.Standard },
            new C.VaryColors { Val = false });

        foreach (var item in series)
        {
            var index = nextIndex++;
            var point = chart.BookmarkRow - chart.FirstDataRow;
            var ser = new C.LineChartSeries(
                new C.Index { Val = index },
                new C.Order { Val = index },
                new C.SeriesText(new C.NumericValue(item.Name)),
                new C.Marker(new C.Symbol { Val = C.MarkerStyleValues.None }));
            if (point >= 0)
            {
                ser.Append(new C.DataPoint(
                    new C.Index { Val = (uint)point },
                    new C.Marker(
                        new C.Symbol { Val = C.MarkerStyleValues.Circle },
                        new C.Size { Val = 7 })));
            }

            ser.Append(new C.CategoryAxisData(NumericReference(
                chart.SheetName,
                chart.CategoryColumn,
                chart.FirstDataRow,
                chart.LastDataRow)));
            ser.Append(new C.Values(NumericReference(
                chart.SheetName,
                item.Column,
                chart.FirstDataRow,
                chart.LastDataRow)));
            line.Append(ser);
        }

        line.Append(new C.AxisId { Val = categoryAxisId });
        line.Append(new C.AxisId { Val = valueAxisId });
        return line;
    }

    private static C.CategoryAxis CategoryAxis(uint id, uint crosses, bool delete, bool right)
    {
        var axis = new C.CategoryAxis(
            new C.AxisId { Val = id },
            new C.Scaling(new C.Orientation { Val = C.OrientationValues.MinMax }),
            new C.Delete { Val = delete },
            new C.AxisPosition { Val = C.AxisPositionValues.Bottom },
            new C.MajorTickMark { Val = C.TickMarkValues.Outside },
            new C.MinorTickMark { Val = C.TickMarkValues.None },
            new C.TickLabelPosition { Val = C.TickLabelPositionValues.NextTo },
            new C.CrossingAxis { Val = crosses },
            new C.Crosses { Val = right ? C.CrossesValues.Maximum : C.CrossesValues.AutoZero },
            new C.AutoLabeled { Val = true },
            new C.LabelAlignment { Val = C.LabelAlignmentValues.Center },
            new C.LabelOffset { Val = 100 });
        return axis;
    }

    private static C.ValueAxis ValueAxis(uint id, uint crosses, bool right)
    {
        return new C.ValueAxis(
            new C.AxisId { Val = id },
            new C.Scaling(new C.Orientation { Val = C.OrientationValues.MinMax }),
            new C.Delete { Val = false },
            new C.AxisPosition { Val = right ? C.AxisPositionValues.Right : C.AxisPositionValues.Left },
            new C.MajorGridlines(),
            new C.MajorTickMark { Val = C.TickMarkValues.Outside },
            new C.MinorTickMark { Val = C.TickMarkValues.None },
            new C.TickLabelPosition { Val = C.TickLabelPositionValues.NextTo },
            new C.CrossingAxis { Val = crosses },
            new C.Crosses { Val = right ? C.CrossesValues.Maximum : C.CrossesValues.AutoZero },
            new C.CrossBetween { Val = C.CrossBetweenValues.Between });
    }

    private static C.Title Title(string text)
    {
        var run = new A.Run();
        run.Append(new A.RunProperties { Language = "en-US" });
        run.Append(new A.Text(text));

        var paragraph = new A.Paragraph();
        paragraph.Append(new A.ParagraphProperties(new A.DefaultRunProperties()));
        paragraph.Append(run);

        var chartText = new C.RichText();
        chartText.Append(new A.BodyProperties());
        chartText.Append(new A.ListStyle());
        chartText.Append(paragraph);

        return new C.Title(
            new C.ChartText(chartText),
            new C.Overlay { Val = false });
    }

    private static C.NumberReference NumericReference(
        string sheetName,
        int column,
        int firstRow,
        int lastRow)
    {
        var reference = new C.NumberReference();
        reference.Append(new C.Formula(RangeFormula(sheetName, column, firstRow, lastRow)));
        return reference;
    }

    private static string RangeFormula(string sheetName, int column, int firstRow, int lastRow)
    {
        var escaped = sheetName.Replace("'", "''", StringComparison.Ordinal);
        var letter = ColumnName(column);
        return $"'{escaped}'!${letter}${firstRow.ToString(CultureInfo.InvariantCulture)}:${letter}${lastRow.ToString(CultureInfo.InvariantCulture)}";
    }

    private static string ColumnName(int column)
    {
        var name = "";
        var value = column;
        while (value > 0)
        {
            value--;
            name = (char)('A' + (value % 26)) + name;
            value /= 26;
        }

        return name;
    }
}
