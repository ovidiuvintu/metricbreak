using System.Globalization;
using System.Net;
using System.Text;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Triage;

internal sealed record PadAuditTreatment(string Name, string SourceName, CsvCatalogFile? File, string? CoverageNote = null, string? Identity = null);
internal sealed record PadAuditSnapshot(string Title, string Scope, string ScanId, DateTimeOffset ScannedAtUtc,
    string RulesVersion, string ParserVersion, IReadOnlyList<string> Rules, IReadOnlyList<PadAuditTreatment> Treatments, int OmittedCount = 0);

/// <summary>Renders only scan-time evidence. Does not reopen recordings or evaluate new rules.</summary>
internal static class PadAuditHtmlReportService
{
    internal static byte[] Build(PadAuditSnapshot scan, CancellationToken cancellationToken = default)
    {
        var html = new StringBuilder();
        var matched = scan.Treatments.Count(HasMatch);
        var clear = scan.Treatments.Count(treatment => !HasMatch(treatment) && FullyEvaluated(treatment, scan.Rules.Count));
        var incomplete = scan.Treatments.Count(treatment => !FullyEvaluated(treatment, scan.Rules.Count));
        html.Append("""
            <!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
            <title>QA/QC Exception Report | MetricBreak</title><style>
            :root{--ink:#193247;--muted:#526b7c;--line:#dce5ea;--accent:#086b78}
            *{box-sizing:border-box}html{background:#e9eff2}body{margin:0;color:var(--ink);font:14px/1.45 system-ui,sans-serif}
            main{max-width:80rem;margin:1.5rem auto;background:white;padding:2rem 2.5rem;box-shadow:0 4px 24px #20384916}
            header{border-bottom:2px solid #193247;margin-bottom:1rem;padding-bottom:.7rem}
            .brand{display:flex;justify-content:space-between;font-weight:700;color:var(--accent);margin-bottom:1rem}
            h1,h2,h3,h4{line-height:1.2;margin:0 0 .55rem}h1{font-size:1.8rem}h2{font-size:1.2rem}h3{font-size:1.05rem}h4{font-size:.91rem}
            p{margin:.3rem 0 .65rem}small,.meta,figcaption{font-size:.8rem;color:var(--muted)}
            .notice{background:#fff4e0;border-left:4px solid #a6631b;padding:.65rem .8rem;margin:.8rem 0}
            .stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.65rem;margin:1rem 0}
            .stat{border:1px solid var(--line);border-radius:4px;padding:.7rem .85rem}.stat strong{font-size:1.65rem;display:block}
            table{border-collapse:collapse;width:100%;font-size:.84rem;overflow-wrap:anywhere}th,td{padding:.42rem .5rem;text-align:left;vertical-align:top;border-bottom:1px solid var(--line)}
            th{background:#edf3f6;color:var(--muted);font-size:.77rem}td p{margin:0 0 .2rem}td.num{text-align:right}
            .status{font-weight:700;display:inline-block;padding:.19rem .4rem;border-radius:3px;white-space:normal}
            .status.exception{background:#fff0d9;color:#783e05}.status.clear{background:#e6f3e9;color:#205b38}.status.incomplete{background:#e9edf0;color:#475569}
            .hash{font: .67rem/1.2 ui-monospace,monospace;overflow-wrap:anywhere;display:block;color:var(--muted)}
            a{color:var(--accent);text-decoration:underline}section{margin-bottom:1.2rem}article{padding:.85rem 0;border-top:2px solid #193247}
            .finding{padding:.65rem .75rem;border:1px solid var(--line);border-radius:4px;margin:.65rem 0}
            .focus{background:#fff0d9;font-weight:600}figure{margin:.5rem 0 .65rem;border:1px solid var(--line);padding:.4rem;border-radius:3px}
            svg{display:block;width:100%;height:auto;background:white}.rules{font-size:.83rem;padding-left:1.5rem}.rules li{margin:.2rem 0}
            .table-scroll{overflow-x:auto}footer{border-top:1px solid var(--line);padding-top:.6rem;font-size:.8rem;color:var(--muted)}
            @page{size:landscape;margin:12mm}
            @media print{html,body{background:#fff}main{margin:0;max-width:none;padding:0;box-shadow:none}body{font-size:10pt;-webkit-print-color-adjust:exact;print-color-adjust:exact}
            .table-scroll{overflow:visible}thead{display:table-header-group}tr,figure,.stats,.notice{break-inside:avoid}h1,h2,h3,h4{break-after:avoid}
            #exceptions{break-before:page}.finding{break-inside:auto}figure svg{max-height:3.1in;width:auto;max-width:100%;margin:auto}details.full-window{display:none}table{font-size:8.5pt}th{font-size:8pt}.hash{font-size:6.5pt}
            .stat strong{font-size:16pt}.stat{padding:.4rem .6rem}}
            @media screen and (max-width:700px){main{margin:0;padding:1rem}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
            </style></head><body><main><header><div class="brand"><span>MetricBreak</span><span>QA/QC · Treatment audit</span></div>
            """);
        html.Append("<h1>").Append(E(scan.Title)).Append("</h1><p>").Append(E(scan.Scope)).Append("</p><p class=\"meta\">Scan snapshot: ")
            .Append(E(scan.ScannedAtUtc.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture))).Append(" · Exported UTC: ")
            .Append(E(DateTimeOffset.UtcNow.ToString("O", CultureInfo.InvariantCulture))).Append("</p><p class=\"meta\">Scan ID: ")
            .Append(E(scan.ScanId)).Append(" · Parser: ").Append(E(scan.ParserVersion)).Append("</p><p class=\"meta\">Applied rules SHA-256: ")
            .Append(E(scan.RulesVersion)).Append(" · ").Append(scan.Rules.Count).Append(" enabled rules</p></header>");

        html.Append("<section id=\"scorecard\"><h2>Treatment scorecard</h2><p class=\"notice\"><strong>")
            .Append(matched > 0 ? "EXCEPTIONS FLAGGED — REVIEW REQUIRED" : incomplete > 0 || scan.OmittedCount > 0
                ? "EVALUATION INCOMPLETE" : "NO FINDINGS UNDER APPLIED RULES").Append("</strong></p><div class=\"stats\">");
        Stat(html, scan.Treatments.Count, "Treatments in report");
        Stat(html, matched, "Exception flagged");
        Stat(html, clear, "No findings");
        Stat(html, incomplete, "Not fully evaluated*");
        html.Append("</div><p class=\"meta\">*Includes flagged treatments with incomplete rule coverage. A treatment with no findings is not a certification of compliance or a vendor invoice approval.</p>");
        if (scan.OmittedCount > 0)
            html.Append("<p class=\"notice\">").Append(scan.OmittedCount).Append(" CSV files were omitted by the scan limit. They are not included in these results.</p>");
        html.Append("<p>Rule results and evidence are the saved scan snapshot. Counts use the applied rule's matching semantics, not a count of independent incidents or a measured exception duration.</p>")
            .Append("<div class=\"table-scroll\"><table aria-label=\"Treatment scorecard\"><thead><tr><th>Treatment / source</th><th>Status</th><th>Rule findings</th><th>First exception</th><th>Observed readings at matched samples</th><th>Evaluation coverage</th></tr></thead><tbody>");
        for (var index = 0; index < scan.Treatments.Count; index++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var treatment = scan.Treatments[index];
            var file = treatment.File;
            var findings = Matches(treatment);
            var complete = FullyEvaluated(treatment, scan.Rules.Count);
            html.Append("<tr data-verdict=\"").Append(findings.Length > 0 ? "exception" : complete ? "clear" : "incomplete").Append("\"><td><strong>");
            if (findings.Length > 0)
                html.Append("<a href=\"#treatment-").Append(index + 1).Append("\">").Append(E(treatment.Name)).Append("</a>");
            else html.Append(E(treatment.Name));
            html.Append("</strong><br><small>").Append(E(treatment.SourceName)).Append("</small>");
            if (treatment.Identity is not null) html.Append("<br><small>").Append(E(treatment.Identity)).Append("</small>");
            if (file?.SourceContentHash is { } hash) html.Append("<span class=\"hash\" title=\"").Append(E(hash)).Append("\">SHA-256 ").Append(E(hash)).Append("</span>");
            html.Append("</td><td>");
            Status(html, findings.Length > 0, complete);
            html.Append("</td><td>");
            foreach (var finding in findings)
                html.Append("<p>").Append(E(Label(finding))).Append(" · ").Append(N(finding.MatchCount)).Append(" match").Append(finding.MatchCount == 1 ? "" : "es").Append("</p>");
            if (findings.Length == 0) html.Append("—");
            html.Append("</td><td>");
            var first = findings.Where(finding => finding.FirstSampleSequence.HasValue).OrderBy(finding => finding.FirstSampleSequence).FirstOrDefault();
            html.Append(first is not null ? E(First(first)) : findings.Length > 0 ? "Recording-wide" : "—").Append("</td><td>");
            foreach (var finding in findings)
                html.Append("<p>").Append(E(Label(finding))).Append(": ").Append(E(Range(finding))).Append("</p>");
            if (findings.Length == 0) html.Append("—");
            html.Append("</td><td>");
            var evaluated = file?.RuleResults?.Count(result => result.Status is CsvTriageRuleEvaluator.MatchedStatus or CsvTriageRuleEvaluator.UnmatchedStatus) ?? 0;
            html.Append(evaluated).Append(" / ").Append(scan.Rules.Count).Append(" evaluated");
            if (file?.SampleCount is long samples) html.Append("<br>").Append(N(samples)).Append(" samples");
            if (file?.TimestampStart is { } start && file.TimestampEnd is { } end)
                html.Append("<br><small>").Append(E(start)).Append(" – ").Append(E(end)).Append("</small>");
            if (treatment.CoverageNote is { } note) html.Append("<p>").Append(E(note)).Append("</p>");
            if (file?.Error is { } error) html.Append("<p>").Append(E(error)).Append("</p>");
            if (scan.Rules.Count == 0) html.Append("<p>Metadata only: no enabled rules.</p>");
            foreach (var skipped in (file?.RuleResults ?? []).Where(result => result.Status != CsvTriageRuleEvaluator.MatchedStatus && result.Status != CsvTriageRuleEvaluator.UnmatchedStatus))
                html.Append("<p>").Append(E(Label(skipped))).Append(": ").Append(E(skipped.Detail ?? "Not evaluated")).Append("</p>");
            foreach (var issue in file?.ImportIssues ?? [])
                html.Append("<p><small>Import warning: ").Append(E(issue)).Append("</small></p>");
            html.Append("</td></tr>");
        }
        html.Append("</tbody></table></div></section>");

        if (matched > 0)
        {
            html.Append("<section id=\"exceptions\"><h2>Exception evidence</h2><p>Only flagged treatments are expanded. Each focused chart shows exact sample values from up to 30 samples before and after the first match. Independent channel scales preserve original units; lines break at missing readings or recording discontinuities. No interpolation is used.</p>");
            for (var index = 0; index < scan.Treatments.Count; index++)
            {
                cancellationToken.ThrowIfCancellationRequested();
                var treatment = scan.Treatments[index];
                var findings = Matches(treatment);
                if (findings.Length == 0) continue;
                html.Append("<article id=\"treatment-").Append(index + 1).Append("\"><h3>").Append(E(treatment.Name)).Append("</h3><p class=\"meta\">").Append(E(treatment.SourceName))
                    .Append(" · <a href=\"#scorecard\">Back to scorecard</a></p>");
                foreach (var finding in findings)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    html.Append("<div class=\"finding\"><h4>").Append(E(Label(finding))).Append("</h4><p>")
                        .Append(E(finding.Summary)).Append(" · ").Append(N(finding.MatchCount)).Append(" match").Append(finding.MatchCount == 1 ? "" : "es")
                        .Append(" · ").Append(E(First(finding))).Append("</p><p><strong>Matched-sample readings:</strong> ").Append(E(Range(finding))).Append("</p>");
                    if (finding.Detail is not null) html.Append("<p>").Append(E(finding.Detail)).Append("</p>");
                    if (finding.Evidence is { Rows.Count: > 0 } window)
                        Evidence(html, window);
                    else html.Append("<p class=\"meta\">No sample-specific evidence window is available for this finding.</p>");
                    html.Append("</div>");
                }
                html.Append("</article>");
            }
            html.Append("</section>");
        }
        else html.Append("<p>No flagged treatment evidence blocks in this snapshot.</p>");

        html.Append("<section id=\"applied-rules\"><h2>Applied QA/QC rules</h2><ol class=\"rules\">");
        foreach (var rule in scan.Rules) html.Append("<li>").Append(E(rule)).Append("</li>");
        html.Append("</ol></section><footer>MetricBreak · Recorded evidence for engineering review. Verify rule suitability, source completeness and operational context before drawing conclusions. Open in a browser and print or save as PDF; no external services or scripts required.</footer></main></body></html>");
        return Encoding.UTF8.GetBytes(html.ToString());
    }

    private static CsvTriageRuleResult[] Matches(PadAuditTreatment treatment) =>
        (treatment.File?.RuleResults ?? []).Where(result => result.Status == CsvTriageRuleEvaluator.MatchedStatus)
            .OrderBy(result => result.RuleIndex).ToArray();
    private static bool HasMatch(PadAuditTreatment treatment) => Matches(treatment).Length > 0;
    private static bool FullyEvaluated(PadAuditTreatment treatment, int expectedCount) =>
        expectedCount > 0 && treatment.File is { Status: CsvCatalogScanner.ScannedStatus, RuleResults: { } results } &&
        results.Count == expectedCount && results.Select(result => result.RuleIndex).Distinct().Count() == expectedCount &&
        results.All(result => result.Status is CsvTriageRuleEvaluator.MatchedStatus or CsvTriageRuleEvaluator.UnmatchedStatus);
    private static void Status(StringBuilder html, bool matched, bool complete)
    {
        var css = matched ? "exception" : complete ? "clear" : "incomplete";
        var label = matched ? "EXCEPTION FLAGGED" : complete ? "NO FINDINGS" : "NOT FULLY EVALUATED";
        html.Append("<span class=\"status ").Append(css).Append("\">").Append(label).Append("</span>");
        if (matched && !complete) html.Append("<br><small>Partial evaluation</small>");
    }

    private static string First(CsvTriageRuleResult finding) => finding.FirstSampleSequence is long sample
        ? $"#{N(sample)} · {finding.FirstTimestamp ?? "Timestamp unavailable"}" : "Recording-wide; no sample index";

    private static string Range(CsvTriageRuleResult finding)
    {
        if (finding.MatchedValueRange is not { } range) return "Not established";
        var unit = string.IsNullOrWhiteSpace(range.Unit) ? " (unit not declared)" : $" {range.Unit}";
        return $"{range.ChannelName}: {D(range.Minimum)} – {D(range.Maximum)}{unit} ({N(range.ReadingCount)} hit readings)";
    }

    private static string Label(CsvTriageRuleResult result) => string.IsNullOrWhiteSpace(result.Name) ? result.Summary : result.Name;
    private static string E(string? value) => WebUtility.HtmlEncode(value ?? "");
    private static string D(double value) => value.ToString("R", CultureInfo.InvariantCulture);
    private static string N(long value) => value.ToString("N0", CultureInfo.InvariantCulture);
    private static string P(double value) => value.ToString("0.###", CultureInfo.InvariantCulture);
    private static void Stat(StringBuilder html, int count, string label) =>
        html.Append("<div class=\"stat\"><strong>").Append(N(count)).Append("</strong>").Append(E(label)).Append("</div>");

    private static void Evidence(StringBuilder html, CsvTriageEvidenceWindow window)
    {
        var hasNumeric = window.Rows.Any(row => row.Values.Any(value => value?.Numeric is double number && double.IsFinite(number)));
        if (hasNumeric)
        {
            DrawChart(html, window);
        }
        else html.Append("<p class=\"meta\">No numeric chartable readings in this window.</p>");
        SampleTable(html, window, focusedOnly: true);
        if (window.Rows.Count > 5)
        {
            html.Append("<details class=\"full-window\"><summary>All ").Append(N(window.Rows.Count)).Append(" exact recorded samples (screen review)</summary>");
            SampleTable(html, window, focusedOnly: false);
            html.Append("</details>");
        }
    }

    private static void DrawChart(StringBuilder html, CsvTriageEvidenceWindow window)
    {
        html.Append("<figure><svg viewBox=\"0 0 780 ").Append(30 + window.Channels.Count * 90).Append("\" role=\"img\" aria-label=\"Recorded channel readings surrounding first match\">");
        const double left = 118, right = 758;
        var first = window.Rows[0].Sequence;
        var last = window.Rows[^1].Sequence;
        double X(long sequence) => last == first ? (left + right) / 2 : left + (double)(sequence - first) / (last - first) * (right - left);

        for (var column = 0; column < window.Channels.Count; column++)
        {
            var channel = window.Channels[column];
            var top = 14 + column * 90;
            var values = window.Rows.Select(row => row.Values[column]?.Numeric).OfType<double>().Where(double.IsFinite).ToArray();
            html.Append("<text x=\"5\" y=\"").Append(top + 13).Append("\" font-size=\"11\" fill=\"#193247\">")
                .Append(E(Short(channel.Name, 17))).Append("</text><text x=\"5\" y=\"").Append(top + 27).Append("\" font-size=\"10\" fill=\"#526b7c\">")
                .Append(E(Short(channel.Unit ?? "unit not declared", 18))).Append("</text>");
            if (values.Length == 0)
            {
                html.Append("<text x=\"125\" y=\"").Append(top + 28).Append("\" font-size=\"11\">No numeric readings in this window</text>");
                continue;
            }
            var min = values.Min();
            var max = values.Max();
            var scale = Math.Max(Math.Abs(min), Math.Abs(max));
            double Y(double value) => max == min || scale == 0 || max / scale == min / scale
                ? top + 36 : top + 62 - ((value / scale - min / scale) / (max / scale - min / scale)) * 54;
            html.Append("<rect x=\"118\" y=\"").Append(top + 5).Append("\" width=\"640\" height=\"60\" fill=\"#f4f7f9\" stroke=\"#dce5ea\"/>")
                .Append("<line x1=\"").Append(P(X(window.FocusSequence))).Append("\" x2=\"").Append(P(X(window.FocusSequence))).Append("\" y1=\"").Append(top + 5)
                .Append("\" y2=\"").Append(top + 65).Append("\" stroke=\"#a6631b\" stroke-dasharray=\"4 3\"/>")
                .Append("<text x=\"5\" y=\"").Append(top + 45).Append("\" font-size=\"9\" fill=\"#526b7c\">Max ").Append(E(D(max))).Append("</text>")
                .Append("<text x=\"5\" y=\"").Append(top + 59).Append("\" font-size=\"9\" fill=\"#526b7c\">Min ").Append(E(D(min))).Append("</text>");
            var path = new StringBuilder();
            var connected = false;
            foreach (var row in window.Rows)
            {
                if (row.Values[column]?.Numeric is not double value || !double.IsFinite(value))
                {
                    connected = false;
                    continue;
                }
                var x = P(X(row.Sequence));
                var y = P(Y(value));
                path.Append(connected && !row.BreakBefore ? " L" : " M").Append(x).Append(' ').Append(y);
                if (!connected || row.BreakBefore || row.Sequence == window.FocusSequence)
                    html.Append("<circle cx=\"").Append(x).Append("\" cy=\"").Append(y).Append("\" r=\"").Append(row.Sequence == window.FocusSequence ? "3.5" : "1.8").Append("\" fill=\"#086b78\"/>");
                connected = true;
            }
            html.Append("<path d=\"").Append(path).Append("\" fill=\"none\" stroke=\"#086b78\" stroke-width=\"1.5\"/>");
        }
        var bottom = 20 + window.Channels.Count * 90;
        html.Append("<text x=\"118\" y=\"").Append(bottom).Append("\" font-size=\"10\">#").Append(N(first)).Append("</text>")
            .Append("<text x=\"758\" y=\"").Append(bottom).Append("\" text-anchor=\"end\" font-size=\"10\">#").Append(N(last)).Append("</text></svg>")
            .Append("<figcaption>First match #").Append(N(window.FocusSequence)).Append(" · dashed marker · sequence axis; each channel has its own observed scale.</figcaption></figure>");
    }

    private static void SampleTable(StringBuilder html, CsvTriageEvidenceWindow window, bool focusedOnly)
    {
        html.Append("<div class=\"table-scroll\"><table aria-label=\"").Append(focusedOnly ? "First-match samples" : "Full evidence window")
            .Append("\"><thead><tr><th>Sample</th><th>Recorded time</th>");
        foreach (var channel in window.Channels)
            html.Append("<th>").Append(E(channel.Name)).Append(E(channel.Calculated ? " [calculated]" : "")).Append("<br>").Append(E(channel.Unit ?? "Unit not declared")).Append("</th>");
        html.Append("</tr></thead><tbody>");
        foreach (var row in window.Rows.Where(row => !focusedOnly || Math.Abs(row.Sequence - window.FocusSequence) <= 2))
        {
            html.Append(row.Sequence == window.FocusSequence ? "<tr class=\"focus\">" : "<tr>").Append("<td>").Append(N(row.Sequence)).Append("</td><td>").Append(E(row.Timestamp));
            if (row.BreakBefore) html.Append("<br><small>Discontinuity before sample</small>");
            html.Append("</td>");
            foreach (var value in row.Values)
                html.Append("<td>").Append(E(value?.Numeric is double number ? D(number) : value?.Text ?? "Missing")).Append("</td>");
            html.Append("</tr>");
        }
        html.Append("</tbody></table></div>");
    }

    private static string Short(string value, int length) => value.Length <= length ? value : value[..length] + "…";
}
