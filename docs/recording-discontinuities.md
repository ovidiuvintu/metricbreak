# Recording discontinuities

## Assessment before implementation

- CSV import builds immutable, contiguous, zero-based sample identities in `IndexedTelemetryReader`. Timestamps use signed 64-bit nanoseconds. Import rejects invalid timestamps rather than manufacturing timestamps or sorting observations.
- `RecordingCadenceProfiler` calculates a deterministic median of positive adjacent timestamp differences. `DropoutDetector.DetectRecordingGaps` requires at least eight positive intervals and at least 80% within 0.8-1.2 times that median. It uses sensitivity multipliers of 5 (Conservative), 3 (Balanced), and 2 (Sensitive), strictly exceeded. Duplicate intervals are excluded from cadence; backward intervals are excluded and suppress immediately neighboring positive-gap candidates.
- The pre-existing frontend detector independently required ten intervals, an exact mode with 80% agreement, and a 1.5-times threshold on each loaded page. This disagrees with the anomaly detector, changes with the viewport, and cannot reliably classify short pages. This heuristic must be removed.
- The previous time-axis implementation changes sequence spacing and viewport semantics. It must be removed for this feature.
- The paginated recording chart loads actual observations, at most 5,000 per request, without downsampling. Numeric missing/non-finite values already become null with `connectNulls: false`. All-channel blank runs have separate No Data shading.
- Session sample responses currently provide no recording continuity metadata. Investigation full-recording charts receive actual values but no gap boundaries. Compact triage previews and workbook chart sampling require inspection for skipped gap/dropout boundaries.
- `SamplingHealthAnalyzer` is a separate diagnostic: it reports candidate intervals using mode/declared cadence and a 1.5-times threshold, or twice the median without confirmed cadence, as well as backward timestamps. Its diagnostic candidates are not confirmed recording-gap anomalies and must not become an alternative chart classifier.
- Missing-data breakpoints intentionally compare a user-specified elapsed duration, independently of cadence. Pointwise and transition conditions operate on actual adjacent recorded observations. Stateful rate/hold/flatline code resets on backward timestamps and missing channel values but does not reset merely because of a long positive interval. This is a separate continuity concern, not permission to change operator definitions in a chart feature.

## Implementation policy

Replay operates in sample space. Gap detection operates in time space. Chart visualization communicates both.

The chart continuity policy uses the existing recording-gap detector at Balanced sensitivity (strictly greater than three times the representative median), independent of anomaly scans, filters and retention. The detector and its anomaly versions remain unchanged. Backward timestamp boundaries are labelled separately, never as negative missing time. Duplicate timestamps retain their independent sequence positions.

The authoritative profile is recording-scoped, lazily calculated once, not persisted in investigations. Gap metadata identifies both actual adjacent sequences and timestamps, observed elapsed interval, representative cadence and estimated excess interval. Estimated excess is observed interval minus expected interval; it is not proof of exactly how many observations were lost. Unreliable cadence produces no positive-gap classification or estimated missing count.

### Cadence, uncertainty and timestamps

Only strictly positive differences between adjacent **source** samples participate in cadence and regularity. Zero differences do not represent gaps; all duplicate samples retain their sequence identities. Negative intervals never become negative missing-time estimates. The median uses the existing deterministic reservoir of at most 8,192 intervals; above that size it is a deterministic approximation, not a new frontend statistic. Regularity is checked against all positive intervals. The +/-20% regularity bounds and 80% share are inclusive; the 3-times gap boundary is strict. Fewer than eight positive intervals, or insufficient regularity, produce no confirmed positive-gap markers. This conservative policy does not prove that an irregular recording contains no missing observations.

Timestamp reversals are separate `BackwardTimestamp` boundaries with signed observed differences and no expected/excess estimate. Positive-gap candidates immediately adjacent to a reversal retain the detector's existing suppression behavior. Import validation rejects unparseable timestamps; charts never manufacture replacements or sort samples by time.

Changing anomaly sensitivity may produce different anomaly findings (5-times or 2-times thresholds), but cannot change the stable chart policy. Anomaly counts, episode identities, filters, evidence, versions and retention are untouched. Chart boundaries are not anomaly episodes.

### Lifetime and contracts

`ImportedCsvRecording.Continuity` lazily profiles the immutable recording once using the existing cadence profiler and gap detector. This includes the detector's regularity/candidate passes and, only when needed, a pass collecting reversals. Initialization is O(recording samples); the retained profile contains cadence and actual boundaries, not synthetic samples. Subsequent range queries use binary search plus the returned boundaries, O(log boundaries + visible boundaries), without rereading the recording for classification.

Existing sample-range, channel-overview and recording-window responses add continuity metadata. Precision-sensitive timestamps and intervals in API responses use invariant nanosecond strings, including fractional-nanosecond medians. A boundary includes both real sequences/timestamps, actual interval, representative cadence and estimated excess. Empty ranges contain no boundaries; nonempty ranges include discontinuities touching either edge. No new endpoint or investigation schema is required.

The chart's existing five-page cache stores boundary metadata with samples. Window stitching deduplicates touching boundaries and publishes samples/evidence together. Session/window keys and cancellation prevent obsolete responses from replacing either part. Cursor movement, channel selection, inspector collapse and viewport changes do not rerun recording classification. The existing cursor-only synchronization hook updates cursor markers without rebuilding series or continuity annotations for cursor-only changes.

### Rendering and interaction

All numeric horizontal axes remain **Sequence**. The transform inserts `[previousSequence + 0.5, null]` into rendering data only. It never mutates imported samples, sample responses, replay state, bookmarks or investigation evidence. Real boundary values and duplicate-timestamp samples keep their original coordinates. `connectNulls: false` breaks both recording-wide boundaries and existing channel-specific missing/null values; one missing channel does not interrupt another channel's valid observations.

A neutral dashed narrow marker is attached to the first existing series in each synchronized plot, not a new series for every gap. Markers at page edges are clipped into view and are not time-proportional regions. Labels show **actual elapsed interval**, for example `Recording gap: 1m 1s`; a 1-second cadence gives a separate **estimated excess interval of 1m**, not 61 seconds of known missing data. Backward boundaries have a distinct label. Closely spaced duration labels are suppressed, not the underlying separators or boundaries.

A marker's top-edge hit target and **Inspect discontinuities** expose exact boundary sequences/timestamps, actual interval, cadence, estimated excess and the not-to-scale explanation. The selector retains access to every page boundary even when labels are suppressed. Inspection does not seek. Only explicit **Go to previous sample** / **Go to next sample** actions seek to an actual observation. The rest of the plot retains nearest-real-sample click, zoom, pan and drag behavior. There are no additional ResizeObservers, chart instances, continuous animation loops or chart event listeners. Existing disposed-instance guards and stable channel series IDs remain in use.

Missing-value inspection continues to show `N/A` for the current sample's missing/nullable typed value, not the previous valid observation. Original recorded zero remains zero.

### Downsampling and other chart surfaces

- Main recording charts load actual sample windows (up to 5,000 samples), without downsampling. Authoritative edge metadata means no neighboring-page fetch is needed to classify a gap; existing best-effort page prefetch remains.
- Investigation channel charts consume shared continuity metadata and retain original observations. No gap is inferred from differences between rendered points.
- Triage previews retain the usual uniform sample selection plus actual boundary observations and transitions into/out of missing or non-finite values in the previewed channels. Persisted preview points contain only actual recorded sequences/values and an authoritative `breakBefore` flag; fractional null separators are created only by the renderer. This prevents a skipped dropout from reconnecting a trace without persisting synthetic sample positions. Boundary preservation can exceed the nominal 64-point preview budget. Older saved previews lack source boundary information and require a rescan for sequence-aware discontinuities; their legacy preview remains readable.
- Bookmark workbook charts use blank chart-separator rows while retaining both actual boundary rows. HTML reports start a new SVG path at shared boundaries. Workbook XML is tested; appearance in Excel has not been manually verified.
- No separate recording-comparison chart surface was found; comparison analysis/navigation are unchanged.

### Replay and breakpoint continuity review

No replay or breakpoint engine behavior was changed. Forward/reverse stepping traverses the actual adjacent sequences immediately; the 301-second example still steps directly from 102 to 103 and back. Duplicate timestamps are independent replay positions.

Existing **time-based Play** uses an absolute recorded-time clock. It waits until the next sample timestamp is due; a large positive interval therefore waits in real elapsed time rather than skipping the gap. Individual timer waits are clamped to 2,147,483,647 ms and rechecked, not removed from recorded time. Up to 64 due samples are advanced per batch, with a 16 ms UI scheduling interval; backend breakpoint evaluation still visits intermediate real samples. This feature adds no skip, pause-on-gap, speed or waiting policy.

| Condition | Preserved semantics / assessment |
| --- | --- |
| Pointwise comparisons | Evaluate the actual recorded value, including the first observation after a gap. Missing/non-finite numeric values do not qualify. |
| Changed / RisingEdge / FallingEdge | Compare adjacent sequence observations, not reconstructed transitions inside missing time. The exact transition time between observations is unknown. Sequence adjacency is required; timestamp cadence is not currently a separate guard. |
| Rate of change | Difference over the actual elapsed lookback duration: an average across the observation window, not a measured instantaneous rate inside an unobserved interval. Missing/non-finite values clear lookback; backward time resets state. |
| Hold / flatline | Missing/non-finite conditional values and backward time reset history. A large positive interval does **not** reset it. New characterization tests reproduce time qualification across that interval in both forward and reverse hit navigation. This is not evidence that the condition remained continuously true while observations were absent. |
| Frozen row | Compares actual row values and measures elapsed time from the anchor. It has its own existing reset/qualification rules; chart continuity is not silently imposed on it. |
| Missing data: recording scope | Compares the actual adjacent elapsed interval with the user's duration threshold, independently of chart cadence. |
| Missing data: channel scope | Tracks elapsed time since the last present typed value, firing once when the run exceeds the user threshold. It uses existing typed absence semantics, not an added chart-specific invalid-value rule. |

**Separate correctness task:** decide and version continuity requirements for duration-based hold/flatline (and review frozen-row duration). A targeted correction would reset only continuity-requiring histories at authoritative recording boundaries while preserving pointwise comparisons, adjacent-observation edge semantics and explicit missing-data thresholds. This feature does not silently redefine existing operators. The forward/reverse characterization tests document the current concern rather than endorsing unobserved time as continuous evidence.

## Validation and measured results

Commands below use the repository root unless a working directory is stated. The checks are targeted, not a claim that every repository test was run.

| Validation | Result |
| --- | --- |
| Visual Studio solution build | Passed. |
| `npm run build` in `src\MetricBreak.Web` | Passed; existing large-chunk warning remains. |
| `npm run lint` in `src\MetricBreak.Web` | Passed with 0 errors and 9 existing hook-dependency warnings. |
| `dotnet test tests\MetricBreak.Domain.Tests\MetricBreak.Domain.Tests.csproj --no-restore --filter "FullyQualifiedName~MetricBreak.Domain.Tests.Anomalies\|FullyQualifiedName~RecordingContinuityTests\|FullyQualifiedName~RecordingGapSemanticsTests\|FullyQualifiedName~StatefulBreakpointEvaluatorTests\|FullyQualifiedName~MissingDataBreakpointTests\|FullyQualifiedName~ReplaySessionBreakpointTests\|FullyQualifiedName~CsvCatalogScannerTests" --verbosity quiet` | 196 passed, including 122 anomaly tests and 17 new continuity/semantics cases: exact thresholds/regularity, insufficient/irregular cadence, duplicates, reversals, decimal/large durations, boundary lookup, cancellation, preview persistence and preserved breakpoint navigation. |
| `dotnet test tests\MetricBreak.Api.Tests\MetricBreak.Api.Tests.csproj --no-restore --filter "FullyQualifiedName~RecordingContinuityTests\|FullyQualifiedName~ChannelOverviewTests\|FullyQualifiedName~InvestigationBookmarkEndpointTests.ExportWorkbook_BreaksChartsAtRecordingBoundaries\|FullyQualifiedName~InvestigationBookmarkEndpointTests.Export_WritesOneSheetPerBookmarkUsingTheSavedWindow" --verbosity quiet` | 7 passed: no anomaly scan required, cached classification, exact metadata, edge ranges, forward/reverse stepping, overview and export. |
| `npx vitest run --maxWorkers=1 chartSamplingGaps recordingChartFormatting recordingChartOptions useChartSampleLoading useChartCursorSync StateTransitionTimeline BreakpointHitTimeline RecordingChartPaging RecordingChartStageView InvestigationChartView TriageMiniChart` in `src\MetricBreak.Web` | 53 passed: sequence spacing, both themes, combined channel dropouts/shared gaps, real boundary values, sparse-render separators, stale sessions/windows, paging/stages, cursor-only option reuse and lifecycle. |
| `npx playwright test chart-sampling-gaps.spec.ts stacked-chart.spec.ts chart-lifecycle.spec.ts` in `src\MetricBreak.Web` | 4 passed, including measurement artifacts. |

The browser fixture reproduces the supplied `archive/samples/fracturing/fracking_telemetry_3hr.csv` boundary exactly: sample 7199 at `2026-11-22T09:59:59Z`, pressure 7976.3; sample 7200 at `2026-11-22T10:01:00Z`, pressure 7937.3. Tests verify a null at **7199.5**, unchanged endpoint values, a **1:1** adjacent-sample pixel-spacing ratio rather than 61:1, visible elapsed labels, exact evidence, inspection without seeking, and direct forward/reverse stepping. A second fixture covers multiple and page-edge gaps. No anomaly discovery is run. PNG screenshots of the first page, stacked gap inspection and overlay view plus JSON performance attachments are emitted under Playwright's output directory; screenshots were captured but not manually visually inspected.

### Performance evidence and limits

Visual Studio CPU/memory profiling of the existing 30-sample, one-gap range-lookup test measured one `Analyze` call at **15.9487 ms instrumented total**, with **25 allocations / 133,488 bytes including callees** in a separate memory run. Six `InRange` calls totaled **1.6391 ms**, allocating **472 bytes**. These are cold Debug-test measurements with profiler overhead, not steady-state latency or retained-memory estimates.

Chromium measurements use a 10,740-sample recording, two numeric channels and 5,000 actual samples per visible page. Five synchronous ECharts series updates per phase produced:

| Phase | Update times (ms) | Post-GC JS heap (bytes) |
| --- | --- | --- |
| Continuous page, stacked | 12.2, 15.5, 18.8, 14.5, 14.2 | 28,892,088 |
| One-gap page, stacked | 12.0, 11.9, 18.0, 16.1, 15.9 | 30,523,340 |
| One-gap page, overlay after navigation | 10.2, 13.4, 12.1, 12.9, 10.9 | 31,809,888 |

These time the ECharts update call, not import, React reconciliation, network loading or full end-to-end rendering. The pages differ in visible observations/cache state, and five samples are not a statistical regression study. Heap readings include the application, cache and test instrumentation; their increase is **not** a proof of either a leak or zero growth.

The existing lifecycle run retained one recording chart through five inspector/navigation cycles, disposed investigation/triage previews and replaced recording instances, and produced no disposed/unknown-series/zero-size errors. Its seven post-GC heap readings ranged from 21,139,868 to 26,568,180 bytes (delta 5,428,312 bytes). This is a bounded lifecycle check, not a long-session leak guarantee; native canvas/GPU memory and pathological high-density recordings remain unmeasured. No claim of zero memory growth or a statistically established performance improvement is made.
