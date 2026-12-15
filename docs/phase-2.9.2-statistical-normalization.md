# Phase 2.9.2: statistical normalization and low-variability scoring

## Status and scope

Measured against the repository's synthetic mixed-anomaly fixtures and bundled synthetic hydraulic-fracturing recording. This is a deterministic scoring correction, not independent industry validation, fault diagnosis, or a detector redesign. The original measurements below describe scanner version **2.3.0**; the subsequent extreme-value correction uses **2.3.1**. Existing detector types, result-selection policy, replay behavior, and breakpoint behavior remain in place.

## Root cause and prior behavior

An earlier Phase 2.8 implementation used `max(abs(baseline), 1e-12) * 1e-9` as a statistical denominator when MAD was zero. That number only protected arithmetic; it did not represent observed signal noise or measurement resolution. This could make quantized fluctuations appear exceptionally strong. The historical measurements and test-only alternatives are preserved in [Phase 2.8 anomaly validation](phase-2.8-anomaly-validation.md).

Before this change, the repository's 2.2.0 `AnomalyScorer` had already stopped using that numerical floor as a spike severity denominator: when a modified Z-score was unavailable, it used a bounded threshold fallback. The remaining coupled issues were that spike evidence and step-change normalization could still use numerical-floor-based strength, and an unavailable step scale could be represented as an enormous normalized ratio. The correction separates candidate eligibility, statistical scale, and ranking scores. Numerical spacing is now only a guard against scales smaller than representable floating-point resolution.

## Selected scale strategy

Spike evidence resolves a scale from the pooled local baseline, excluding the candidate sample:

1. Use MAD converted to a Gaussian-equivalent scale (`1.4826 * MAD`) when it is finite and exceeds two representable floating-point steps at the baseline median.
2. Otherwise use IQR divided by `1.349` when that scale is finite and representable.
3. Otherwise use a recurring nonzero adjacent increment from the channel profile when it has at least three exact matches and represents at least 20% of sampled nonzero increments. When both IQR and this recurring increment are supported, use the larger scale.
4. If none is supported, leave the scale and modified Z-score unavailable. Do not substitute epsilon as noise.

Channel profiles use a deterministic sample of at most 8,192 adjacent finite, nonzero increments. A single isolated candidate contributes at most its two boundary increments and cannot meet the recurrence minimum by itself. Recurrence describes a repeated observed step; it is not a calibrated measurement resolution, and exact matching can miss increments affected by rounding.

Step changes use only local comparison-window MAD or IQR. They intentionally do **not** use the channel-wide recurring increment: an operating-level transition may itself recur and must not be interpreted as baseline noise. If no local scale is supportable, `NormalizedDeviation` and `StatisticalScale` remain null, with `ScaleMethod=Unavailable`.

## Degenerate baselines, severity, and confidence

A spike against zero-MAD or otherwise unquantifiable local data remains eligible when it differs from both local medians. It is not assigned a fabricated modified Z-score. If a robust fallback scale is available, severity uses absolute deviation divided by that scale and the existing bounded saturation function. If no scale is available, the existing explicit threshold fallback gives severity 0.5; confidence is reduced to reflect the unavailable estimate. This preserves candidate visibility without claiming that the deviation is insignificant or giving every tiny deviation near-maximum severity.

When a scale is available, severity ordering follows normalized deviation. Confidence remains a separate bounded heuristic: it considers baseline sample count and reduces support for IQR, recurring-increment, and unavailable scales. Step confidence also reflects persistence and scale support. Neither score is a probability of equipment failure. Scores remain finite and within [0, 1].

Spike and step evidence expose the nullable statistical scale, estimator, and support count; spike evidence also retains nullable modified Z-score. No API/domain type names or enum values were renamed. Missing statistical measurements stay null rather than being encoded as invented numeric values.

Version 2.3.1 also represents an absolute spike or step difference that exceeds the finite `double` range as null in evidence, rather than emitting infinity and failing JSON serialization. These two evidence properties are now nullable; API consumers must accept null for such extreme values. When a step's absolute difference is unrepresentable but its normalized ratio is representable, normalization uses scaled operands. The step detector also computes its compactness and persistence allowance with scaled operands, so an overflowing difference does not grant an infinite tolerance. This change does not replace the source values. Suggestion identities change with the algorithm version.

A regression checks positive and negative baselines whose nonzero MAD is at floating-point resolution: unavailable scales produce bounded severity rather than a numerical-floor ratio. The two-ULP guard only identifies values too close to representable spacing; it does not prove that every larger MAD is a reliable measurement of noise. Further validation on independently labeled near-constant signals is still needed.

## Mixed-anomaly results

Each fixture has 7,000 samples, nine channels, and five injected episodes. The two scenarios are independently generated but share a deliberately crowded, quantized-background design; they are stress fixtures, not a prevalence study. In the immediate pre-change 2.2.0 baseline, the four non-small episodes occupied ranks 1–4 in the full results, and the small quantized spikes ranked 270 and 269. The exact ordering among ranks 1–4 was not archived. Bounded results apply the diversity-aware selection policy described below and are not necessarily prefixes of the full ranking. The still-earlier Phase 2.8 numerical-floor experiment had different results (small-spike ranks 1,215 and 1,017, with no labels in its top 1,000); those historical measurements must not be conflated with the 2.2.0 baseline.

| Scenario | Suggestions | Small quantized spike: 2.2.0 → 2.3.0 | Other four labels in 2.2.0 | After: ranks (freeze, analog spike, dropout, step) | Labels retained, top 10 / 50 / 100 / 1,000 / full |
|---|---:|---:|---|---|---|
| 0 | 1,444 | 270 → 5 | Ranks 1–4; exact assignment unavailable | 1, 3, 4, 2 | 5/5 at every listed cutoff, before and after |
| 1 | 1,246 | 269 → 5 | Ranks 1–4; exact assignment unavailable | 1, 3, 4, 2 | 5/5 at every listed cutoff, before and after |

The immediate baseline and revised implementation both retained all five labels in the top 100 and top 1,000; the measured improvement is the small quantized spike moving from rank 270/269 to rank 5 while the other labeled episodes remain in ranks 1–4. The earlier threshold-fallback and relative-1% experiments are discussed below as historical alternatives, not as the immediate baseline. Unmatched suggestions are not classified as false positives.

## Hydraulic-fracturing recording results

The fixture contains 10,788 samples and 38 numeric channels. Both scans produced 1,975 total findings with unchanged counts: 1,389 spikes, 433 frozen-signal candidates, 150 sudden changes, and 3 missing-data findings. The comparison below is against the pre-change 2.2.0 baseline; it is not an independent recording. The older Phase 2.8 numerical-floor run ranked the freeze 1,229th, but that is not the immediate baseline for this change.

| Labeled behavior | Before | After | Result |
|---|---:|---:|---|
| Frozen Wellhead_Pressure sensor (ANOM-01) | Rank 50; severity 0.9375; confidence 0.95 | Rank 50; severity 0.9375; confidence 0.95 | Its visibility was already corrected before this change; rank and scores remained stable. |
| Pump-count trip (ANOM-02) | Rank 1,704 | Rank 644 | Promoted into the default 1,000. The sustained pressure rise remains unreported. |
| Recovery pump-count change | Detected | Detected | Both operating-level transitions remain present. |
| Recording-level sampling gaps | 3 dropout findings | 3 dropout findings | Count unchanged. |
| Sustained Treating_Pressure rise (ANOM-05) | Not detected | Not detected | Known limitation; this work does not add ramp detection. |

The immediate pre-change 2.2.0 scan had median severity 0.5 and median confidence 0.3636. The revised scan's median severity was 0.2222 and median confidence 0.4727. There were 1,159 zero-MAD findings (1,159 spike/step findings under the test's definition), and no near-zero-MAD findings under the test's strict two-ULP definition. Severity counts were 45 above 0.95, 24 above 0.99, and 0 above 0.999. In the retained top 1,000, zero-pooled-MAD spikes fell from 437 before the change to 142 after it. Top-1,000 composition changed from 505 spikes / 433 flatlines / 59 steps / 3 dropouts to 414 / 433 / 150 / 3. These distributions describe ranking behavior only; they do not label unmatched findings as false positives.

## Alternative strategies

The pre-2.9.2 experiments compared a fixed threshold score of 0.5 and a relative-1% formula against the old numerical-floor behavior. The fixed score loses amplitude ordering among zero-MAD spikes. Relative percentage is sensitive to arbitrary baseline offset and saturates near zero. Neither represents observed channel variability. The selected MAD/IQR/recurring-increment strategy uses signal-derived evidence where available, remains unit-scaled, and explicitly reports when that evidence is unavailable. The mixed-fixture ranking results support this choice for these fixtures, not universal calibration.

Equivalent quantized synthetic signals are also tested with offsets 0, +100, and -100 and with a tenfold unit scaling. Repeated scans remain deterministic, and labeled spikes remain detected. This is a regression check, not a quantified cross-industry invariance bound. Finite precision can affect scales near representable resolution; recurring-increment estimates also depend on repeated exact increments.

## Performance measurements

Measured using `dotnet run -c Release --project benchmarks\MetricBreak.Benchmarks\MetricBreak.Benchmarks.csproj -- --anomaly-scan`, on .NET 10.0.15 / Windows 10.0.26300, 8 processors. Each 100,000 × 20 workload had one warm-up and five measured scans; p95 is calculated from those five observations and is descriptive, not a stable tail-latency guarantee. Allocations are managed bytes allocated during the complete scan; peak heap is the benchmark's sampled maximum.

| Workload | Median ms | p95 ms | Median allocated bytes | Max sampled heap bytes | 4-second median target |
|---|---:|---:|---:|---:|---|
| Clean | 1,610.42 | 1,724.28 | 104,850,160 | 296,237,440 | Met |
| Typical (1% missing) | 1,558.16 | 1,674.72 | 128,374,296 | 300,111,344 | Met |
| Anomaly-heavy | 1,895.61 | 2,027.80 | 166,708,872 | 300,048,072 | Met |
| 30% missing | 1,387.34 | 1,547.32 | 525,250,096 | 287,786,544 | Met |
| Quantized | 1,760.73 | 1,919.99 | 177,736,336 | 300,476,456 | Met |
| Constant | 1,483.19 | 1,540.55 | 104,841,616 | 296,229,288 | Met |
| Near-constant | 1,296.89 | 1,418.80 | 177,734,392 | 300,524,048 | Met |
| Larger supported scan (100 channels) | 7,926.78 | 8,212.40 | 698,280,352 | 1,303,917,704 | Not applicable; outside 20-channel target |

Clean-channel profiling measured 530.65 ms median (2,628,192 allocated bytes). The separately measured serial spike detector took 3,180.26 ms median (48,020,512 bytes) and step detector 1,194.02 ms (48,012,192 bytes); these isolated stages are not directly comparable with the parallel complete scan. Scoring is included in complete-scan timing and allocations but was not isolated as a separate benchmark stage. The former 1.5-second target is not met by every 20-channel workload; the current 4-second median target was met by all seven primary workloads. The 30%-missing case allocates substantially more than the others and merits further performance work if that workload becomes common.

### Repeat before-and-after comparison

A separate run compared immediate pre-normalization commit `81bb3c3` (2.2.0) with the 2.3.1 working tree. Both used `dotnet run --project benchmarks\MetricBreak.Benchmarks --configuration Release --no-restore -- --anomaly-scan` after restoring the historical checkout's missing build assets. Measurements were sequential on Windows 10.0.26300, .NET 10.0.15, on an Intel Core i7-1165G7 with 8 logical processors, one warm-up and five measurements. The four workloads below use the same generator in both versions. Input construction and I/O are excluded; allocations are process-wide managed bytes. Results reflect one run per version, not a statistically controlled benchmark study.

| 100,000 x 20 workload | 2.2.0 median ms | 2.3.1 median ms | 2.2.0 median bytes | 2.3.1 median bytes |
|---|---:|---:|---:|---:|
| Clean | 1,579.58 | 1,538.47 | 103,537,952 | 104,854,048 |
| Typical | 1,446.72 | 1,428.55 | 126,984,640 | 128,298,384 |
| Anomaly-heavy | 1,294.06 | 1,298.87 | 165,218,248 | 166,612,112 |
| 30% missing | 841.46 | 894.80 | 523,807,432 | 525,123,640 |

All four measured medians met the current four-second budget. The clean workload exceeded the original 1.5-second target in both runs. These results compare the combined normalization and extreme-value changes with 2.2.0, not either change in isolation; serial detector-stage timings differ in profiling setup and are not directly comparable.

## Retention and compatibility notes

No result-selection or retention code was changed. The repository's existing policy is diversity-aware: it reserves about half the requested slots for global leaders, then reserves representatives by anomaly type, recording-level scope, and channel before filling remaining slots by rank. This is **not** a strict global-ranking prefix, despite the Phase 2.9.2 request's reference to preserving one. The implementation and tests preserve the repository's existing policy rather than silently changing product behavior; strict-prefix retention would need a separate decision and migration of its tests.

Algorithm version advanced from 2.2.0 to 2.3.0, and suggestion identities include that version. Equivalent rescans under 2.3.0 are deterministic, but IDs intentionally differ across algorithm versions; any future scan cache must include the algorithm version. No persistence or replay compatibility changes were made.

## Validation and limitations

- `dotnet test tests\MetricBreak.Domain.Tests\MetricBreak.Domain.Tests.csproj --no-restore`: 615 passed, 0 failed.
- `npm --prefix src\MetricBreak.Web run test:run -- src/features/recordings/AnomalyScanPanel.test.tsx`: 5 passed.
- `npm --prefix src\MetricBreak.Web run build`: passed; Vite reports the existing large-chunk advisory.
- The synthetic hydraulic-fracturing and both mixed-anomaly ranking tests passed with the results above.
- The full benchmark command completed; all seven primary 100,000 × 20 medians met the current 4-second target.

These tests do not establish precision, recall, failure probability, or broad calibration. Independent labeled recordings are still needed. The selected recurring increment can be a repeated operating transition rather than noise; the step-change detector therefore does not use it as local noise. Zero-MAD deviations with no reliable alternative scale remain explicitly unquantified, and constant signals can still produce candidates. Sustained trends remain a known detection gap. More validation should use unrelated, independently labeled signal families and should continue to treat unmatched suggestions as unclassified rather than confirmed false positives.
