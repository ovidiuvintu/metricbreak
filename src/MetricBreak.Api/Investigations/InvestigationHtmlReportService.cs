using System.Globalization;
using System.Net;
using System.Text;
using MetricBreak.Api.Analysis;
using MetricBreak.Api.Recordings;
using MetricBreak.Api.Sessions;
using MetricBreak.Api.Workspaces;
using MetricBreak.Domain.Breakpoints;
using static MetricBreak.Api.Investigations.InvestigationExportData;

namespace MetricBreak.Api.Investigations;

public sealed class InvestigationHtmlReportService(
    InvestigationExportData data,
    RecordingSampleWindowService samples)
{
    private static readonly string[] _colors =
        ["#1352b8", "#a13d15", "#00736a", "#7144a9", "#ad215f", "#535a67"];

    public bool TryBuild(
        Guid? projectId,
        Guid investigationId,
        out InvestigationHtmlReportFile? file,
        out ProjectStoreError? error)
    {
        file = null;
        if (!data.TryLoad(projectId, investigationId, out var investigation, out error) || investigation is null ||
            !data.TryResolveRecording(investigation, out var recordingId, out var sampleCount, out error))
            return false;

        var title = TextOr(investigation.Metadata?.Name, investigation.Recording.RecordingName);
        var html = new StringBuilder();
        html.Append("""
            <!doctype html>
            <html lang="en"><head><meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
            """);
        Element(html, "title", title);
        html.Append("""
            <style>
            body{font:16px/1.55 system-ui,sans-serif;color:#182331;background:#fff;margin:0}
            main{max-width:60rem;margin:auto;padding:clamp(1rem,4vw,3rem)}
            header,section{margin-bottom:2rem} h1,h2,h3{line-height:1.2;margin:0 0 .6rem}
            header{border-bottom:2px solid #1b405f;padding-bottom:1rem}
            .meta{color:#485568}.note{white-space:pre-wrap;overflow-wrap:anywhere}
            figure{margin:1rem 0} svg{display:block;width:100%;height:auto;background:#fafbfd;border:1px solid #d4dce5}
            ul{padding-left:1.5rem} figcaption{font-size:.9rem}
            @media print{figure{break-inside:avoid}main{padding:0}}
            </style></head><body><main><header>
            """);
        Element(html, "h1", title);
        Element(html, "p", $"Recording: {investigation.Recording.RecordingName} · {sampleCount.ToString("N0", CultureInfo.InvariantCulture)} samples");
        html.Append("</header><section><h2>Investigation notes</h2><p class=\"note\">");
        html.Append(WebUtility.HtmlEncode(TextOr(investigation.Metadata?.Description, "No investigation notes were saved.")));
        html.Append("</p></section>");

        var bookmarks = InvestigationBookmarkMutations.Sort(investigation.Bookmarks!);
        var hit = investigation.Session.BreakpointHit;
        var focus = hit?.SequenceNumber ?? investigation.Session.SequenceNumber;
        var focusBookmark = bookmarks.FirstOrDefault(bookmark =>
            bookmark.SampleSequence == focus &&
            bookmark.Chart is { } view &&
            TryResolveWindow(focus, view, sampleCount, out var start, out var count) &&
            focus >= start && focus - start < count);
        html.Append("<section>");
        Element(html, "h2", hit is null ? "Replay position" : "Breakpoint hit");
        if (hit is not null)
        {
            if (!string.IsNullOrWhiteSpace(hit.Label))
                Element(html, "p", hit.Label);

            var rule = hit.BreakpointId is Guid id
                ? investigation.Breakpoints.FirstOrDefault(breakpoint => breakpoint.BreakpointId == id)
                : null;
            WriteBreakpointDefinition(html, rule);
        }

        if (!TryWriteEvidence(html, investigation, recordingId, sampleCount, focus, focusBookmark?.Chart, includeSampleSummary: true, out error))
            return false;

        html.Append("</section>");
        if (bookmarks.Count > 0)
        {
            html.Append("<section><h2>Bookmarks</h2>");
            foreach (var bookmark in bookmarks)
            {
                html.Append("<article>");
                Element(html, "h3", TextOr(bookmark.Title, $"Sample {bookmark.SampleSequence}"));
                Element(html, "p", $"Sample {bookmark.SampleSequence} · {FormatTime(bookmark.TimestampNanoseconds)}");
                if (!string.IsNullOrWhiteSpace(bookmark.Annotation))
                {
                    html.Append("<p class=\"note\">").Append(WebUtility.HtmlEncode(bookmark.Annotation)).Append("</p>");
                }

                if (bookmark.BookmarkId != focusBookmark?.BookmarkId &&
                    !TryWriteEvidence(html, investigation, recordingId, sampleCount, bookmark.SampleSequence, bookmark.Chart, includeSampleSummary: false, out error))
                    return false;

                html.Append("</article>");
            }
            html.Append("</section>");
        }

        html.Append("</main></body></html>");
        file = new InvestigationHtmlReportFile(Encoding.UTF8.GetBytes(html.ToString()), $"{ExportFileStem(investigation)}.html");
        return true;
    }

    private static void WriteBreakpointDefinition(StringBuilder html, BreakpointExportSnapshot? rule)
    {
        if (rule is null)
        {
            Element(html, "p", "Saved breakpoint definition unavailable.");
            return;
        }

        Element(html, "h3", "Saved breakpoint definition");
        Element(html, "p", rule.IsEnabled ? "Enabled when saved" : "Disabled when saved");
        if (rule.Conditions is { Count: > 0 } clauses)
        {
            var logic = rule.Operator.ToUpperInvariant();
            Element(html, "p", $"Composite {logic}");
            html.Append("<ol>");
            foreach (var clause in clauses)
                Element(html, "li", DescribeCondition(clause.ChannelName, clause.Operator, clause.Threshold, clause.Value, clause.Stateful));
            html.Append("</ol>");
            return;
        }

        Element(html, "p", DescribeCondition(rule.ChannelName, rule.Operator, rule.Threshold, rule.Value, rule.Stateful));
    }

    private static string DescribeCondition(
        string channel, string op, double threshold, string? value, StatefulBreakpointOptions? stateful)
    {
        static string Exact(double number) => number.ToString("R", CultureInfo.InvariantCulture);

        var scope = TextOr(channel, "Recording");
        switch (op)
        {
            case FrozenRowBreakpoint.OperatorName:
                return $"Frozen Row: all channels unchanged for more than {Exact(threshold)} seconds";
            case MissingDataBreakpoint.OperatorName:
                return string.IsNullOrWhiteSpace(channel)
                    ? $"Recording timestamp gap longer than {Exact(threshold)} seconds"
                    : $"{scope} missing for more than {Exact(threshold)} seconds";
            case TimelineBreakpoint.EventOperatorName:
                return $"Event: {TextOr(value, "Any")}";
            case TimelineBreakpoint.StageOperatorName:
                return $"Stage: {TextOr(value, "Any")}";
        }

        var mode = stateful?.Kind ?? StatefulConditionKind.None;
        var comparison = Enum.TryParse<ComparisonOperator>(op, ignoreCase: true, out var parsed)
            ? BreakpointDescription.Symbol(parsed)
            : op;
        var operand = parsed == ComparisonOperator.Changed ? "" : $" {value ?? Exact(threshold)}";
        var description = mode switch
        {
            StatefulConditionKind.RateOfChange =>
                $"{scope} {(stateful!.UseAbsoluteRate ? "absolute" : "signed")} rate of change {comparison}{operand} per second",
            StatefulConditionKind.Flatline => $"{scope} flatline",
            _ => $"{scope} {comparison}{operand}",
        };
        var settings = new List<string>();
        if (stateful?.MinHoldSeconds is double seconds)
            settings.Add($"Minimum hold: {Exact(seconds)} seconds");
        if (stateful?.MinHoldSamples is int samples)
            settings.Add($"Minimum hold samples: {samples.ToString(CultureInfo.InvariantCulture)}");
        if (mode == StatefulConditionKind.RateOfChange)
            settings.Add($"Lookback samples: {stateful!.LookbackSamples.ToString(CultureInfo.InvariantCulture)}");
        if (mode == StatefulConditionKind.Flatline)
        {
            settings.Add($"Tolerance: {Exact(stateful!.FlatlineTolerance)}");
            settings.Add($"Minimum window samples: {stateful.MinWindowSamples.ToString(CultureInfo.InvariantCulture)}");
            settings.Add($"Ignore zero values: {(stateful.IgnoreZeroValues ? "Yes" : "No")}");
        }

        return settings.Count == 0 ? description : $"{description} ({string.Join(" · ", settings)})";
    }

    private bool TryWriteEvidence(
        StringBuilder html,
        ExportedInvestigation investigation,
        Guid recordingId,
        long sampleCount,
        long sequence,
        BookmarkChartSnapshot? chart,
        bool includeSampleSummary,
        out ProjectStoreError? error)
    {
        if (!TryResolveWindow(sequence, chart, sampleCount, out var start, out var count) ||
            !samples.TryRead(recordingId, start, count, out var window, out _, out _) ||
            window is null)
        {
            error = new ProjectStoreError("SampleReadFailed", "Unable to read the investigation samples.");
            return false;
        }

        if (includeSampleSummary)
        {
            var focus = window.Samples.FirstOrDefault(sample => sample.Sequence == sequence);
            Element(html, "p", focus is null
                ? $"Sample {sequence}"
                : $"Sample {sequence} · {FormatSampleTime(focus.TimestampNanoseconds)}");
        }

        var rightAxisNames = chart?.RightAxisNames ?? investigation.UiState?.RightAxisChannelNames ?? [];
        var series = new List<ReportSeries>();
        foreach (var column in ResolveColumns(chart, investigation, window.Channels))
        {
            if (column.ChannelId is not Guid channelId)
                continue;

            var values = window.Samples
                .Select(sample => sample.Channels.TryGetValue(channelId, out var value) &&
                    value is double numeric && double.IsFinite(numeric) ? numeric : (double?)null)
                .ToArray();
            if (values.Any(value => value.HasValue))
                series.Add(new ReportSeries(column.Header, values, rightAxisNames.Contains(column.Name, StringComparer.OrdinalIgnoreCase)));
        }

        if (series.Count == 0)
            Element(html, "p", "No numeric values are available for a chart in this window.");
        else
            WriteChart(html, window.Samples, series, sequence, window.Discontinuities);

        error = null;
        return true;
    }

    private static void WriteChart(
        StringBuilder html,
        IReadOnlyList<SampleRangeItemResponse> samples,
        IReadOnlyList<ReportSeries> series,
        long focusSequence,
        IReadOnlyList<RecordingDiscontinuityResponse> discontinuities)
    {
        var boundaries = discontinuities.Select(gap => gap.NextSequence).ToHashSet();
        const int left = 72, right = 828, top = 22, bottom = 270;
        var first = samples[0].Sequence;
        var last = samples[^1].Sequence;
        double X(long sequence) => first == last
            ? (left + right) / 2d
            : left + (right - left) * (sequence - first) / (double)(last - first);

        var leftRange = AxisRange(series.Where(item => !item.RightAxis));
        var rightRange = AxisRange(series.Where(item => item.RightAxis));
        html.Append("""
            <figure><svg viewBox="0 0 900 310" role="img" aria-label="Recorded values by sample">
            <path d="M72 22V270H828V22 M72 146H828 M72 22H828" fill="none" stroke="#c7d1dc"/>
            """);
        if (leftRange is { } l)
        {
            WriteLabel(html, left - 6, top + 4, "end", Number(l.Max));
            WriteLabel(html, left - 6, bottom, "end", Number(l.Min));
        }
        if (rightRange is { } r)
        {
            WriteLabel(html, right + 6, top + 4, "start", Number(r.Max));
            WriteLabel(html, right + 6, bottom, "start", Number(r.Min));
        }
        WriteLabel(html, (int)X(first), bottom + 22, "middle", first.ToString(CultureInfo.InvariantCulture));
        if (last != first)
            WriteLabel(html, (int)X(last), bottom + 22, "middle", last.ToString(CultureInfo.InvariantCulture));

        var focusIndex = -1;
        if (focusSequence >= first && focusSequence <= last)
        {
            for (var index = 0; index < samples.Count; index++)
                if (samples[index].Sequence == focusSequence)
                {
                    focusIndex = index;
                    break;
                }

            var x = Coordinate(X(focusSequence));
            html.Append($"""<path d="M{x} {top}V{bottom}" stroke="#754600" stroke-dasharray="5 4" />""");
        }

        for (var index = 0; index < series.Count; index++)
        {
            var item = series[index];
            var (min, max) = (item.RightAxis ? rightRange : leftRange)!.Value;
            var scale = Math.Max(Math.Abs(min), Math.Abs(max));
            var span = scale == 0 ? 0 : max / scale - min / scale;
            var color = _colors[index % _colors.Length];
            var path = new StringBuilder();
            var previousPresent = false;
            for (var point = 0; point < item.Values.Length; point++)
            {
                if (boundaries.Contains(samples[point].Sequence))
                    previousPresent = false;
                if (item.Values[point] is not double value)
                {
                    previousPresent = false;
                    continue;
                }

                var y = span == 0 ? (top + bottom) / 2d : bottom - (bottom - top) * ((value / scale - min / scale) / span);
                var x = Coordinate(X(samples[point].Sequence));
                var position = Coordinate(y);
                path.Append(previousPresent ? 'L' : 'M').Append(x).Append(' ').Append(position);
                if (!previousPresent && (point + 1 == item.Values.Length || !item.Values[point + 1].HasValue || boundaries.Contains(samples[point + 1].Sequence)))
                    html.Append($"""<circle cx="{x}" cy="{position}" r="3" fill="{color}" />""");

                previousPresent = true;
            }
            var dash = item.RightAxis ? """ stroke-dasharray="6 3" """ : "";
            html.Append($"""<path d="{path}" fill="none" stroke="{color}" stroke-width="2"{dash}/>""");
        }

        html.Append("</svg><figcaption>Sample sequence. The vertical dashed marker shows the highlighted sample when it is inside the chart window.<ul>");
        for (var index = 0; index < series.Count; index++)
        {
            var item = series[index];
            html.Append($"""<li style="color:{_colors[index % _colors.Length]}">""");
            html.Append(WebUtility.HtmlEncode(item.Label)).Append(item.RightAxis ? " · right axis" : " · left axis");
            if (focusIndex >= 0 && item.Values[focusIndex] is double focusValue)
                html.Append(" · value at marker: ").Append(Number(focusValue));
            html.Append("</li>");
        }
        html.Append("</ul></figcaption></figure>");
    }

    private static (double Min, double Max)? AxisRange(IEnumerable<ReportSeries> series)
    {
        var min = double.PositiveInfinity;
        var max = double.NegativeInfinity;
        foreach (var item in series)
        {
            foreach (var value in item.Values)
            {
                if (value is double number)
                {
                    min = Math.Min(min, number);
                    max = Math.Max(max, number);
                }
            }
        }
        return double.IsFinite(min) ? (min, max) : null;
    }

    private static void WriteLabel(StringBuilder html, int x, int y, string anchor, string value)
    {
        html.Append($"""<text x="{x}" y="{y}" text-anchor="{anchor}" fill="#374557" font-size="12">""");
        html.Append(WebUtility.HtmlEncode(value)).Append("</text>");
    }

    private static void Element(StringBuilder html, string tag, string value) =>
        html.Append('<').Append(tag).Append('>').Append(WebUtility.HtmlEncode(value)).Append("</").Append(tag).Append('>');

    private static string TextOr(string? value, string fallback) => string.IsNullOrWhiteSpace(value) ? fallback : value;
    private static string Number(double value) => value.ToString("G5", CultureInfo.InvariantCulture);
    private static string Coordinate(double value) => value.ToString("0.##", CultureInfo.InvariantCulture);

    private sealed record ReportSeries(string Label, double?[] Values, bool RightAxis);
}

public sealed record InvestigationHtmlReportFile(byte[] Content, string FileName);
