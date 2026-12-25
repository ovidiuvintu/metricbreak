# Deterministic anomaly detection

MetricBreak provides robust profiling, four deterministic candidate detectors, a combined scanner, an on-demand replay-session API, and an Anomalies inspector tab. Scanning is opt-in and read-only; replay position changes only when the user jumps to a candidate. Preset thresholds and result scores are initial heuristics, not calibrated detection thresholds. Confidence is evidence strength, not the probability of equipment failure. Breakpoint proposals use existing breakpoint models and are never promoted automatically.

## Profiling contracts

- Profilers read `ITelemetryReader` in sequence order and do not modify samples. Channel profiling requires a numeric `ChannelDefinition` and reads the recording twice; it assumes repeated reads return the same samples. Missing values, absent channels, NaN, and infinities count as missing and are excluded from numeric statistics. Consecutive changes compare adjacent valid samples only; a missing or invalid sample breaks the chain. An empty or entirely missing channel has unavailable numeric statistics and is not constant.
- Mean uses an incremental update; population standard deviation uses a second pass with scaled squared deviations to avoid overflow. Even medians average the two middle values. Median and MAD are exact for at most 8,192 valid values; above that they are approximations computed from the same deterministic, fixed-size reservoir. There is no guaranteed approximation error, especially for rare or adversarially ordered data. The result exposes `QuantilesAreApproximate`. Mean, counts, extrema, and standard deviation use all valid values, not the reservoir.
- Cadence uses nanosecond timestamps and adjacent intervals in recording order. Duration is the difference between the earliest and latest timestamp, or unavailable for an empty recording. Positive intervals contribute to cadence; zero and negative intervals do not. Duplicate count is the number of samples whose timestamp appeared earlier anywhere in the recording; out-of-order count is the number of negative adjacent intervals. Interval extrema are exact. The median is exact for at most 8,192 positive intervals and otherwise uses a deterministic reservoir, indicated by `MedianIsApproximate`. A single positive interval is sufficient; with none, interval statistics are unavailable. Decimal arithmetic represents differences across the full signed 64-bit timestamp range, including half-nanosecond even medians.
- Quantile storage is bounded at 8,192 values per profiler invocation; exact duplicate counting additionally requires memory proportional to the number of distinct timestamps. Profiling polls cancellation at least every 1,024 samples and before returning. Floating-point results remain subject to IEEE 754 rounding; an absolute deviation exceeding the finite `double` range may be infinite.

## Standalone dropout evidence

`DropoutDetector` emits typed evidence through a callback; the combined scanner turns that evidence into ranked suggestions. Channel detection groups adjacent missing, null, NaN and infinite numeric values, preserving observed sequence numbers and reporting a recovery sample when available. Duration is unavailable if timestamps move backwards during the episode. Recording-gap detection uses a previously computed cadence profile and requires at least eight positive intervals, with at least 80% within 20% of the median. It reports positive intervals strictly greater than the preset multiplier and avoids large jumps adjacent to a backwards timestamp, where ordering is ambiguous. Missing sample counts are estimates, not fabricated samples. Gaps near reordered timestamps and genuinely irregular recordings may be missed. The detector polls cancellation at least every 1,024 reads and assumes telemetry remains unchanged across its passes. A callback can have received partial evidence before cancellation or an error; callers must discard it if an operation does not complete.

The generated `anomaly-regression.csv` test checks the planted 30-sample treating-pressure dropout at 760–789 and 12-sample estimated recording gap before 950. Other standalone detectors are described below; the scanner combines their evidence without changing the source recording.

## Standalone spike evidence

`SpikeDetector` emits candidates through a callback, not finalized anomaly suggestions. It examines up to 16 valid samples on each side, excluding the candidate itself, and requires at least six per side. These limits are validated options (`SpikeBaselineWindowSize` 2–256, `SpikeMinimumBaselineSamplesPerSide` 2 through the window size). It computes each side's median and MAD separately. When both side MADs are meaningful, the candidate must be above both or below both and exceed the preset modified Z-score threshold on **both** sides. When a side MAD is unavailable or too small to represent, a value differing from both side medians remains eligible; a numerical floor is not substituted as noise. Thresholds are 5.0 (Conservative), 3.5 (Balanced), and 2.8 (Sensitive). This two-sided check helps avoid reporting sustained shifts and drift as spikes. Neighboring candidates may still influence either window, so sufficiently long episodes can be missed.

A usable pooled MAD keeps the existing modified Z-score, `0.6745 * (value - median) / MAD`. If MAD is unusable, statistical scale resolution tries IQR divided by 1.349, then a sufficiently recurring nonzero adjacent increment from the bounded channel profile; when both alternatives are supported, it uses the larger. Floating-point spacing only rejects scales too small to resolve. If no statistical scale is supportable, the modified Z-score and scale remain unavailable rather than becoming an arbitrary ratio. Evidence records the method and support count when available. The scorer uses the resolved scale for severity and lowers confidence for fallback estimates; if no scale exists it uses the bounded threshold fallback and reduced confidence. These scores are deterministic heuristics, not probabilities or operational criticality. The recurring increment is not a calibrated noise distribution or sensor resolution.

Each side stops at an invalid value, a backwards timestamp, or an interval strictly above the median positive cadence times the preset sampling-gap multiplier. Duplicate timestamps remain valid. The detector profiles cadence if it is not supplied; if no positive cadence is available, positive gaps cannot be identified. Sparse or irregular cadence can therefore cause missed findings or false boundaries. Candidates without enough uninterrupted samples on both sides, including near recording ends, are not reported. Adjacent qualifying candidates merge only when their directions agree and no boundary intervenes; the highest value for an upward episode or lowest for a downward episode is the peak, with earliest ties retained. Reported candidates are not proof of failure; absence of candidates does not prove a recording is healthy. Each candidate uses bounded temporary memory and at most `O(W log W)` work per sample for window size `W`. Cadence profiling adds its documented recording-wide memory costs. Callers must discard callback results if detection is cancelled or throws.

A regression test checks the planted five-sample negative pressure glitch at 600–604 in `tests/fixtures/recordings/anomaly-regression.csv`; this is not a comprehensive false-positive or calibration study.

## Standalone flatline evidence

`FlatlineDetector` reports candidates through a callback, with no finalized score, confidence, or breakpoint. It profiles the numeric channel and cadence unless supplied by the caller. Entirely constant or missing channels do not generate candidates. It maintains a window of 32 preceding adjacent valid differences, clearing it across missing or non-finite values, backwards timestamps and positive intervals exceeding the preset cadence multiplier. Duplicate timestamps are retained. The channel must have at least six nonzero, finite changes in that preceding window. For each new candidate anchor, the tolerance is the greater of 2% of the median of those nonzero changes and two floating-point representable steps at the anchor. Samples remain in a run while within that tolerance of the first value, like the existing stateful flatline breakpoint's anchor concept. The initial values and percentages are heuristic defaults and require calibration.

A run must contain at least 30, 10, or 5 samples for Conservative, Balanced, or Sensitive sensitivity respectively. Evidence includes sequence and timestamp boundaries, the first qualifying sequence, anchor, count, elapsed time, tolerance, and prior variability. Stable values at zero are not automatically discarded: a shutdown or quantized process can therefore produce a candidate, and this evidence alone cannot distinguish legitimate operation from a stuck sensor. No fault probability, severity, or operational criticality is implied. Long legitimate plateaus, sparse or very small variations, and cadence changes can lead to false positives or missed findings. Without a positive cadence, unexpected positive gaps cannot be recognized. The callback may have received partial results before cancellation or an error; callers must discard them if detection fails. Quantized channels and runs starting without sufficient local history are particularly ambiguous. The detector uses bounded working memory, with up to 32 differences sorted per new anchor; cadence profiling has its separately documented memory cost.

The generated `anomaly-regression.csv` test checks the planted 150-sample wellhead-pressure freeze at 100–249; it is not a comprehensive false-positive or calibration study.

## Standalone step-change evidence

Algorithm version **2.3.2** fixes a continuity check omitted at the join between the new-baseline window and the persistence window. Confirmation now rejects a backwards timestamp or a gap above the existing cadence multiplier at that join, just as it does within each window. Duplicate timestamps and intervals equal to the gap threshold remain valid. Thresholds, scoring, and retention are unchanged. Suggestion identities change with the algorithm version; scans must be rerun to obtain corrected findings.

`StepChangeDetector` reports abrupt, persistent baseline transitions through a callback. On its own it does not create suggestions or assign severity/confidence; the combined scanner scores and ranks its typed evidence. It compares two adjacent robust windows (default 12 valid samples each), then confirms the new level across a further default eight samples. The window size (4–256) and persistence count (2 through window size) are validated, centralized options. A candidate with an available scale must exceed the preset normalized-deviation threshold (6.0 Conservative, 4.0 Balanced, 3.0 Sensitive). Each local comparison window resolves MAD converted to Gaussian-equivalent scale (`1.4826 * MAD`), then IQR converted by `1.349`; the larger supported local scale is used. It deliberately does not use a channel-wide recurring increment, because recurring operating transitions must not be treated as local noise. If neither local estimator is supported, the deviation remains explicitly unnormalized; compactness and persistence still apply. Numerical spacing is used only to reject unresolvable scales, never as an estimate of statistical noise.

Both baseline windows must be compact: every point must be within the greater of three MADs or one quarter of the baseline shift from that window median. Confirmation samples use the same compactness check around the new baseline. This is intended to reject ordinary periodic oscillation, transient pulses, and gradual ramps, but can miss gradual or noisy transitions and may still flag unusual periodic phases. The estimated transition sequence is the first sample in the new comparison window; confirmation follows the separate persistence window. Distinct transitions are found by resuming after confirmation, so transitions closer together than the windows and confirmation span can be missed. Windows and the boundary are not allowed to cross missing/non-finite values, backwards timestamps, or positive timestamp gaps larger than the median cadence times the sensitivity-specific gap multiplier. Duplicate timestamps are preserved; persistence duration can therefore be zero. If no positive cadence is available, gap-based boundaries are unavailable. A callback can have received partial results before cancellation or an error; discard them if detection fails. Evidence records both baseline medians/MADs, shift magnitude, percentage when defined, normalized deviation, transition/confirmation positions and persistence duration. Extreme-value absolute differences can be infinite when the true result is outside finite `double` range.

In the Anomalies tab, expanded sudden-change details explain the baseline shift, event and confirmation samples, window sizes, and selected scale when available; the complete evidence remains available under Technical details (JSON). `PreviousBaseline` and `NewBaseline` are the medians of adjacent comparison windows. `PreviousMedianAbsoluteDeviation` and `NewMedianAbsoluteDeviation` (MAD) describe spread around those medians. `PercentageDifference` is the signed shift relative to the old median and is unavailable when that baseline is zero or the result cannot be represented. `Direction` is an enum (`0` upward, `1` downward). `PersistenceSampleCount` is the number of later samples checked after the new baseline window, and `PersistenceNanoseconds` is the elapsed time from the transition sample to the final confirming sample; duplicate timestamps can therefore make this zero. `NormalizedDeviation` is null when no statistical scale is supportable; otherwise it is the absolute shift divided by that scale. `StatisticalScale` and `ScaleMethod` identify the selected scale and estimator, while `ScaleSupportCount` records the local baseline samples supporting it. Step-change normalization does not use the channel-wide recurring-increment estimate. These fields are statistical evidence, not probability, confidence, or severity scores.

Tests cover upward/downward and multiple transitions, sensitivity thresholds, clean sine/noise, ramps, pulses, missing values, gaps, duplicate/backwards timestamps, zero baselines, extreme magnitudes, cancellation, and source immutability. These tests are synthetic and do not establish detector calibration or scanner-level performance.

## Identity and results

A suggestion ID is uppercase SHA-256 over a versioned, length-prefixed UTF-8/binary encoding of recording ID, algorithm version, preset, scope, channel ID, anomaly type, and inclusive start/end/trigger sequences. Integer fields use fixed little-endian encoding and GUIDs use canonical `N` text. Enum numeric values are part of the identity format and must not be renumbered. Timestamps, localized text, scores, and execution time are not identity fields. Sequence identifiers distinguish samples that have identical timestamps. Results copy the suggestion collection and verify that each suggestion belongs to the scan. Truncated results require the maximum severity across all findings, including omitted ones; timing is not part of the result.

## Combined anomaly scan

`AnomalyScanner.Scan` profiles recording cadence once and each numeric channel once, then runs the dropout, spike, flatline and step-change detectors with those shared profiles. Channel detection runs in parallel only for readers implementing `IConcurrentTelemetryReader`, which promise safe concurrent reads and stable samples during a scan; other readers run sequentially. The built-in snapshot readers opt in. It includes recording-wide timestamp-gap evidence, preserves sample sequence boundaries (including duplicate timestamps), leaves the input reader untouched, and throws on cancellation rather than returning a partial result. Optional progress reports stages and monotonically increasing completed-channel counts; progress callbacks and reader errors propagate, potentially within `AggregateException` during parallel detection.

The API exposes this on demand for an open replay session at `POST /api/sessions/{sessionId}/anomaly-scan`. Its JSON body accepts an optional `sensitivity` (`Conservative`, `Balanced`, or `Sensitive`) and `maximumSuggestions` (1–10,000); omitted values use Balanced and 1,000. Optional noise filters are off by default and preserve algorithm **2.3.2** results when omitted: `minimumSpikeDelta`, `minimumStepDelta`, `minimumFlatlineDurationNanoseconds`, `suppressIdleFlatlines` with `idleFlatlineMagnitude`, and `activeStateGate` (`clauses` of numeric channel comparisons plus optional `transitionGraceNanoseconds`). Spike and step floors use each channel's own units and are not comparable across mixed units. The gate is an AND of numeric clauses; missing gate values count as inactive. Spikes, step changes, and flatlines whose trigger sample is inactive or inside the grace window are omitted. Dropouts and recording gaps stay ungated as data-quality findings. `SuppressedSuggestionCount` reports findings hidden by these optional filters. Remaining findings keep the same identities. The response includes scan counts and truncation metadata, ranked suggestions, a concrete `evidenceType` plus its structured evidence payload, and any compatible optional breakpoint proposal. Unknown sessions return 404 and invalid options return 400. Scans are not persisted and do not alter the replay position or recording samples; the request cancellation token is passed to the scanner. The replay inspector's Anomalies tab calls this endpoint on demand, supports cancellation, requests up to 100 ranked suggestions and an opt-in cross-channel episode view, and lets users jump to a finding's trigger sample or an episode boundary using the existing replay seek behavior. The inspector shows the first five returned episodes or findings until **Show additional** is chosen. Episode cards label **Single channel** or **Multiple channels** from temporal grouping only. See the README's automated anomaly discovery section for the grouping policy and separate processing/display truncation. Existing clients that omit `includeEpisodes` retain the original response.

The scanner computes normalized heuristic severity and confidence for detector evidence and carries the immutable typed evidence on each suggestion. Scores are bounded to [0, 1], are used for deterministic ranking, and are not calibrated probabilities. Results retain at most `AnomalyScanOptions.MaximumSuggestions` (default 1,000; supported range 1–10,000). Retention reserves roughly half the requested slots for global leaders, then prefers one representative per anomaly type, a recording-level representative, and up to four findings per channel in deterministic channel order; remaining slots are filled by global rank. Each retention pool is independently bounded, so type and channel representatives do not need to be among global leaders. Every returned set is capped by the requested maximum, including limits smaller than the number of anomaly types. Within the selected set, suggestions are ordered by descending severity, descending confidence, ascending start sequence, then identity. `TotalSuggestionCount`, per-type eligible counts, recording-level counts, and `MaximumSeverity` cover finalized eligible episodes before result selection; returned counts describe the selected suggestions. Filters apply before scoring/retention, and filtered scans rerun detection. Detectors finalize episodes before reporting evidence; the scanner does not invoke `AnomalyCoalescer`, whose standalone identity-deduplication helper is not a second scanning stage. Suggestion and breakpoint IDs are deterministic. Spike and step proposals use a midpoint threshold, flatline proposals use a stateful flatline condition, and missing-data proposals are offered only when a positive duration is measurable. These are optional starting points, not confirmed faults or automatic breakpoint changes. No findings do not imply a healthy recording.

Severity and confidence formulas are intentionally detector-specific, monotonic summaries of evidence and preset thresholds. They have not been calibrated against an operationally labeled corpus. Review the structured evidence and underlying samples before acting on a suggestion. The profile-only benchmark excludes detector execution; the separate scanner benchmark includes profiling and result construction, but synthetic benchmark timings do not establish a production runtime target.

## Create a breakpoint from a finding

Supported findings offer **Create breakpoint**, opening the existing breakpoint editor with the backend proposal. Numeric spikes preserve the greater-than or less-than direction and proposed midpoint threshold; frozen signals use the stateful flatline mode, tolerance, sample window, and minimum hold samples; sudden changes use the proposed directional threshold with sample persistence. Missing channel values and recording-wide gaps use the existing duration-based missing-data condition when a positive duration is available. No threshold or baseline is reconstructed in the browser. Proposals are approximate conditions for similar behavior, not exact statistical detector equivalents; trigger positions can differ.

Review and edit the channel, operator, threshold, sample hold, duration, tolerance, or window before confirming. Opening or cancelling does not call the creation endpoint, move replay, or alter findings and filters. Confirming uses the normal breakpoint endpoints, enabled defaults, validation, collection refresh, and investigation persistence. Unlike manual missing-data creation, promoted creation does not automatically run to the next hit. API errors remain visible in the editor without discarding edits; the existing mutation guard blocks concurrent submissions. Session-bound drafts reject saving to a different or closed session. Findings without compatible proposals remain navigable without a creation action. Lightweight persistent anomaly provenance is deferred because the breakpoint schema has no metadata field.

Compatibility limitations: the current breakpoint model has no editable name field, so promoted breakpoints retain the usual channel/operator labels rather than adding a naming schema. A CSV can be imported and an investigation saved without a project; breakpoint creation itself only needs an open session. These are unmet parts of the broader promotion specification, not new restrictions imposed by promotion. The response/API/domain models and detection algorithm version are unchanged.

Promotion validation: 14 focused frontend tests passed for proposal decoding, channel identity, unsupported findings, editor prefill/edit/cancel, and retained errors with pending submission disabled. The selected API anomaly/breakpoint suite passed 65 tests; the workspace and frontend production builds passed. One Playwright workflow passed: discover a sudden change, edit and create its condition without moving replay or clearing filters, find sample 307, save and reopen the investigation, and execute the restored breakpoint. ESLint reported no errors and ten existing hook-dependency warnings; the production build retained its large-chunk warning. Dashboard-level stale-session and repeated-save integration tests, and a promotion-specific reverse-navigation end-to-end test, remain coverage gaps.

## Finalized episode counts

The detector review found no duplicate-identity emissions in the current scan path: spike and flatline state machines flush each active run once; channel dropouts flush each contiguous invalid run once; step detection resumes after confirmation; recording gaps are reported once per adjacent sequence pair. Normal recovery, opposite spike directions, and detector-specific boundaries preserve independent episodes. Overlapping findings of different types are separate observations, not one inferred equipment incident. No generic adjacency merging or global identity cache is added. The existing standalone `AnomalyCoalescer` remains unchanged and unused by scanning.

- `DetectedSuggestionCount`: finalized distinct episodes across the recording, before filters.
- `ChannelCountsByType`: episodes after channel selection, before type filtering; All channels includes recording-level gaps.
- `TotalSuggestionCount` / `EligibleSuggestionCount` / `EligibleCountsByType`: episodes matching both filters, before retention.
- Returned counts: distinct retained episodes. `OmittedSuggestionCount` is exactly the matching total minus the returned count; `Truncated` means this difference is positive. Filtered-out episodes are not omissions.
- Recording-level counts describe matching recording-scope episodes, separately from channel episodes. `MaximumSeverity` includes omitted eligible episodes and is null for an empty eligible result.

The result constructor now rejects repeated returned identities and explicit per-type eligible counts smaller than their returned counts. It does not silently merge inconsistent evidence. Validation storage is proportional only to the bounded returned collection. Legacy callers may omit per-type counts; those omitted counts remain unavailable (zero), while scanner responses always provide complete counts. This is a result-validation and documentation correction, not a change to episode boundaries or identity: the algorithm stays **2.3.2**. The inspector already uses findings rather than raw-emission terminology and needs no new controls.

Count regression validation: 80 missing runs with limit 100 return 80 episodes, zero omissions, and no truncation; 150 runs with limit 100 return 100 episodes, 50 omissions, and truncation; limit 150 returns all 150. Filtering onto a different channel retains the recording-wide detected total but reports zero matching episodes and no truncation. Duplicate timestamps preserve exact dropout triggers. Separate recording-gap episodes and all four type-filtered views preserve count and evidence semantics. These scan counts were already correct before the constructor fix; the demonstrated defects were acceptance of duplicate returned identities and inconsistent explicit per-type counts, not fragmented detector output.

Executed validation: `dotnet test tests\MetricBreak.Domain.Tests\MetricBreak.Domain.Tests.csproj --no-restore --filter "FullyQualifiedName~Anomalies"` passed 125 tests, including the two mixed-anomaly fixtures and their unchanged injected-event assertions. `dotnet test tests\MetricBreak.Api.Tests\MetricBreak.Api.Tests.csproj --no-restore --filter "FullyQualifiedName~AnomalyScanEndpointTests"` passed three tests, including the bundled synthetic three-hour recording. New unrelated server-load telemetry tests passed as part of the domain suite. The later paired performance comparison is documented below.

## Reproducible benchmarks

Profile-only baseline, from the repository root:

```powershell
dotnet run --project benchmarks\MetricBreak.Benchmarks --configuration Release --no-restore -- --anomaly-profiling
```

Full scanner and individual detector timings on clean and synthetic anomaly-heavy telemetry:

```powershell
dotnet run --project benchmarks\MetricBreak.Benchmarks --configuration Release --no-restore -- --anomaly-scan
```

The profile-only benchmark constructs 100,000 in-memory samples and 20 numeric channels before measurement, warms up once, then profiles all 20 channels and cadence three times. It reports process-wide allocated bytes and elapsed time separately for channel and cadence profiling. Input construction, validation, and CSV parsing are excluded; it does not measure a complete anomaly scanner. Remove `--no-restore` if dependencies have not yet been restored.

Example on an Intel i7-1165G7, Windows 10.0.26300, .NET SDK 11.0.100 targeting .NET 10 (Release):

| Iteration | Channel profiling | Cadence profiling | Total | Total allocated |
|---|---:|---:|---:|---:|
| 1 | 341.05 ms | 20.81 ms | 361.86 ms | 7,484,744 bytes |
| 2 | 312.45 ms | 26.26 ms | 338.71 ms | 7,484,744 bytes |
| 3 | 320.40 ms | 16.04 ms | 336.43 ms | 7,484,264 bytes |

These profiling-only measurements are local observations, not a performance guarantee. The separate `--anomaly-scan` mode reports full-scan and per-detector elapsed time, process-wide allocations and finding counts for clean and synthetic anomaly-heavy 5,000-sample, four-channel recordings. Individual detector measurements reuse precomputed cadence and channel profiles; complete-scan measurements include profiling and result construction. It also measures cancellation after the first completed channel. Those synthetic benchmark timings are not a performance guarantee or calibration study.

## Paired 100k x 20 comparison

A local follow-up compared `bdf3f661d845b68389a03390894319aae2a960a5` (before, algorithm 2.3.1) with `3fc9a217b8c76b4ee4d8f25ec2b190ee495ff72c` (after, 2.3.2). The main working tree was clean at the latter revision. Both domain assemblies and the same temporary harness were freshly rebuilt in Release, targeting .NET 10.0.15 with SDK 11.0.100, on Windows 10.0.26300, Intel i7-1165G7 (4 cores, 8 logical processors; `Environment.ProcessorCount` 8). The inherited runtime environment included `DOTNET_gcConcurrent=0`, `DOTNET_GCHeapCount=2`, `DOTNET_GCNoAffinitize=1`, `DOTNET_TC_CallCountThreshold=1000`, `DOTNET_ThreadPool_UnfairSemaphoreSpinLimit=0`, `DOTNET_MULTILEVEL_LOOKUP=0`, `COMPlus_ThreadPool_UsePortableThreadPool=0`, and `COMPLUS_FusionEnableForcedFullClosureWalk=1`.

There were four paired batches per workload, five measured scans per version per batch (20 per version/workload). Each version/workload/batch ran in a separate process, constructed and validated input before timing, warmed up once, and forced full GC before each scan. `Stopwatch` measures the complete scan including profiling, detection, retention and result construction. `GC.GetTotalAllocatedBytes(true)` measures process-wide allocations during each scan; it is not retained memory or peak heap. The reader permits parallel scans and no progress callback was used. Both workloads use 100,000 rows, 20 channels, Balanced defaults, no filters, one-second intervals, and `maximumSuggestions: 1000`. Batch version order was before/after, after/before, before/after, after/before; workload order was heavy/independent, independent/heavy, heavy/independent, independent/heavy. Runs were sequential on a shared machine, not isolated from background load.

The heavy generator reproduces the checked-in `CreatePrimaryReader` mode 2 with 3% seeded missing values. It produced 58,678 findings, matching the documented primary workload. The independent generator was reconstructed from the episode-count test's two missing samples followed by recovery, repeated every 100 samples on every sinusoidal channel: 20,000 distinct dropout episodes. The earlier temporary harness is unavailable, so its independent workload, and exact equivalence to its heavy workload beyond the available evidence, cannot be verified. Earlier single-run medians supplied for context were heavy 1,372.7/1,566.1 ms and independent 1,663.1/1,908.8 ms; they must not be treated as directly comparable to this reconstruction. Unlike the checked-in primary benchmark, this harness does not run a peak-heap sampler.

### Results

The table lists the five elapsed times in run order, and the median allocation for each batch in bytes. B = before, A = after. Each row represents a paired batch; all scans within a workload had identical detected/eligible/returned/omitted counts: heavy **58,678/58,678/1,000/57,678**; independent **20,000/20,000/1,000/19,000**.

| Workload | Batch | Order | B elapsed ms | A elapsed ms | Median allocated B / A (bytes) |
|---|---:|---|---|---|---:|
| Heavy | 1 | B/A | 1375.370, 1358.877, 1405.751, 1462.515, 1426.763 | 1326.250, 1284.542, 1306.407, 1312.891, 1249.226 | 166664096 / 166779992 |
| Heavy | 2 | A/B | 1344.687, 1317.707, 1374.561, 1324.213, 1305.367 | 1413.016, 1365.918, 1371.344, 1358.380, 1322.575 | 166665504 / 166733168 |
| Heavy | 3 | B/A | 1411.711, 1396.105, 1410.659, 1391.894, 1536.030 | 1425.622, 1466.531, 1413.104, 1349.670, 1380.900 | 166567880 / 166815032 |
| Heavy | 4 | A/B | 1464.735, 1445.899, 1412.674, 1421.438, 1365.152 | 1332.035, 1513.548, 1446.768, 1467.625, 1482.138 | 166604592 / 166787128 |
| Independent | 1 | B/A | 1493.134, 1436.756, 1470.685, 1483.287, 1680.700 | 1745.858, 1608.751, 1532.144, 1584.015, 1507.981 | 128140544 / 128195136 |
| Independent | 2 | A/B | 1520.287, 1596.797, 1481.802, 1404.621, 1425.738 | 1528.915, 1524.062, 1458.126, 1513.032, 1548.345 | 128158512 / 128224984 |
| Independent | 3 | B/A | 1620.085, 1635.250, 1491.980, 1473.270, 1461.942 | 1555.540, 1441.695, 1464.209, 1466.022, 1439.883 | 128172328 / 128228040 |
| Independent | 4 | A/B | 1580.695, 1596.199, 1536.948, 1555.453, 1510.725 | 1715.116, 1572.357, 1522.011, 1502.750, 1528.973 | 128134144 / 128200016 |

Per-batch allocation ranges, B / A, in bytes:

| Workload | Batch | B range | A range |
|---|---:|---:|---:|
| Heavy | 1 | 166609088–166747584 | 166693208–166830344 |
| Heavy | 2 | 166511592–166724080 | 166620288–166798440 |
| Heavy | 3 | 166538056–166612624 | 166763320–166847544 |
| Heavy | 4 | 166573232–166717288 | 166638432–166817072 |
| Independent | 1 | 128040152–128242776 | 128066584–128314288 |
| Independent | 2 | 128105448–128231128 | 128065672–128320568 |
| Independent | 3 | 128081064–128269024 | 128067552–128270864 |
| Independent | 4 | 127985944–128137272 | 128100320–128324512 |

Aggregate medians pool all 20 scans per cell; standard deviation is the sample standard deviation, not an estimate of batch-to-batch uncertainty. Allocations report the median and full observed range in bytes.

| Workload / version | Median ms | Mean ms | SD ms | Range ms | Median allocated bytes | Allocation range bytes |
|---|---:|---:|---:|---:|---:|---:|
| Heavy B | 1400.928 | 1397.605 | 55.718 | 1305.367–1536.030 | 166610856 | 166511592–166747584 |
| Heavy A | 1368.631 | 1379.424 | 71.977 | 1249.226–1513.548 | 166778120 | 166620288–166847544 |
| Independent B | 1501.930 | 1522.818 | 75.188 | 1404.621–1680.700 | 128137208 | 127985944–128269024 |
| Independent A | 1526.488 | 1537.989 | 80.333 | 1439.883–1745.858 | 128218668 | 128065672–128324512 |

Pooled median changes were **−2.31% heavy** and **+1.64% independent**; allocation medians increased 0.100% and 0.064%, respectively. Heavy batch median differences (A minus B) were −99.344, +41.705, +2.445 and +46.187 ms; independent differences were +100.728, +42.260, −27.771 and −26.480 ms. These are not independent scan pairs, and the four process-level pairs are too few to establish a confidence interval or exclude a smaller regression. GC counts during measured heavy scans varied between 1 and 9 Gen 0, 0 and 2 Gen 1, and 0 Gen 2; independent scans showed 1 or 2 Gen 0, 0 or 1 Gen 1, and 0 Gen 2.

**Acceptance:** the 4,000 ms median budget is met for both versions and workloads; every observed scan was below it. The previously reported roughly 14–15% slowdown was not reproduced in these pooled results, but this does not prove that a material regression is absent: the reconstructed independent workload differs in unknown ways and the batch differences are noisy. Regression acceptance therefore remains **inconclusive**, separate from the budget pass. No persistent slowdown of the earlier magnitude was established, so conditional CPU profiling was not undertaken; no source-level cause is claimed. These synthetic measurements do not establish production performance.

### Reproduction of this comparison

From the repository root in PowerShell, create detached worktrees and save the two files below at the indicated paths. The temporary harness was removed after measurement; its SHA-256 was `2860186C18D0E225D4D6B029DC5BAADB8C63300D961AB835C2230920DDCB47F7` (file encoding and line endings affect this hash). Use an otherwise idle machine and record runtime settings; they influence the results.

```powershell
git worktree add --detach artifacts\anomaly-perf-session\before bdf3f661d845b68389a03390894319aae2a960a5
git worktree add --detach artifacts\anomaly-perf-session\after 3fc9a217b8c76b4ee4d8f25ec2b190ee495ff72c
# Save Harness.cs below once in artifacts\anomaly-perf-session\.
# Save PerfSession.csproj below in benchmarks\PerfSession\ within EACH worktree.
dotnet build artifacts\anomaly-perf-session\before\benchmarks\PerfSession\PerfSession.csproj -c Release -t:Rebuild --nologo
dotnet build artifacts\anomaly-perf-session\after\benchmarks\PerfSession\PerfSession.csproj -c Release -t:Rebuild --nologo
foreach ($batch in 1..4) {
    $versions = if ($batch % 2 -eq 1) { @('before','after') } else { @('after','before') }
    $workloads = if ($batch % 2 -eq 1) { @('heavy','independent') } else { @('independent','heavy') }
    foreach ($workload in $workloads) {
        foreach ($version in $versions) {
            Write-Host "batch=$batch version=$version workload=$workload"
            dotnet "artifacts\anomaly-perf-session\$version\benchmarks\PerfSession\bin\Release\net10.0\PerfSession.dll" $workload
        }
    }
}
# After retaining results, remove only these two worktrees and the session directory:
git worktree remove --force artifacts\anomaly-perf-session\before
git worktree remove --force artifacts\anomaly-perf-session\after
Remove-Item -Recurse -Force artifacts\anomaly-perf-session
```

`PerfSession.csproj` (identical in both worktrees):

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>enable</Nullable>
  </PropertyGroup>
  <ItemGroup>
    <ProjectReference Include="../../src/MetricBreak.Domain/MetricBreak.Domain.csproj" />
    <Compile Include="../../../Harness.cs" Link="Program.cs" />
  </ItemGroup>
</Project>
```

`Harness.cs` (CSV columns: workload, iteration, elapsed milliseconds, allocated bytes, detected, eligible, returned, omitted, Gen 0, Gen 1, Gen 2):

```csharp
using System.Diagnostics;
using System.Globalization;
using MetricBreak.Domain.Anomalies;
using MetricBreak.Domain.Recordings;
using MetricBreak.Domain.Tests.TestDoubles;

CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
var workload = args[0];
var channels = Enumerable.Range(1, 20).Select(i => new ChannelDefinition(
    Guid.Parse($"50000000-0000-0000-0000-{i:D12}"), $"Channel{i:D3}", "unit")).ToArray();
var random = new Random(1729);
var index = new ChannelIndex(channels.Select(c => c.Id));
var samples = new TelemetrySample[100_000];
for (var sequence = 0; sequence < samples.Length; sequence++)
{
    var values = new double?[channels.Length];
    for (var channel = 0; channel < channels.Length; channel++)
    {
        double? value = 100 + channel * 3 + Math.Sin(sequence * 0.013 + channel) * 2;
        if (workload == "heavy")
        {
            if (channel == 0 && sequence is >= 20_000 and < 20_030) value = 500;
            if (channel == 1 && sequence >= 55_000) value += 40;
            if (channel == 2 && sequence is >= 70_000 and < 70_060) value = 250;
            if (channel == 3 && sequence is 10_000 or 40_000 or 80_000) value += 300;
            if (random.NextDouble() < 0.03) value = null;
        }
        else if (workload == "independent")
        {
            if (sequence % 100 < 2) value = null;
        }
        else throw new ArgumentException("Unknown workload");
        values[channel] = value;
    }
    samples[sequence] = new TelemetrySample(sequence, new TelemetryTimestamp(sequence * 1_000_000_000L), index, values);
}
var reader = new InMemoryTelemetryReader(Guid.Parse("40000000-0000-0000-0000-000000000001"), samples);
var scanner = new AnomalyScanner();
var options = new AnomalyScanOptions(maximumSuggestions: 1000);
_ = scanner.Scan(reader, channels, options);
for (var iteration = 1; iteration <= 5; iteration++)
{
    GC.Collect();
    GC.WaitForPendingFinalizers();
    GC.Collect();
    var gen0 = GC.CollectionCount(0);
    var gen1 = GC.CollectionCount(1);
    var gen2 = GC.CollectionCount(2);
    var allocated = GC.GetTotalAllocatedBytes(precise: true);
    var start = Stopwatch.GetTimestamp();
    var result = scanner.Scan(reader, channels, options);
    var elapsed = Stopwatch.GetElapsedTime(start).TotalMilliseconds;
    allocated = GC.GetTotalAllocatedBytes(precise: true) - allocated;
    Console.WriteLine($"{workload},{iteration},{elapsed:F3},{allocated},{result.DetectedSuggestionCount},{result.TotalSuggestionCount},{result.Suggestions.Count},{result.OmittedSuggestionCount},{GC.CollectionCount(0)-gen0},{GC.CollectionCount(1)-gen1},{GC.CollectionCount(2)-gen2}");
}
```
