using System.Globalization;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;
using A = DocumentFormat.OpenXml.Drawing;
using C = DocumentFormat.OpenXml.Drawing.Charts;
using Xdr = DocumentFormat.OpenXml.Drawing.Spreadsheet;

namespace MetricBreak.Api.Investigations;

internal sealed record BookmarkChartSeries(string Name, int Column, bool RightAxis, string? Unit = null);

internal sealed record BookmarkChartRequest(
    string SheetName,
    string Title,
    int FirstDataRow,
    int LastDataRow,
    int BookmarkRow,
    int CategoryColumn,
    int AnchorColumn,
    IReadOnlyList<BookmarkChartSeries> Series,
    long FirstSequence,
    long LastSequence);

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

        var topRow = Math.Max(0, chart.FirstDataRow - 1);
        var anchor = new Xdr.TwoCellAnchor { EditAs = Xdr.EditAsValues.OneCell };
        anchor.Append(Marker<Xdr.FromMarker>(chart.AnchorColumn, topRow));
        anchor.Append(Marker<Xdr.ToMarker>(chart.AnchorColumn + 14, topRow + 26));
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
        var plot = new C.PlotArea(PlotLayout());
        var left = chart.Series.Where(series => !series.RightAxis).ToArray();
        var right = chart.Series.Where(series => series.RightAxis).ToArray();
        if (left.Length == 0)
        {
            left = right;
            right = [];
        }

        var nextIndex = 0u;
        plot.Append(ScatterChart(chart, left, xAxisId: 1U, yAxisId: 2U, ref nextIndex));
        if (right.Length > 0)
            plot.Append(ScatterChart(chart, right, xAxisId: 1U, yAxisId: 4U, ref nextIndex));

        plot.Append(HorizontalAxis(1U, 2U, chart.FirstSequence, chart.LastSequence));
        plot.Append(ValueAxis(2U, 1U, right: false, AxisTitle(left)));
        if (right.Length > 0)
            plot.Append(ValueAxis(4U, 1U, right: true, AxisTitle(right)));

        var chartElement = new C.Chart();
        chartElement.Append(Title(chart.Title));
        chartElement.Append(plot);
        var legend = new C.Legend(
            new C.LegendPosition { Val = C.LegendPositionValues.Bottom },
            new C.Overlay { Val = false });
        chartElement.Append(legend);
        chartElement.Append(new C.PlotVisibleOnly { Val = true });
        chartElement.Append(new C.DisplayBlanksAs { Val = C.DisplayBlanksAsValues.Gap });

        return new C.ChartSpace(new C.RoundedCorners { Val = false }, chartElement);
    }

    private static C.ScatterChart ScatterChart(
        BookmarkChartRequest chart,
        IReadOnlyList<BookmarkChartSeries> series,
        uint xAxisId,
        uint yAxisId,
        ref uint nextIndex)
    {
        var plot = new C.ScatterChart(
            new C.ScatterStyle { Val = C.ScatterStyleValues.Line },
            new C.VaryColors { Val = false });

        foreach (var item in series)
        {
            var index = nextIndex++;
            var point = chart.BookmarkRow - chart.FirstDataRow;
            var ser = new C.ScatterChartSeries(
                new C.Index { Val = index },
                new C.Order { Val = index },
                new C.SeriesText(new C.NumericValue(WorkbookText.XmlSafe(item.Name))),
                new C.Marker(new C.Symbol { Val = C.MarkerStyleValues.None }));
            if (point >= 0)
            {
                ser.Append(new C.DataPoint(
                    new C.Index { Val = (uint)point },
                    new C.Marker(
                        new C.Symbol { Val = C.MarkerStyleValues.Circle },
                        new C.Size { Val = 7 })));
            }

            var xValues = new C.XValues();
            xValues.Append(NumericReference(
                chart.SheetName,
                chart.CategoryColumn,
                chart.FirstDataRow,
                chart.LastDataRow));
            var yValues = new C.YValues();
            yValues.Append(NumericReference(
                chart.SheetName,
                item.Column,
                chart.FirstDataRow,
                chart.LastDataRow));
            ser.Append(xValues);
            ser.Append(yValues);
            plot.Append(ser);
        }

        plot.Append(new C.AxisId { Val = xAxisId });
        plot.Append(new C.AxisId { Val = yAxisId });
        return plot;
    }

    private static C.Layout PlotLayout()
    {
        var manual = new C.ManualLayout(
            new C.LayoutTarget { Val = C.LayoutTargetValues.Inner },
            new C.LeftMode { Val = C.LayoutModeValues.Edge },
            new C.TopMode { Val = C.LayoutModeValues.Edge },
            new C.WidthMode { Val = C.LayoutModeValues.Edge },
            new C.HeightMode { Val = C.LayoutModeValues.Edge },
            new C.Left { Val = 0.10 },
            new C.Top { Val = 0.12 },
            new C.Width { Val = 0.80 },
            new C.Height { Val = 0.60 });
        return new C.Layout(manual);
    }

    private static C.ValueAxis HorizontalAxis(uint id, uint crosses, long firstSequence, long lastSequence)
    {
        var step = NiceStep(lastSequence - firstSequence);
        var axisMin = Math.Floor(firstSequence / step) * step;
        var axisMax = Math.Max(axisMin + step, Math.Ceiling(lastSequence / step) * step);
        return new C.ValueAxis(
            new C.AxisId { Val = id },
            new C.Scaling(
                new C.Orientation { Val = C.OrientationValues.MinMax },
                new C.MaxAxisValue { Val = axisMax },
                new C.MinAxisValue { Val = axisMin }),
            new C.Delete { Val = false },
            new C.AxisPosition { Val = C.AxisPositionValues.Bottom },
            new C.NumberingFormat { FormatCode = "#,##0", SourceLinked = false },
            new C.MajorTickMark { Val = C.TickMarkValues.Outside },
            new C.MinorTickMark { Val = C.TickMarkValues.None },
            new C.TickLabelPosition { Val = C.TickLabelPositionValues.NextTo },
            new C.CrossingAxis { Val = crosses },
            new C.Crosses { Val = C.CrossesValues.Minimum },
            new C.CrossBetween { Val = C.CrossBetweenValues.Between },
            new C.MajorUnit { Val = step });
    }

    /// <summary>A 1-2-5 step so the sample axis lands on round numbers.</summary>
    private static double NiceStep(long span)
    {
        var rough = Math.Max(1d, span / 6d);
        var magnitude = Math.Pow(10, Math.Floor(Math.Log10(rough)));
        var residual = rough / magnitude;
        var nice = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10;
        return nice * magnitude;
    }

    private static string AxisTitle(IReadOnlyList<BookmarkChartSeries> series)
    {
        var units = series.Select(item => string.IsNullOrWhiteSpace(item.Unit) ? "Unit not declared" : item.Unit!)
            .Distinct(StringComparer.Ordinal).ToArray();
        return units.Length == 1 ? units[0] : "Multiple units (see legend)";
    }

    private static C.ValueAxis ValueAxis(uint id, uint crosses, bool right, string title)
    {
        var axis = new C.ValueAxis(
            new C.AxisId { Val = id },
            new C.Scaling(new C.Orientation { Val = C.OrientationValues.MinMax }),
            new C.Delete { Val = false },
            new C.AxisPosition { Val = right ? C.AxisPositionValues.Right : C.AxisPositionValues.Left });
        if (!right)
            axis.Append(new C.MajorGridlines());

        axis.Append(Title(title));
        axis.Append(
            new C.MajorTickMark { Val = C.TickMarkValues.Outside },
            new C.MinorTickMark { Val = C.TickMarkValues.None },
            new C.TickLabelPosition { Val = C.TickLabelPositionValues.NextTo },
            new C.CrossingAxis { Val = crosses },
            new C.Crosses { Val = right ? C.CrossesValues.Maximum : C.CrossesValues.AutoZero },
            new C.CrossBetween { Val = C.CrossBetweenValues.Between });
        return axis;
    }

    private static C.Title Title(string text)
    {
        var run = new A.Run();
        run.Append(new A.RunProperties { Language = "en-US" });
        run.Append(new A.Text(WorkbookText.XmlSafe(text)));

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
