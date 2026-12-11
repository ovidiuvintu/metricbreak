# Anomaly profiling foundation

This domain-only foundation does not scan for anomalies or change replay, breakpoint, project, or investigation behavior. Preset thresholds are initial defaults, not calibrated detection thresholds. Confidence is heuristic evidence strength, not the probability of equipment failure. Suggested breakpoint definitions use the existing immutable `BreakpointCondition`; no breakpoint is promoted automatically.

## Profiling contracts

- Profilers read `ITelemetryReader` in sequence order and do not modify samples. Channel profiling requires a numeric `ChannelDefinition` and reads the recording twice; it assumes repeated reads return the same samples. Missing values, absent channels, NaN, and infinities count as missing and are excluded from numeric statistics. Consecutive changes compare adjacent valid samples only; a missing or invalid sample breaks the chain. An empty or entirely missing channel has unavailable numeric statistics and is not constant.
- Mean uses an incremental update; population standard deviation uses a second pass with scaled squared deviations to avoid overflow. Even medians average the two middle values. Median and MAD are exact for at most 8,192 valid values; above that they are approximations computed from the same deterministic, fixed-size reservoir. There is no guaranteed approximation error, especially for rare or adversarially ordered data. The result exposes `QuantilesAreApproximate`. Mean, counts, extrema, and standard deviation use all valid values, not the reservoir.
- Cadence uses nanosecond timestamps and adjacent intervals in recording order. Duration is the difference between the earliest and latest timestamp, or unavailable for an empty recording. Positive intervals contribute to cadence; zero and negative intervals do not. Duplicate count is the number of samples whose timestamp appeared earlier anywhere in the recording; out-of-order count is the number of negative adjacent intervals. Interval extrema are exact. The median is exact for at most 8,192 positive intervals and otherwise uses a deterministic reservoir, indicated by `MedianIsApproximate`. A single positive interval is sufficient; with none, interval statistics are unavailable. Decimal arithmetic represents differences across the full signed 64-bit timestamp range, including half-nanosecond even medians.
- Quantile storage is bounded at 8,192 values per profiler invocation; exact duplicate counting additionally requires memory proportional to the number of distinct timestamps. Profiling polls cancellation at least every 1,024 samples and before returning. Floating-point results remain subject to IEEE 754 rounding; an absolute deviation exceeding the finite `double` range may be infinite.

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
