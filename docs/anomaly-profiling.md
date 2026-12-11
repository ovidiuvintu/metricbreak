# Anomaly profiling foundation

This domain-only foundation does not provide a complete anomaly scanner or change replay, breakpoint, project, or investigation behavior. Preset thresholds are initial defaults, not calibrated detection thresholds. Confidence is heuristic evidence strength, not the probability of equipment failure. Suggested breakpoint definitions use the existing immutable `BreakpointCondition`; no breakpoint is promoted automatically.

## Profiling contracts

- Profilers read `ITelemetryReader` in sequence order and do not modify samples. Channel profiling requires a numeric `ChannelDefinition` and reads the recording twice; it assumes repeated reads return the same samples. Missing values, absent channels, NaN, and infinities count as missing and are excluded from numeric statistics. Consecutive changes compare adjacent valid samples only; a missing or invalid sample breaks the chain. An empty or entirely missing channel has unavailable numeric statistics and is not constant.
- Mean uses an incremental update; population standard deviation uses a second pass with scaled squared deviations to avoid overflow. Even medians average the two middle values. Median and MAD are exact for at most 8,192 valid values; above that they are approximations computed from the same deterministic, fixed-size reservoir. There is no guaranteed approximation error, especially for rare or adversarially ordered data. The result exposes `QuantilesAreApproximate`. Mean, counts, extrema, and standard deviation use all valid values, not the reservoir.
- Cadence uses nanosecond timestamps and adjacent intervals in recording order. Duration is the difference between the earliest and latest timestamp, or unavailable for an empty recording. Positive intervals contribute to cadence; zero and negative intervals do not. Duplicate count is the number of samples whose timestamp appeared earlier anywhere in the recording; out-of-order count is the number of negative adjacent intervals. Interval extrema are exact. The median is exact for at most 8,192 positive intervals and otherwise uses a deterministic reservoir, indicated by `MedianIsApproximate`. A single positive interval is sufficient; with none, interval statistics are unavailable. Decimal arithmetic represents differences across the full signed 64-bit timestamp range, including half-nanosecond even medians.
- Quantile storage is bounded at 8,192 values per profiler invocation; exact duplicate counting additionally requires memory proportional to the number of distinct timestamps. Profiling polls cancellation at least every 1,024 samples and before returning. Floating-point results remain subject to IEEE 754 rounding; an absolute deviation exceeding the finite `double` range may be infinite.

## Standalone dropout evidence

`DropoutDetector` emits evidence through a callback; it does not yet produce or rank anomaly suggestions. Channel detection groups adjacent missing, null, NaN and infinite numeric values, preserving observed sequence numbers and reporting a recovery sample when available. Duration is unavailable if timestamps move backwards during the episode. Recording-gap detection uses a previously computed cadence profile and requires at least eight positive intervals, with at least 80% within 20% of the median. It reports positive intervals strictly greater than the preset multiplier and avoids large jumps adjacent to a backwards timestamp, where ordering is ambiguous. Missing sample counts are estimates, not fabricated samples. Gaps near reordered timestamps and genuinely irregular recordings may be missed. The detector polls cancellation at least every 1,024 reads and assumes telemetry remains unchanged across its passes. A callback can have received partial evidence before cancellation or an error; callers must discard it if an operation does not complete.

The bundled `synthetic_frac_job_log_3hr_anomalies.csv` regression test checks the documented 30-sample treating-pressure dropout and the 12-sample estimated recording gap; no other anomaly types are implemented by this detector. The complete Phase 2 scanner, scoring, coalescing, breakpoint proposals and performance benchmark are not yet implemented.

## Standalone spike evidence

`SpikeDetector` emits candidates through a callback, not finalized anomaly suggestions. It examines up to 16 valid samples on each side, excluding the candidate itself, and requires at least six per side. These limits are validated options (`SpikeBaselineWindowSize` 2–256, `SpikeMinimumBaselineSamplesPerSide` 2 through the window size). It computes each side's median and MAD separately; the candidate must be above both or below both and exceed the preset modified Z-score threshold on **both** sides. Thresholds are 5.0 (Conservative), 3.5 (Balanced), and 2.8 (Sensitive). This two-sided check helps avoid reporting sustained shifts and drift as spikes. Neighboring candidates may still influence either window, so sufficiently long episodes can be missed.

For zero MAD, the detector substitutes `max(abs(side median), 1e-12) * 1e-9` as the scale for the same threshold comparison. This deterministic numerical floor avoids division by zero and tiny rounding-level deviations; it is not a calibrated noise estimate and may miss extremely small signals or flag quantized/legitimately stable behavior. With nonzero MAD, the modified Z-score is `0.6745 * (value - median) / MAD`. Evidence contains each side's median, MAD and count used for the decision, plus a representative pooled median and MAD at the peak. The displayed modified Z-score uses the pooled baseline, so it need not itself exceed the two-sided threshold. It is unavailable when pooled MAD is zero or the score is not representable as a finite `double`; absolute deviation may be infinite for opposite extreme values. No probability, severity, confidence, or operational criticality is implied.

Each side stops at an invalid value, a backwards timestamp, or an interval strictly above the median positive cadence times the preset sampling-gap multiplier. Duplicate timestamps remain valid. The detector profiles cadence if it is not supplied; if no positive cadence is available, positive gaps cannot be identified. Sparse or irregular cadence can therefore cause missed findings or false boundaries. Candidates without enough uninterrupted samples on both sides, including near recording ends, are not reported. Adjacent qualifying candidates merge only when their directions agree and no boundary intervenes; the highest value for an upward episode or lowest for a downward episode is the peak, with earliest ties retained. Reported candidates are not proof of failure; absence of candidates does not prove a recording is healthy. Each candidate uses bounded temporary memory and at most `O(W log W)` work per sample for window size `W`. Cadence profiling adds its documented recording-wide memory costs. Callers must discard callback results if detection is cancelled or throws.

A regression test checks the documented five-sample negative pressure glitch in `synthetic_frac_job_log_multi_faults_8hr.csv`; this is not a comprehensive false-positive or calibration study.

## Standalone flatline evidence

`FlatlineDetector` reports candidates through a callback, with no finalized score, confidence, or breakpoint. It profiles the numeric channel and cadence unless supplied by the caller. Entirely constant or missing channels do not generate candidates. It maintains a window of 32 preceding adjacent valid differences, clearing it across missing or non-finite values, backwards timestamps and positive intervals exceeding the preset cadence multiplier. Duplicate timestamps are retained. The channel must have at least six nonzero, finite changes in that preceding window. For each new candidate anchor, the tolerance is the greater of 2% of the median of those nonzero changes and two floating-point representable steps at the anchor. Samples remain in a run while within that tolerance of the first value, like the existing stateful flatline breakpoint's anchor concept. The initial values and percentages are heuristic defaults and require calibration.

A run must contain at least 30, 10, or 5 samples for Conservative, Balanced, or Sensitive sensitivity respectively. Evidence includes sequence and timestamp boundaries, the first qualifying sequence, anchor, count, elapsed time, tolerance, and prior variability. Stable values at zero are not automatically discarded: a shutdown or quantized process can therefore produce a candidate, and this evidence alone cannot distinguish legitimate operation from a stuck sensor. No fault probability, severity, or operational criticality is implied. Long legitimate plateaus, sparse or very small variations, and cadence changes can lead to false positives or missed findings. Without a positive cadence, unexpected positive gaps cannot be recognized. The callback may have received partial results before cancellation or an error; callers must discard them if detection fails. Quantized channels and runs starting without sufficient local history are particularly ambiguous. The detector uses bounded working memory, with up to 32 differences sorted per new anchor; cadence profiling has its separately documented memory cost.

The bundled `synthetic_frac_job_log_3hr_anomalies.csv` regression test checks the documented 150-sample wellhead-pressure freeze; it is not a comprehensive false-positive or calibration study.

## Identity and results

A suggestion ID is uppercase SHA-256 over a versioned, length-prefixed UTF-8/binary encoding of recording ID, algorithm version, preset, scope, channel ID, anomaly type, and inclusive start/end/trigger sequences. Integer fields use fixed little-endian encoding and GUIDs use canonical `N` text. Enum numeric values are part of the identity format and must not be renumbered. Timestamps, localized text, scores, and execution time are not identity fields. Sequence identifiers distinguish samples that have identical timestamps. Results copy the suggestion collection and verify that each suggestion belongs to the scan. Truncated results require the maximum severity across all findings, including omitted ones; timing is not part of the result.

## Reproducible benchmark

From the repository root:

```powershell
dotnet run --project benchmarks\MetricBreak.Benchmarks --configuration Release --no-restore -- --anomaly-profiling
```

The benchmark constructs 100,000 in-memory samples and 20 numeric channels before measurement, warms up once, then profiles all 20 channels and cadence three times. It reports process-wide allocated bytes and elapsed time separately for channel and cadence profiling. Input construction, validation, and CSV parsing are excluded; it does not measure a complete anomaly scanner. Remove `--no-restore` if dependencies have not yet been restored.

Example on an Intel i7-1165G7, Windows 10.0.26300, .NET SDK 11.0.100 targeting .NET 10 (Release):

| Iteration | Channel profiling | Cadence profiling | Total | Total allocated |
|---|---:|---:|---:|---:|
| 1 | 341.05 ms | 20.81 ms | 361.86 ms | 7,484,744 bytes |
| 2 | 312.45 ms | 26.26 ms | 338.71 ms | 7,484,744 bytes |
| 3 | 320.40 ms | 16.04 ms | 336.43 ms | 7,484,264 bytes |

These are local observations, not a performance guarantee or a claim that the future detector pipeline meets its 1.5-second target.
