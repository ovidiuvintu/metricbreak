# Phase 2.9 anomaly ranking baseline

Historical report: measurements and implementation descriptions below record earlier ranking work. Current finalized-episode count semantics and detector review are documented in [Deterministic anomaly detection](anomaly-profiling.md#finalized-episode-counts); references below to raw-emission count limitations are historical, not the current public count contract. Filtered retrieval, diversity-aware retention, and result metadata are implemented. The current primary scan target is a median below 4 seconds; the latest 100k x 20 workloads meet it, though performance remains slower than the historical Phase 2.8 baseline.

## Reproduced detection baseline

At algorithm version 2.1.0, the Balanced scan of the bundled three-hour synthetic recording reported 1,975 detector emissions: 1,389 spikes, 433 flatlines, 150 step changes, and 3 dropouts. The global top 100 comprised 97 step changes and 3 spikes. The documented frozen-pressure flatline ranked 1,229th in the untruncated result. The pump-count reduction was detected. These are synthetic data and audit-based observations, not independent validation or equipment diagnoses.

The Phase 2.8 labeled synthetic Balanced baseline reported 13 expected and 13 matched episodes, 2 additional unmatched suggestions, 86.7% precision, 100% recall, and zero mean start localization error. The two unmatched emissions are not established false positives; labels cover injected episodes, not every statistically unusual or operationally meaningful behavior.

## Sustained-trend gap investigation

The current algorithm 2.2.0 was rechecked with `dotnet test tests\\MetricBreak.Domain.Tests\\MetricBreak.Domain.Tests.csproj --no-restore --filter "FullyQualifiedName~FracRecordingValidationTests.BalancedScanReportsEvidenceForDocumentedThreeHourEvents" --logger "console;verbosity=detailed"`. It passed. The full Balanced scan emitted 1,975 findings; within the audited ANOM-05 interval (sequences 8520-8940), it returned one two-sample Slurry_Rate_bpm spike at 8537-8538 and no Treating_Pressure_psi suggestion. The rate spike is a separate short event and is not evidence that the sustained pressure rise was detected. The logged pressure rose from 8,687.25 psi at sequence 8520 to 9,803.27 psi at 8610 (+1,116.02 psi over 90 seconds). The recorded audit identifies the broader 8520-8940 interval as a sustained screenout-like rise. This source is explicitly synthetic; this result validates a known pattern gap in that fixture, not real-world screenout performance.

The detector inventory in `AnomalyScanner.Scan` is spike, flatline, abrupt step-change, channel dropout, and recording-level sampling-gap detection; there is no sustained-trend detector. `StepChangeDetector` compares adjacent 12-sample medians, requires normalized deviation above the preset threshold, compact windows, and eight subsequent samples near the new level. Those are abrupt-level-shift criteria, not trend criteria. The separate per-boundary analysis documented for the fixture found no candidate in the interval exceeding the Balanced threshold of 4; at sequence 8560 the median shift was about 171.53 psi against MADs of 39.11 and 44.98 psi (normalized deviation about 2.57), and the continued rise does not satisfy the fixed-level confirmation assumption. Existing unit tests also explicitly reject a gradual synthetic ramp. These observations explain why lowering a step threshold alone would not add a persistence-aware trend model.

**Interpretation and next validation:** the expected screenout-like episode is a labeled event window, while scanner suggestions are statistical observations. Report the absent pressure candidate as a miss for this labeled pattern; do not infer that other unmatched findings are false alarms. Do not label every pressure trend as a fault. A separate trend capability should first be evaluated on documented rising and falling trends alongside benign drift, planned operating ramps, abrupt steps, plateaus, noisy signals, missing samples, and irregular cadence. Report episode detection, boundary localization, and unmatched observations separately; only classify false positives where ground truth explicitly labels negatives. Preserve the wording that a trend is not an equipment diagnosis.

## Root causes in the Phase 2.8 baseline

The zero-MAD spike scoring fallback divides absolute deviation by a numerical floor based on baseline magnitude, not an observed statistical noise estimate. Step-change normalization can similarly inflate deviations when robust variability is zero. Quantized channels often have zero local MAD, so small recurring level changes can saturate scores. The four detector-specific scoring formulas are heuristic and not calibrated as cross-type probabilities. Global score-only retention excludes lower-ranked types and channels. Filtering after truncation cannot recover omitted findings. Existing coalescing removes exact duplicate identities but does not generally combine adjacent episodes. TotalSuggestionCount currently counts detector emissions before retained-identity deduplication, not necessarily unique episodes; MaximumSeverity spans all eligible emissions.

Two previously tested score-only alternatives improved the frozen finding to rank 167 but had amplitude-ordering or baseline-offset trade-offs; neither was selected as a production remedy. These observations distinguish detection, scoring, and retention rather than asserting that all unmatched suggestions are false.

## Before-change performance

Command: `dotnet run --project benchmarks\MetricBreak.Benchmarks --configuration Release --no-restore -- --anomaly-scan`. One warm-up and five measured scans; .NET 10.0.15, Windows 10.0.26300, 8 processors available, Release. CPU model was not captured. Process-wide allocations and sampled managed heap are not exact retained or peak memory. Five iterations are insufficient for a reliable p95.

| Workload | Median ms | Observed p95 ms | Median allocated bytes | Max sampled managed heap bytes | Emissions / returned |
|---|---:|---:|---:|---:|---:|
| Clean, 100k x 20 | 1765.25 | 1814.32 | 103,538,288 | 294,922,112 | 0 / 0 |
| Typical, 100k x 20 | 1499.52 | 1530.15 | 129,594,120 | 303,486,264 | 20,244 / 1,000 |
| Anomaly-heavy, 100k x 20 | 1350.77 | 1404.12 | 168,437,552 | 321,663,784 | 58,678 / 1,000 |
| 30% missing, 100k x 20 | 1042.11 | 1047.84 | 529,701,944 | 273,772,112 | 419,446 / 1,000 |
| Larger, 100k x 100 | 8273.32 | 8503.17 | 696,675,816 | 1,304,522,656 | 196,306 / 1,000 |

The original 1.5-second median target and the provisional Phase 2.8 budget under 2 seconds were missed by the clean workload in these historical measurements. The active target is now under 4 seconds. These measurements do not separate scoring or retention costs, exact peak heap, or per-detector allocations.

## Production scoring update (2.2.0; validation in progress)

Zero-MAD spike evidence no longer normalizes absolute deviation by a numerical epsilon. It receives the detector-threshold reference score (0.5 with the current bounded saturating transform) and lower heuristic confidence because statistical variability could not be estimated. Zero-MAD step changes likewise use the threshold reference score, retain a bounded persistence contribution, and receive reduced confidence. This preserves detections from constant baselines without presenting a machine-precision floor as observed noise. Limitation: the degenerate fallback intentionally cannot distinguish magnitudes absent a measured scale; severity should be interpreted with evidence and confidence, not as calibrated cross-detector probability. Nondegenerate formulas remain heuristic pending realistic distribution validation.

## Filtered retrieval and diversity-aware retention (implemented; acceptance pending)

The scan endpoint accepts optional anomaly type and numeric channel ID filters. Filters apply before retention; a channel filter excludes recording-level findings. Counts and maximum severity reflect eligible detector emissions for that scan. Identities do not depend on filters. The current implementation reruns the full detection pipeline for each request; it does not cache results. The scan panel allows type-filtered rescans, while channel filtering is available through the API.

Retention keeps a bounded global ranking pool plus independent representatives by type, recording scope, and channel. Roughly half the result limit is reserved for global leaders; remaining slots prioritize one per type, a recording-level finding, and up to four per channel in deterministic channel order, then fill by global rank. A final cap ensures the response never exceeds `MaximumSuggestions`, including very small limits. Result/API metadata reports eligible and returned counts by type and recording scope, total and omitted emission counts, and maximum severity across all eligible emissions. Counts represent detector emissions, not deduplicated unique episodes. These rules improve representation but do not claim calibrated cross-type ranking or guarantee every channel appears when the result limit is small.

## Validation results (December 14, 2026)

Visual Studio Test Explorer: `MetricBreak.Domain.Tests` passed 614/614 and `MetricBreak.Api.Tests` passed 250/250. `npx vitest run src/features/recordings/AnomalyScanPanel.test.tsx` passed 5/5. `npm run build` passed; `npm run lint` passed with 10 hook-dependency warnings in unrelated recording and breakpoint components. The full `npm run test:run` run passed 155/158 tests; three unrelated tests in project selection, investigation explorer, and recording comparison timed out at the default five seconds, including in a rerun without the benchmark running. These timeouts are not treated as passing; the focused anomaly panel suite passed separately.

Post-change benchmark command: `dotnet run --project benchmarks\MetricBreak.Benchmarks --configuration Release --no-restore -- --anomaly-scan`. One warm-up and five measured scans on .NET 10.0.15, Windows 10.0.26300, 8 processors:

| Workload | Before median ms | Current median ms | Current observed p95 ms | Current median allocated bytes | Current emissions / returned |
|---|---:|---:|---:|---:|---:|
| Clean, 100k x 20 | 1765.25 | 1359.33 | 1368.97 | 103,537,680 | 0 / 0 |
| Typical, 100k x 20 | 1499.52 | 1871.53 | 1916.76 | 127,058,640 | 20,244 / 1,000 |
| Anomaly-heavy, 100k x 20 | 1350.77 | 1717.54 | 1770.69 | 165,244,544 | 58,678 / 1,000 |
| 30% missing, 100k x 20 | 1042.11 | 1323.94 | 1377.11 | 523,913,592 | 419,446 / 1,000 |
| Larger, 100k x 100 | 8273.32 | 9536.46 | 10029.57 | 691,677,768 | 196,306 / 1,000 |

All four 100k x 20 workloads meet the current 4-second reference target. In this rerun, medians are lower than the historical Phase 2.8 results by approximately 23% (clean), 25% (typical), 27% (anomaly-heavy), and 27% (missing); the 100-channel workload is about 16% slower. Timing varies across local runs, so these differences are observations, not a causal performance claim. Five iterations are not enough for reliable p95 estimates, and measurements are not production guarantees. Performance meets the revised target; remaining acceptance work is detector/scoring validation and broader suite reliability.
