using System.Globalization;
using MetricBreak.Domain.Breakpoints;
using MetricBreak.Domain.Recordings;
using MetricBreak.Ingestion.Csv;

namespace MetricBreak.Api.Investigations;

/// <summary>Saved investigation evidence, not a new scan or a compliance certification.
/// Presentation-independent so Excel can reuse the same verdict, measurements and ledger.
/// </summary>
internal sealed record InvestigationAuditSummary(
    string Verdict,
    bool HasHit,
    IReadOnlyList<InvestigationAuditMetric> Metrics,
    IReadOnlyList<InvestigationAuditFinding> Findings,
    IReadOnlyList<InvestigationAuditIdentity> Identity)
{
    internal static InvestigationAuditSummary Build(
        ExportedInvestigation investigation,
        ImportedCsvRecording recording,
        InvestigationReportEpisode? episode,
        string? primaryTitle)
    {
        var hit = investigation.Session.BreakpointHit;
        var bookmarks = InvestigationBookmarkMutations.Sort(investigation.Bookmarks ?? []);
        var findings = new List<InvestigationAuditFinding>();
        string SampleTime(long sequence) =>
            sequence >= 0 && sequence < recording.Reader.SampleCount
                ? FormatTimestamp(recording.Reader.Read(sequence).Timestamp.UnixNanoseconds, recording.TimestampOrigin)
                : "Not available";

        if (hit is not null)
        {
            var extreme = episode is null ? "Not established" :
                $"{(episode.Operator is ComparisonOperator.LessThan or ComparisonOperator.LessThanOrEqual ? "Minimum" : "Maximum")} " +
                $"{NumberWithUnit(episode.ExtremeValue, episode.Channel.Unit)} · {episode.Channel.Name}";
            findings.Add(new("Breakpoint hit", hit.SequenceNumber, SampleTime(hit.SequenceNumber),
                primaryTitle ?? "Saved breakpoint hit", Duration(episode), extreme, investigation.Metadata?.Description, "primary-evidence"));
        }

        foreach (var bookmark in bookmarks)
            findings.Add(new("Bookmark", bookmark.SampleSequence, SampleTime(bookmark.SampleSequence),
                string.IsNullOrWhiteSpace(bookmark.Title) ? $"Sample {bookmark.SampleSequence}" : bookmark.Title!,
                "—", "—", bookmark.Annotation, $"bookmark-{bookmark.BookmarkId:N}"));

        // A pinned hit and a bookmark at that sample are separate saved entries,
        // not two independent operational exceptions.
        var ordered = findings.OrderBy(finding => finding.Sequence).ToArray();
        var verdict = hit is not null ? "EXCEPTION FLAGGED — REVIEW REQUIRED" :
            bookmarks.Count > 0 ? "OBSERVATIONS LOGGED — VERIFY" : "NO SAVED EXCEPTIONS FLAGGED";
        var metrics = new List<InvestigationAuditMetric>
        {
            new("Primary exception trigger", hit is null ? "None saved" : primaryTitle ?? "Saved breakpoint hit",
                "Pinned hit only; no new breakpoint or anomaly scan."),
            new("Measured exception duration", hit is null ? "—" : Duration(episode),
                "One saved hit; measured only from established continuous evidence.",
                episode is { Complete: true, DurationSeconds: decimal seconds } ? (double)seconds : null, "s"),
            new("Total saved findings", ordered.Length.ToString("N0", CultureInfo.InvariantCulture),
                $"{(hit is null ? "0 saved hits" : "1 saved hit")} · {bookmarks.Count} {(bookmarks.Count == 1 ? "bookmark" : "bookmarks")}", ordered.Length),
        };

        var reader = recording.Reader;
        var sampleCount = reader.SampleCount;
        var first = reader.Read(0).Timestamp.UnixNanoseconds;
        var last = reader.Read(sampleCount - 1).Timestamp.UnixNanoseconds;
        var discontinuities = recording.Continuity.Discontinuities;
        var span = (decimal)last - first;
        var spanKnown = span >= 0 && !discontinuities.Any(gap => gap.Classification == "BackwardTimestamp");
        metrics.Add(new(InvestigationPresentation.Text(investigation, "Recorded span", "Treatment recorded span"),
            spanKnown ? Seconds(span / 1_000_000_000m) : "Not established",
            "First-to-last recorded timestamp; includes idle time and gaps. Not pumping duration.",
            spanKnown ? (double)(span / 1_000_000_000m) : null, "s"));

        if (InvestigationPresentation.IsFrac(investigation))
            metrics.AddRange(TreatmentAuditMetrics.Measure(recording));

        // Identity values are source claims, not independently verified well
        // assignments. Keep disagreements visible rather than selecting one.
        var identity = new List<InvestigationAuditIdentity>();
        foreach (var (field, label) in new[] { ("wellName", "Declared well"), ("apiUwi", "Declared API / UWI"), ("padName", "Declared pad") })
        {
            var values = (investigation.Recording.Metadata ?? recording.Metadata)
                .Where(value => value.Field == field && !string.IsNullOrWhiteSpace(value.Value))
                .Select(value => $"{value.Value} ({value.Source})").Distinct(StringComparer.Ordinal).ToArray();
            if (values.Length > 0)
                identity.Add(new(label, string.Join(" · ", values)));
        }
        return new(verdict, hit is not null, metrics, ordered, identity);
    }

    internal static string Duration(InvestigationReportEpisode? episode) =>
        episode is { Complete: true, DurationSeconds: decimal seconds } ? Seconds(seconds) : "Not established";

    internal static string Seconds(decimal seconds) => $"{seconds.ToString("0.#########", CultureInfo.InvariantCulture)} s";

    internal static string FormatTimestamp(long nanos, TimestampOrigin origin) =>
        origin == TimestampOrigin.Elapsed ? Seconds(nanos / 1_000_000_000m) : TimestampFormatter.FormatUtc(nanos);

    internal static string NumberWithUnit(double value, string? unit) =>
        value.ToString("R", CultureInfo.InvariantCulture) + (string.IsNullOrWhiteSpace(unit) ? "" : $" {unit}");
}

internal sealed record InvestigationAuditIdentity(string Label, string Value);
internal sealed record InvestigationAuditMetric(string Label, string Value, string Detail, double? NumericValue = null, string? Unit = null);
internal sealed record InvestigationAuditFinding(
    string Type, long Sequence, string Timestamp, string Title, string Duration, string Extreme, string? Notes, string EvidenceAnchor);

/// <summary>Conservative frac KPIs for a whole treatment. Only uniquely recognized,
/// numeric, explicitly unit-bearing recorded channels are eligible. Never integrate
/// rate, guess units from a header, or extrapolate through missing data or resets.
/// </summary>
internal static class TreatmentAuditMetrics
{
    private sealed record Definition(string Label, string[] Names, string[] Units, bool Cumulative);

    private static readonly Definition[] _definitions =
    [
        new("Peak treating pressure", ["Treating pressure"], ["psi", "PSI", "Pa", "kPa", "MPa", "bar"], false),
        new("Peak slurry rate", ["Slurry rate"], ["bbl/min", "bpm", "BPM", "L/min", "m3/min", "m³/min", "gpm", "GPM", "gal/min"], false),
        new("Recorded clean fluid volume", ["Cumulative clean volume", "Cumulative clean fluid volume", "Total clean volume", "Total clean fluid volume"],
            ["bbl", "L", "m3", "m³", "gal"], true),
        new("Recorded slurry volume", ["Cumulative slurry volume", "Total slurry volume"], ["bbl", "L", "m3", "m³", "gal"], true),
        new("Recorded proppant mass", ["Cumulative proppant", "Cumulative proppant mass", "Total proppant", "Total proppant mass"],
            ["lb", "lbs", "klb", "klbs", "kg", "t", "ton", "tons"], true),
    ];

    internal static IReadOnlyList<InvestigationAuditMetric> Measure(ImportedCsvRecording recording)
    {
        var states = _definitions.Select(definition => new State(definition, Resolve(recording.RecordedChannels, definition))).ToArray();
        var count = recording.Reader.SampleCount;
        if (states.Any(state => state.Channel is not null))
        {
            // One linear pass, O(number of KPIs) working storage. No full sample
            // response or per-channel array is constructed.
            for (long sequence = 0; sequence < count; sequence++)
            {
                var sample = recording.Reader.Read(sequence);
                foreach (var state in states)
                    state.Observe(sample);
            }
        }

        var continuous = recording.Continuity.Discontinuities.Count == 0;
        return states.Select(state => state.Result(count, continuous)).ToArray();
    }

    private static string Normalize(string value) =>
        new(value.Where(char.IsLetterOrDigit).Select(char.ToLowerInvariant).ToArray());

    private static bool MatchesName(ChannelDefinition channel, Definition definition)
    {
        var name = Normalize(channel.Name);
        var suffixes = definition.Units
            .Where(unit => unit == channel.Unit || ((unit is "bbl/min" or "bpm" or "BPM") && (channel.Unit is "bbl/min" or "bpm" or "BPM"))
                || ((unit is "lb" or "lbs") && (channel.Unit is "lb" or "lbs")))
            .Select(Normalize).ToArray();
        return definition.Names.Select(Normalize).Any(baseName => name == baseName ||
            suffixes.Any(suffix => name == baseName + suffix));
    }

    private static ChannelDefinition? Resolve(IReadOnlyList<ChannelDefinition> channels, Definition definition)
    {
        var candidates = channels.Where(channel => channel.ValueType == ChannelValueType.Numeric &&
            channel.Unit is string unit && definition.Units.Contains(unit, StringComparer.Ordinal) &&
            MatchesName(channel, definition)).ToArray();
        return candidates.Length == 1 ? candidates[0] : null;
    }

    private sealed class State(Definition definition, ChannelDefinition? channel)
    {
        public ChannelDefinition? Channel { get; } = channel;
        private long _validCount;
        private double _first, _last, _maximum;
        private bool _decreased, _negative;

        public void Observe(TelemetrySample sample)
        {
            if (Channel is null || sample.GetValue(Channel.Id) is not double value || !double.IsFinite(value))
                return;
            if (_validCount == 0)
                _first = _maximum = value;
            else
            {
                _decreased |= value < _last;
                _maximum = Math.Max(_maximum, value);
            }
            _negative |= value < 0;
            _last = value;
            _validCount++;
        }

        public InvestigationAuditMetric Result(long count, bool continuous)
        {
            if (Channel is null)
                return new(definition.Label, "Not available", "No unique recorded channel with a compatible explicit unit.");
            var source = $"{Channel.Name} ({Channel.Unit})";
            if (_validCount == 0)
                return new(definition.Label, "Not available", $"{source}: no finite recorded readings.");
            if (!definition.Cumulative)
                return new(definition.Label, InvestigationAuditSummary.NumberWithUnit(_maximum, Channel.Unit),
                    $"{source}: observed maximum; {_validCount.ToString("N0", CultureInfo.InvariantCulture)} / {count.ToString("N0", CultureInfo.InvariantCulture)} valid samples.", _maximum, Channel.Unit);
            if (count < 2 || _validCount != count || !continuous || _decreased || _negative || !double.IsFinite(_last - _first))
                return new(definition.Label, "Not available", $"{source}: total requires at least two continuous, complete, nonnegative, nondecreasing counter readings. No reset or gap estimation.");
            return new(definition.Label, InvestigationAuditSummary.NumberWithUnit(_last - _first, Channel.Unit),
                $"{source}: last minus first recorded counter; excludes any pre-recording accumulation.", _last - _first, Channel.Unit);
        }
    }
}
