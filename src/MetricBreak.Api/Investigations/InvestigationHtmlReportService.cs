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
            :root{--ink:#193247;--muted:#526b7c;--line:#dce5ea;--accent:#086b78}
            *{box-sizing:border-box}html{background:#e9eff2}
            body{font:14px/1.45 system-ui,sans-serif;color:var(--ink);margin:0}
            main{max-width:58rem;margin:1.5rem auto;padding:2rem 2.75rem;background:white;box-shadow:0 4px 24px #20384916}
            header,section{margin-bottom:1.4rem}h1,h2,h3{line-height:1.2;margin:0 0 .6rem}
            h1{font-size:1.9rem;letter-spacing:-.03em}h2{font-size:1.15rem}h3{font-size:1rem}
            p{margin:.35rem 0 .75rem}.brand{display:flex;justify-content:space-between;align-items:center;
            border-bottom:2px solid #183e55;padding-bottom:.65rem;margin-bottom:1rem;font-weight:700}
            .brand strong{font-size:1.2rem}.brand strong span{color:var(--accent)}
            .meta,small,figcaption{color:var(--muted);font-size:.82rem}
            .note{white-space:pre-wrap;overflow-wrap:anywhere}
            .finding{padding:.85rem 1rem;background:#fbf7ee;border-left:4px solid #a6631b;margin:1rem 0}
            .finding p:last-child{margin-bottom:0}
            .metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.6rem;margin:.8rem 0 1.2rem}
            .metric{border:1px solid var(--line);border-radius:5px;padding:.7rem .8rem;overflow-wrap:anywhere}
            .metric strong{display:block;font-size:1.5rem;line-height:1.2;font-variant-numeric:tabular-nums}
            .metric small{display:block;margin-top:.3rem}
            .audit-scorecard{border:1px solid var(--line);padding:1rem;border-radius:5px}
            .audit-verdict{font-weight:700;letter-spacing:.02em;padding:.65rem .8rem;border-left:4px solid #64748b;background:#f1f5f9;margin:.5rem 0}
            .audit-verdict.exception{border-color:#a6631b;background:#fff4e0;color:#783e05}
            .audit-verdict.observation{border-color:#176382;background:#eaf5fa;color:#134f65}
            .audit-scorecard .metric{padding:.55rem .65rem}
            .audit-scorecard .metric strong{font-size:1.05rem;line-height:1.3}
            .audit-scorecard .metric small{font-size:.78rem}
            .audit-scorecard .metric .metric-label{font-weight:700;color:var(--muted);font-size:.78rem;margin:0 0 .25rem}
            .audit-scorecard .metrics{gap:.45rem;margin:.7rem 0}
            .audit-identity{font-size:.84rem;margin:.5rem 0}
            .audit-ledger a{color:#086b78;text-decoration:underline}
            .audit-ledger td{font-size:.8rem}
            .audit-ledger td:first-child{width:1%}
            .audit-ledger td:nth-child(2){width:21%}
            .audit-ledger td:nth-child(4){white-space:normal}
            .rule{padding:.8rem 1rem;background:#f2f6f8;border:1px solid var(--line);border-radius:5px}
            .rule p:last-child{margin-bottom:0}
            figure{margin:.7rem 0 1rem;border:1px solid var(--line);padding:.6rem;border-radius:5px;break-inside:avoid}
            svg{display:block;width:100%;height:auto;background:white}
            figcaption{margin-top:.25rem;overflow-wrap:anywhere}
            .chart-key{display:flex;flex-wrap:wrap;gap:1rem;color:var(--muted);font-size:.8rem;margin:.4rem 0}
            .swatch{display:inline-block;width:.9rem;height:.65rem;border:1px solid #e5c48e;background:#fff0d9;margin-right:.3rem}
            table{width:100%;border-collapse:collapse;font-size:.84rem;overflow-wrap:anywhere}
            th,td{padding:.48rem .4rem;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
            th{background:#edf3f6;color:#526b7c;font-size:.76rem}
            td.num{text-align:right;font-variant-numeric:tabular-nums}tr.focus{background:#fff4e0}
            .table-scroll{overflow-x:auto}dl{display:grid;grid-template-columns:8rem minmax(0,1fr);gap:.35rem .65rem;font-size:.83rem}
            dt{font-weight:700;color:var(--muted)}dd{margin:0;overflow-wrap:anywhere}
            article{border-top:1px solid var(--line);padding:.8rem 0}
            footer{border-top:1px solid var(--line);padding-top:.75rem;font-size:.8rem;color:var(--muted)}
            ol,ul{padding-left:1.5rem}
            @page{size:auto;margin:12mm}
            @media print{html{background:white}body{font-size:11pt;print-color-adjust:exact;-webkit-print-color-adjust:exact}
            main{margin:0;padding:0;max-width:none;box-shadow:none}h1,h2,h3{break-after:avoid}
            tr,.metrics,.finding,.rule,.audit-verdict,.metric{break-inside:avoid}thead{display:table-header-group}.table-scroll{overflow:visible}
            .audit-scorecard{padding:0;border:0}.audit-scorecard .metrics{grid-template-columns:repeat(3,minmax(0,1fr))}
            .audit-scorecard .metric strong{font-size:10pt}.audit-scorecard .metric small,.audit-scorecard .metric .metric-label{font-size:8pt}
            .audit-ledger td,.audit-ledger th{font-size:8pt}.audit-ledger th{padding:.35rem .25rem}.audit-ledger td{padding:.35rem .25rem}
            #primary-evidence{break-before:page}}
            @media screen and (max-width:640px){main{margin:0;padding:1rem}.metrics{grid-template-columns:1fr}
            dl{grid-template-columns:1fr}.brand{gap:.5rem}}
            </style></head><body><main><header>
            <div class="brand"><strong>Metric<span>Break</span></strong><span class="meta">
            """);
        html.Append(InvestigationPresentation.Text(investigation, "Engineering investigation report", "Frac treatment investigation report"));
        html.Append("""
            </span></div>
            """);
        Element(html, "h1", title);
        Element(html, "p", $"{InvestigationPresentation.Text(investigation, "Recording", "Treatment")}: {investigation.Recording.RecordingName} · {sampleCount.ToString("N0", CultureInfo.InvariantCulture)} samples");
        html.Append("""<div class="meta">""");
        html.Append(WebUtility.HtmlEncode($"Source: {investigation.Recording.SourceName} · Saved investigation: {investigation.ExportedAtUtc.ToUniversalTime():O}"));
        html.Append("</div></header>");

        var bookmarks = InvestigationBookmarkMutations.Sort(investigation.Bookmarks!);
        var hit = investigation.Session.BreakpointHit;
        var focus = hit?.SequenceNumber ?? investigation.Session.SequenceNumber;
        var focusBookmark = bookmarks.FirstOrDefault(bookmark =>
            bookmark.SampleSequence == focus &&
            bookmark.Chart is { } view &&
            TryResolveWindow(focus, view, sampleCount, out var start, out var count) &&
            focus >= start && focus - start < count);
        var rule = hit?.BreakpointId is Guid id
            ? investigation.Breakpoints.FirstOrDefault(breakpoint => breakpoint.BreakpointId == id)
            : null;
        if (!TryReadEvidence(recordingId, sampleCount, focus, focusBookmark?.Chart, includeSampleSummary: true,
                out var primaryWindow, out error) || primaryWindow is null)
            return false;
        if (!samples.TryGetForAudit(recordingId, out var recording, out var auditError) ||
            recording is null || recording.Reader.SampleCount != sampleCount)
        {
            error = new ProjectStoreError("SampleReadFailed", auditError ?? "The archived recording sample count does not match the investigation.");
            return false;
        }

        var episode = InvestigationReportEpisode.Measure(rule, primaryWindow, focus);
        var primaryTitle = hit is null ? null : TextOr(hit.Label, rule is null ? "Saved breakpoint hit" :
            rule.Conditions is { Count: > 0 } ? $"Composite {rule.Operator.ToUpperInvariant()} breakpoint" :
            DescribeCondition(rule.ChannelName, rule.Operator, rule.Threshold, rule.Value, rule.Stateful, investigation));
        var summary = InvestigationAuditSummary.Build(investigation, recording, episode, primaryTitle);
        WriteExecutiveSummary(html, investigation, summary);

        html.Append("<section id=\"primary-evidence\">");
        Element(html, "h2", hit is null ? "Replay position" : "Breakpoint hit");
        if (hit is not null)
        {
            if (!string.IsNullOrWhiteSpace(hit.Label))
                Element(html, "p", hit.Label);

            html.Append("<div class=\"rule\">");
            WriteBreakpointDefinition(html, rule, investigation);
            html.Append("</div>");
        }

        WriteEvidence(html, investigation, sampleCount, focus, focusBookmark?.Chart, includeSampleSummary: true, primaryWindow, episode);

        html.Append("</section><section id=\"investigation-notes\"><h2>Investigation notes</h2><p class=\"note\">");
        html.Append(WebUtility.HtmlEncode(TextOr(investigation.Metadata?.Description, "No investigation notes were saved.")));
        html.Append("</p></section>");
        if (bookmarks.Count > 0)
        {
            html.Append("<section><h2>Bookmarks</h2>");
            foreach (var bookmark in bookmarks)
            {
                html.Append($"""<article id="bookmark-{bookmark.BookmarkId:N}">""");
                Element(html, "h3", TextOr(bookmark.Title, $"Sample {bookmark.SampleSequence}"));
                Element(html, "p", $"Sample {bookmark.SampleSequence} · {FormatTime(bookmark.TimestampNanoseconds)}");
                if (!string.IsNullOrWhiteSpace(bookmark.Annotation))
                {
                    html.Append("<p class=\"note\">").Append(WebUtility.HtmlEncode(bookmark.Annotation)).Append("</p>");
                }

                if (bookmark.BookmarkId == focusBookmark?.BookmarkId)
                    html.Append("""<p><a href="#primary-evidence">View the shared primary evidence window</a></p>""");
                else
                {
                    if (!TryReadEvidence(recordingId, sampleCount, bookmark.SampleSequence, bookmark.Chart, includeSampleSummary: false,
                            out var bookmarkWindow, out error) || bookmarkWindow is null)
                        return false;
                    WriteEvidence(html, investigation, sampleCount, bookmark.SampleSequence, bookmark.Chart, includeSampleSummary: false, bookmarkWindow, null);
                }

                html.Append("</article>");
            }
            html.Append("</section>");
        }

        html.Append("<section><h2>Reproduce in MetricBreak</h2>");
        Element(html, "p", "Open the same saved investigation with its original recording. Use the saved replay position or breakpoint definition and navigate to the numbered samples in the evidence table. Select the labeled channels and compare the recorded values with this report.");
        html.Append("</section>");
        WriteSource(html, investigation, sampleCount);
        html.Append("<footer>Retain the original recording and investigation JSON for reproducible replay. Recorded observations and statistical findings are evidence, not automatic root-cause diagnoses. To share a PDF, use your browser’s Print → Save as PDF.</footer></main></body></html>");
        file = new InvestigationHtmlReportFile(Encoding.UTF8.GetBytes(html.ToString()), $"{ExportFileStem(investigation)}.html");
        return true;
    }

    private static void WriteExecutiveSummary(
        StringBuilder html, ExportedInvestigation investigation, InvestigationAuditSummary summary)
    {
        html.Append("""<section class="audit-scorecard" aria-labelledby="audit-heading"><h2 id="audit-heading">Executive QA/QC scorecard</h2>""");
        var verdictClass = summary.HasHit ? "exception" : summary.Findings.Count > 0 ? "observation" : "neutral";
        html.Append($"""<div class="audit-verdict {verdictClass}">""")
            .Append(WebUtility.HtmlEncode(summary.Verdict)).Append("</div>");
        Element(html, "p", InvestigationPresentation.Text(investigation,
            "Scope: saved investigation only. No full-recording QA/QC or anomaly scan is performed by this export. Absence of a saved exception is not a pass or proof of compliance.",
            "Scope: saved investigation only. No full-treatment QA/QC or anomaly scan is performed by this export. Absence of a saved exception is not a pass or proof of compliance."));
        if (summary.Identity.Count > 0)
        {
            html.Append("""<dl class="audit-identity">""");
            foreach (var identity in summary.Identity)
            {
                Element(html, "dt", identity.Label);
                Element(html, "dd", identity.Value);
            }
            html.Append("</dl>");
        }
        html.Append("""<div class="metrics">""");
        foreach (var metric in summary.Metrics)
        {
            html.Append("""<div class="metric"><p class="metric-label">""")
                .Append(WebUtility.HtmlEncode(metric.Label)).Append("</p>");
            Element(html, "strong", metric.Value);
            Element(html, "small", metric.Detail);
            html.Append("</div>");
        }
        html.Append("</div><h3>Findings summary</h3>");
        if (summary.Findings.Count == 0)
            Element(html, "p", "No breakpoint hit or bookmark was saved in this investigation.");
        else
        {
            html.Append("""
                <div class="table-scroll"><table class="audit-ledger"><thead><tr>
                <th>Type</th><th>Sample / time</th><th>Rule or observation</th><th>Duration</th><th>Observed extreme</th><th>Engineer notes</th>
                </tr></thead><tbody>
                """);
            foreach (var finding in summary.Findings)
            {
                html.Append("<tr>");
                Element(html, "td", finding.Type);
                Element(html, "td", $"#{finding.Sequence} · {finding.Timestamp}");
                html.Append("<td><a href=\"#").Append(WebUtility.HtmlEncode(finding.EvidenceAnchor)).Append("\">")
                    .Append(WebUtility.HtmlEncode(finding.Title)).Append("</a></td>");
                Element(html, "td", finding.Duration);
                Element(html, "td", finding.Extreme);
                // The detailed evidence retains the entire note. Keep the ledger concise.
                var note = TextOr(finding.Notes, "—");
                Element(html, "td", note.Length > 180 ? note[..180] + "… (see details)" : note);
                html.Append("</tr>");
            }
            html.Append("</tbody></table></div>");
            Element(html, "p", "Ledger rows count saved observations, not distinct incidents. Bookmark notes are not automatic rule matches. Only a supported, fully bounded matching interval has a measured duration.");
        }
        html.Append("</section>");
    }

    private static void WriteBreakpointDefinition(StringBuilder html, BreakpointExportSnapshot? rule, ExportedInvestigation investigation)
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
                Element(html, "li", DescribeCondition(clause.ChannelName, clause.Operator, clause.Threshold, clause.Value, clause.Stateful, investigation));
            html.Append("</ol>");
            return;
        }

        Element(html, "p", DescribeCondition(rule.ChannelName, rule.Operator, rule.Threshold, rule.Value, rule.Stateful, investigation));
    }

    private static string DescribeCondition(
        string channel, string op, double threshold, string? value, StatefulBreakpointOptions? stateful, ExportedInvestigation investigation)
    {
        static string Exact(double number) => number.ToString("R", CultureInfo.InvariantCulture);

        var scope = TextOr(channel, InvestigationPresentation.Text(investigation, "Recording", "Treatment"));
        switch (op)
        {
            case FrozenRowBreakpoint.OperatorName:
                return $"Frozen Row: all channels unchanged for more than {Exact(threshold)} seconds";
            case MissingDataBreakpoint.OperatorName:
                return string.IsNullOrWhiteSpace(channel)
                    ? $"{InvestigationPresentation.Text(investigation, "Recording", "Treatment")} timestamp gap longer than {Exact(threshold)} seconds"
                    : $"{scope} missing for more than {Exact(threshold)} seconds";
            case TimelineBreakpoint.EventOperatorName:
                return $"Event: {TextOr(value, "Any")}";
            case TimelineBreakpoint.StageOperatorName:
                return $"{InvestigationPresentation.Text(investigation, "Stage", "Treatment stage")}: {TextOr(value, "Any")}";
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

    private bool TryReadEvidence(
        Guid recordingId,
        long sampleCount,
        long sequence,
        BookmarkChartSnapshot? chart,
        bool includeSampleSummary,
        out RecordingSampleWindowResponse? window,
        out ProjectStoreError? error)
    {
        window = null;
        if (!TryResolveWindow(sequence, chart, sampleCount, out var start, out var count))
        {
            error = new ProjectStoreError("SampleReadFailed", "Unable to read the investigation samples.");
            return false;
        }

        // Keep explicitly saved evidence windows. For a primary hit with no saved
        // window, provide enough post-hit context to see a typical recovery.
        if (includeSampleSummary && chart is null && sequence >= 0 && sequence < sampleCount)
        {
            start = sampleCount <= 250 ? 0 : Math.Max(0, sequence - 60);
            count = (int)Math.Min(sampleCount - start, sampleCount <= 250 ? sampleCount : sequence - start + 121);
        }

        if (!samples.TryRead(recordingId, start, count, out window, out _, out _) ||
            window is null || window.Samples.Count == 0)
        {
            error = new ProjectStoreError("SampleReadFailed", "Unable to read the investigation samples.");
            return false;
        }

        error = null;
        return true;
    }

    private static void WriteEvidence(
        StringBuilder html,
        ExportedInvestigation investigation,
        long sampleCount,
        long sequence,
        BookmarkChartSnapshot? chart,
        bool includeSampleSummary,
        RecordingSampleWindowResponse window,
        InvestigationReportEpisode? episode)
    {
        var focus = window.Samples.FirstOrDefault(sample => sample.Sequence == sequence);
        if (includeSampleSummary)
        {
            html.Append("<div class=\"finding\"><h3>Finding</h3>");
            Element(html, "p", focus is null
                ? $"Sample {sequence} (outside the evidence window)."
                : $"Sample {sequence} · {FormatSampleTime(focus.TimestampNanoseconds)}");
            if (episode is { } run)
            {
                var rows = window.Samples;
                var end = run.ClearIndex is int clear
                    ? $"First observed non-matching sample: {rows[clear].Sequence} · {FormatSampleTime(rows[clear].TimestampNanoseconds)}."
                    : "Recovery is not established by the included continuous samples.";
                Element(html, "p", $"Observed matching samples {rows[run.FirstIndex].Sequence} through {rows[run.LastIndex].Sequence}. {end}");
                if (run.Complete)
                    Element(html, "p", "Duration is measured from the first observed matching sample to the first continuous non-matching sample, without interpolation.");
                if (!run.Complete)
                    Element(html, "p", "The matching interval may be incomplete: a window edge, missing value or recording discontinuity prevents a complete duration from being established.");
            }
            else
            {
                Element(html, "p", "The saved replay position or breakpoint hit is shown without inferring a matching interval or a root cause.");
            }
            html.Append("</div>");
        }

        var rightAxisNames = chart?.RightAxisNames ?? investigation.UiState?.RightAxisChannelNames ?? [];
        var columns = ResolveColumns(chart, investigation, window.Channels).ToList();
        if (episode is { } observed && columns.All(column => column.ChannelId != observed.Channel.ChannelId))
            columns.Add(new SheetColumn(ColumnHeader(observed.Channel), observed.Channel.Name, observed.Channel.ChannelId));
        var series = new List<ReportSeries>();
        foreach (var column in columns)
        {
            if (column.ChannelId is not Guid channelId)
                continue;

            var values = window.Samples
                .Select(sample => sample.Channels.TryGetValue(channelId, out var value) &&
                    value is double numeric && double.IsFinite(numeric) &&
                    (!sample.TypedChannels.TryGetValue(channelId, out var typed) || typed.ValueType == "Numeric") ? numeric : (double?)null)
                .ToArray();
            if (values.Any(value => value.HasValue))
                series.Add(new ReportSeries(channelId, column.Header, values, rightAxisNames.Contains(column.Name, StringComparer.OrdinalIgnoreCase)));
        }

        if (includeSampleSummary)
        {
            html.Append("<div class=\"metrics\">");
            if (episode is { } run)
            {
                Metric(html, run.DurationSeconds is decimal seconds ? $"{seconds.ToString("0.#########", CultureInfo.InvariantCulture)} s" : "Not established",
                    "Matching interval duration");
                Metric(html, (run.LastIndex - run.FirstIndex + 1).ToString("N0", CultureInfo.InvariantCulture), "Observed matching samples");
                var below = run.Operator is ComparisonOperator.LessThan or ComparisonOperator.LessThanOrEqual;
                Metric(html, Exact(run.ExtremeValue), $"{(below ? "Minimum" : "Maximum")} · {ColumnHeader(run.Channel)}");
            }
            else
            {
                Metric(html, sequence.ToString(CultureInfo.InvariantCulture), "Highlighted sample");
                Metric(html, window.Samples.Count.ToString("N0", CultureInfo.InvariantCulture), "Evidence samples");
                Metric(html, series.Count.ToString(CultureInfo.InvariantCulture), "Numeric chart channels");
            }
            html.Append("</div><h3>Recorded evidence</h3>");
            Element(html, "p", $"Evidence window: samples {window.Samples[0].Sequence}–{window.Samples[^1].Sequence} of {sampleCount.ToString("N0", CultureInfo.InvariantCulture)}.");
            Element(html, "p", $"{FormatSampleTime(window.Samples[0].TimestampNanoseconds)} to {FormatSampleTime(window.Samples[^1].TimestampNanoseconds)} (source order).");
        }

        if (series.Count == 0)
            Element(html, "p", "No numeric values are available for a chart in this window.");
        else
            WriteChart(html, window.Samples, series, sequence, window.Discontinuities, episode);

        if (includeSampleSummary)
            WriteKeySamples(html, investigation, window, columns, sequence, episode);
    }

    private static void Metric(StringBuilder html, string value, string label)
    {
        html.Append("<div class=\"metric\">");
        Element(html, "strong", value);
        Element(html, "small", label);
        html.Append("</div>");
    }

    private static void WriteChart(
        StringBuilder html,
        IReadOnlyList<SampleRangeItemResponse> samples,
        IReadOnlyList<ReportSeries> series,
        long focusSequence,
        IReadOnlyList<RecordingDiscontinuityResponse> discontinuities,
        InvestigationReportEpisode? episode)
    {
        var boundaries = discontinuities.Select(gap => gap.NextSequence).ToHashSet();
        const int left = 104, right = 876, top = 12, bottom = 108;
        var first = samples[0].Sequence;
        var last = samples[^1].Sequence;
        double X(long sequence) => first == last
            ? (left + right) / 2d
            : left + (right - left) * (sequence - first) / (double)(last - first);

        var focusIndex = -1;
        for (var index = 0; index < samples.Count; index++)
            if (samples[index].Sequence == focusSequence) { focusIndex = index; break; }

        html.Append("<div class=\"chart-key\">");
        if (episode is not null)
            html.Append("<span><span class=\"swatch\"></span>Observed matching interval</span>");
        html.Append("<span>Dashed vertical line: highlighted sample</span></div>");
        for (var index = 0; index < series.Count; index++)
        {
            var item = series[index];
            var threshold = episode is { } matching && matching.Channel.ChannelId == item.ChannelId
                ? matching.Threshold : (double?)null;
            var min = item.Values.Min()!.Value;
            var max = item.Values.Max()!.Value;
            if (threshold is double limit)
            {
                min = Math.Min(min, limit);
                max = Math.Max(max, limit);
            }
            var scale = Math.Max(Math.Abs(min), Math.Abs(max));
            var span = scale == 0 ? 0 : max / scale - min / scale;
            double Y(double value) => span == 0 ? (top + bottom) / 2d :
                bottom - (bottom - top) * ((value / scale - min / scale) / span);
            var color = _colors[index % _colors.Length];

            html.Append("<figure>");
            Element(html, "h3", item.Label);
            html.Append("""<svg viewBox="0 0 900 145" role="img" aria-label="Recorded values by sample sequence">""");
            if (episode is { } run)
            {
                var from = X(samples[run.FirstIndex].Sequence);
                var to = X(samples[run.ClearIndex ?? run.LastIndex].Sequence);
                // A single matching sample without a known recovery is a point,
                // not an invented duration; render a small marker instead.
                if (to > from)
                    html.Append($"""<rect x="{Coordinate(from)}" y="{top}" width="{Coordinate(to - from)}" height="{bottom - top}" fill="#fff0d9"/>""");
                else
                    html.Append($"""<path d="M{Coordinate(from)} {top}V{bottom}" stroke="#a6631b" stroke-width="3"/>""");
            }

            html.Append($"""<path d="M{left} {top}V{bottom}H{right}V{top}H{left} M{left} {(top + bottom) / 2}H{right}" fill="none" stroke="#d9e1e6"/>""");
            // Sequence is the authoritative horizontal coordinate. The actual
            // timestamps are reported in the evidence table (including duplicates).
            var ticks = new[] { first, first + (last - first) / 2, last }.Distinct();
            foreach (var tick in ticks)
                WriteLabel(html, (int)X(tick), bottom + 20, tick == first ? "start" : tick == last ? "end" : "middle",
                    tick.ToString(CultureInfo.InvariantCulture));
            if (min == max)
                WriteLabel(html, left - 6, (top + bottom) / 2 + 4, "end", Number(min));
            else
            {
                WriteLabel(html, left - 6, top + 4, "end", Number(max));
                WriteLabel(html, left - 6, bottom, "end", Number(min));
            }

            if (threshold is double thresholdValue)
            {
                var y = Coordinate(Y(thresholdValue));
                html.Append($"""<path d="M{left} {y}H{right}" stroke="#a6631b" stroke-dasharray="4 3"/>""");
            }

            if (focusIndex >= 0)
            {
                var x = Coordinate(X(focusSequence));
                html.Append($"""<path d="M{x} {top}V{bottom}" stroke="#754600" stroke-dasharray="5 4" />""");
            }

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
                var x = Coordinate(X(samples[point].Sequence));
                var y = Coordinate(Y(value));
                path.Append(previousPresent ? 'L' : 'M').Append(x).Append(' ').Append(y);
                if (!previousPresent && (point + 1 == item.Values.Length || !item.Values[point + 1].HasValue || boundaries.Contains(samples[point + 1].Sequence)))
                    html.Append($"""<circle cx="{x}" cy="{y}" r="3" fill="{color}" />""");
                previousPresent = true;
            }
            html.Append($"""<path d="{path}" fill="none" stroke="{color}" stroke-width="2"/>""");
            if (focusIndex >= 0 && item.Values[focusIndex] is double focused)
                html.Append($"""<circle cx="{Coordinate(X(focusSequence))}" cy="{Coordinate(Y(focused))}" r="4" fill="{color}" stroke="white"/>""");

            html.Append("</svg><figcaption>");
            html.Append(WebUtility.HtmlEncode(item.Label)).Append(item.RightAxis ? " · right axis" : " · left axis")
                .Append(" in saved chart; independent scale in report");
            if (focusIndex >= 0 && item.Values[focusIndex] is double focusValue)
                html.Append(" · value at marker: ").Append(Exact(focusValue));
            if (threshold is double displayedThreshold)
                html.Append(" · dashed horizontal line: threshold ").Append(Exact(displayedThreshold));
            html.Append("</figcaption></figure>");
        }
        Element(html, "p", "Aligned by sample sequence; no resampling or values inserted. Traces break at missing values and recording discontinuities. The shaded span, when present, covers only the observed matching run.");
    }

    private static void WriteKeySamples(
        StringBuilder html,
        ExportedInvestigation investigation,
        RecordingSampleWindowResponse window,
        IReadOnlyList<SheetColumn> columns,
        long focus,
        InvestigationReportEpisode? episode)
    {
        const int maxRows = 60, maxColumns = 6;
        var rows = window.Samples;
        var labels = new SortedDictionary<long, List<string>>();
        var omitted = false;
        void Add(long sequence, string label)
        {
            if (sequence < rows[0].Sequence || sequence > rows[^1].Sequence)
                return;
            if (!labels.TryGetValue(sequence, out var existing))
            {
                if (labels.Count >= maxRows) { omitted = true; return; }
                labels[sequence] = existing = [];
            }
            if (existing.Count < 8) existing.Add(label);
            else omitted = true;
        }
        Add(focus, investigation.Session.BreakpointHit is null ? "Replay position" : "Saved breakpoint hit");
        if (episode is { } run)
        {
            if (run.StartKnown && run.FirstIndex > 0)
                Add(rows[run.FirstIndex - 1].Sequence, "Before matching run");
            // Keep supporting channel extrema inside the observed run. They
            // describe values only, not inferred symptoms or causal relationships.
            foreach (var column in columns.Where(column => column.ChannelId.HasValue &&
                column.ChannelId != run.Channel.ChannelId).Take(5))
            {
                var minimum = double.PositiveInfinity;
                var minimumIndex = -1;
                for (var index = run.FirstIndex; index <= run.LastIndex; index++)
                    if (rows[index].Channels.TryGetValue(column.ChannelId!.Value, out var value) &&
                        value is double numeric && double.IsFinite(numeric) && numeric < minimum)
                    {
                        minimum = numeric;
                        minimumIndex = index;
                    }
                if (minimumIndex >= 0)
                    Add(rows[minimumIndex].Sequence, $"Matching-run minimum: {column.Header}");
            }
            Add(rows[run.FirstIndex].Sequence, run.StartKnown ? "First matching sample" : "First observed matching sample");
            Add(rows[run.LastIndex].Sequence, "Last observed matching sample");
            if (run.ClearIndex is int clear)
                Add(rows[clear].Sequence, "First non-matching sample");
            Add(rows[run.ExtremeIndex].Sequence, $"Matching-run extreme: {run.Channel.Name}");
        }
        // Priority: hit and matching-run boundaries, then saved source events,
        // stages, bookmarks, and context boundaries. Output remains in sequence order.
        if (investigation.Timeline is { } timeline)
        {
            var sampleTimes = rows.ToDictionary(row => row.Sequence, row => row.TimestampNanoseconds);
            string TimelineTime(TimelineEntrySnapshot entry) =>
                sampleTimes.TryGetValue(entry.SampleSequence, out var timestamp) &&
                long.TryParse(timestamp, NumberStyles.Integer, CultureInfo.InvariantCulture, out var nanos) &&
                nanos == entry.TimestampNanoseconds ? "" : $" (source time: {FormatTime(entry.TimestampNanoseconds)})";
            foreach (var entry in timeline.Events.OrderBy(entry => entry.SampleSequence))
                Add(entry.SampleSequence, $"Event: {entry.Name}{TimelineTime(entry)}" + (string.IsNullOrWhiteSpace(entry.Description) ? "" : $" — {entry.Description}"));
            foreach (var entry in timeline.Stages.OrderBy(entry => entry.SampleSequence))
                Add(entry.SampleSequence, $"{InvestigationPresentation.Text(investigation, "Stage", "Treatment stage")}: {entry.Name}{TimelineTime(entry)}");
        }
        foreach (var bookmark in InvestigationBookmarkMutations.Sort(investigation.Bookmarks!))
            Add(bookmark.SampleSequence, $"Bookmark: {TextOr(bookmark.Title, $"Sample {bookmark.SampleSequence}")}");
        foreach (var boundary in window.Discontinuities)
            Add(boundary.NextSequence, $"{InvestigationPresentation.Text(investigation, "Recording discontinuity", "Treatment data discontinuity")}: {boundary.Classification}");
        Add(rows[0].Sequence, "Evidence window start");
        Add(rows[^1].Sequence, "Evidence window end");

        Element(html, "h3", "Key samples and events");
        var displayed = columns.Where(column => column.ChannelId.HasValue)
            .OrderByDescending(column => column.ChannelId == episode?.Channel.ChannelId)
            .Take(maxColumns).ToArray();
        html.Append("<div class=\"table-scroll\"><table><thead><tr><th>Sequence / time</th><th>Observation</th>");
        foreach (var column in displayed)
            Element(html, "th", column.Header);
        html.Append("</tr></thead><tbody>");
        foreach (var row in rows)
        {
            if (!labels.TryGetValue(row.Sequence, out var observations))
                continue;
            html.Append(row.Sequence == focus ? "<tr class=\"focus\">" : "<tr>");
            Element(html, "td", $"#{row.Sequence} · {FormatSampleTime(row.TimestampNanoseconds)}");
            Element(html, "td", string.Join(" · ", observations));
            foreach (var column in displayed)
            {
                var id = column.ChannelId!.Value;
                var value = row.TypedChannels.TryGetValue(id, out var typed) && typed.Value is not null
                    ? typed.Value is double numeric && double.IsFinite(numeric) ? Exact(numeric) :
                        Convert.ToString(typed.Value, CultureInfo.InvariantCulture) ?? "Missing"
                    : row.Channels.TryGetValue(id, out var number) && number is double n && double.IsFinite(n)
                        ? Exact(n) : "Missing";
                Element(html, "td", value);
            }
            html.Append("</tr>");
        }
        html.Append("</tbody></table></div>");
        if (omitted)
            Element(html, "p", "Evidence table limited to 60 key samples and 8 observations per sample; additional entries were omitted.");
        if (columns.Count(column => column.ChannelId.HasValue) > maxColumns)
            Element(html, "p", "Evidence table limited to six channels; additional selected numeric channels remain available in the charts.");
        Element(html, "p", InvestigationPresentation.Text(investigation,
            "Source event and stage names are saved timeline annotations, not diagnoses inferred by MetricBreak. Only entries within the primary evidence window are included.",
            "Source event and treatment stage names are saved timeline annotations, not diagnoses inferred by MetricBreak. Only entries within the primary evidence window are included."));
    }

    private static void WriteSource(StringBuilder html, ExportedInvestigation investigation, long sampleCount)
    {
        var recording = investigation.Recording;
        html.Append("<section><h2>Source and traceability</h2><dl>");
        void Row(string label, string value) { Element(html, "dt", label); Element(html, "dd", value); }
        Row("Source file", recording.SourceName);
        Row(InvestigationPresentation.Text(investigation, "Recording", "Treatment"), recording.RecordingName);
        Row("Samples", sampleCount.ToString("N0", CultureInfo.InvariantCulture));
        Row("Source bytes", recording.SourceSizeInBytes.ToString("N0", CultureInfo.InvariantCulture));
        Row("Source content hash", recording.SourceContentHash);
        Row("Investigation ID", investigation.InvestigationId.ToString());
        Row("Saved export time", investigation.ExportedAtUtc.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture));
        Row("Recording ID (saved)", recording.RecordingId.ToString());
        if (recording.TimestampMapping is { } mapping)
            Row("Timestamp mapping", mapping.TimeColumnIndex is int time
                ? $"Date column {mapping.ColumnIndex} + time column {time} · {mapping.Format}"
                : $"Column {mapping.ColumnIndex} · {mapping.Format}");
        foreach (var channel in recording.ChannelMappings ?? [])
            Row("CSV channel mapping", $"{channel.SourceName} [{channel.SourceUnit ?? (channel.AssumedSourceUnit is { } assumed ? assumed + " (confirmed)" : "no unit")}] → {channel.Name} [{channel.Unit ?? "no unit"}]");
        html.Append("</dl></section>");
    }

    private static void WriteLabel(StringBuilder html, int x, int y, string anchor, string value)
    {
        html.Append($"""<text x="{x}" y="{y}" text-anchor="{anchor}" fill="#374557" font-size="12">""");
        html.Append(WebUtility.HtmlEncode(value)).Append("</text>");
    }

    private static void Element(StringBuilder html, string tag, string value) =>
        html.Append('<').Append(tag).Append('>').Append(WebUtility.HtmlEncode(value)).Append("</").Append(tag).Append('>');

    private static string TextOr(string? value, string fallback) => string.IsNullOrWhiteSpace(value) ? fallback : value;
    private static string Exact(double value) => value.ToString("R", CultureInfo.InvariantCulture);
    private static string Number(double value) => value.ToString("G5", CultureInfo.InvariantCulture);
    private static string Coordinate(double value) => value.ToString("0.##", CultureInfo.InvariantCulture);

    private sealed record ReportSeries(Guid ChannelId, string Label, double?[] Values, bool RightAxis);
}

public sealed record InvestigationHtmlReportFile(byte[] Content, string FileName);
