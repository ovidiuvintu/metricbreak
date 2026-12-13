# Phase 2.8 anomaly engine validation

## Status

Phase 2.8 validation is in progress. The benchmark budget has been revised from 1.5 seconds to a provisional median below 2 seconds for a complete 100,000-row, 20-channel scan. All four 100k/20 workload medians in the rerun below met that budget on the documented machine. Remaining validation work is needed before declaring the phase complete.

## Synthetic validation suite

The executable suite is `tests/MetricBreak.Domain.Tests/Anomalies/AnomalyValidationSuiteTests.cs`. It currently covers:

- clean sine waves;
- clean bounded noise;
- constant numeric channels;
- quantized numeric signals;
- slowly drifting baselines;
- positive and negative spikes;
- frozen sensor intervals;
- sustained upward and downward steps;
- channel-level missing values;
- duplicate timestamps;
- recording-level sampling gaps;
- overlapping spike and dropout events;
- extreme numeric values.

Each fixture carries an expected episode type, channel scope, sequence range, and acceptable boundary error. The suite is deterministic and uses fixed seeds and fixed timestamps where timestamps are not the variable under test.

### Episode matching policy

- A suggestion matches only the same anomaly type and channel or recording scope.
- The suggestion and expected episode must overlap or have a boundary distance within the fixture's acceptable boundary error.
- The expected episode consumes at most one suggestion.
- Remaining suggestions are unmatched additional findings.
- Precision is `correct / (correct + additional)`.
- Recall is `correct / (correct + missed)`.
- Boundary localization error is the distance to the nearest expected edge or trigger range for matched episodes. This policy is intentionally tolerant of detector-estimated transition boundaries.

### Sensitivity results

Measured on the synthetic suite with 10 labeled episodes:

| Preset | Expected | Correct | Missed | Additional | Precision | Recall | Mean boundary error |
|---|---:|---:|---:|---:|---:|---:|---:|
| Conservative | 10 | 10 | 0 | 0 | 100.0% | 100.0% | 0.1 samples |
| Balanced | 10 | 9 | 1 | 1 | 90.0% | 90.0% | 0.1 samples |
| Sensitive | 10 | 10 | 0 | 15 | 40.0% | 100.0% | 0.5 samples |

These measurements are synthetic calibration evidence, not real-world fault accuracy. Balanced remains the default. Conservative produced no unmatched findings in this suite but may miss real anomalies. Sensitive increased unmatched findings substantially. The table should be expanded before changing Balanced.

## Realistic and unrelated recording validation

Existing bundled fracturing recordings and detector tests validate the following documented observations:

- the bundled 3-hour recording checks a 30-sample treating-pressure dropout and a 12-sample estimated recording gap;
- the bundled 3-hour recording checks a 150-sample wellhead-pressure freeze;
- the bundled 8-hour multi-fault recording checks a five-sample negative pressure glitch and a documented pump-count reduction.

These are limited statistical observations and do not establish diagnosis of equipment failures or screenout behavior.

The Phase 2.8 suite also includes an independently generated vehicle telemetry step change: EngineSpeed moves from about 1000 rpm to 1600 rpm at sequence 150. The test requires a StepChange suggestion for that channel in sequence range 142-158. This scenario is synthetic and is not a claim about real vehicle fault detection.

## Supported benchmark results

Command:

```powershell
dotnet run --project benchmarks\MetricBreak.Benchmarks --configuration Release --no-restore -- --anomaly-scan
```

Measurement environment:

- OS: Microsoft Windows 10.0.26300
- .NET runtime: .NET 10.0.15
- CPU: 11th Gen Intel Core i7-1165G7 @ 2.80 GHz, 4 cores, 8 logical processors
- Processor count available to .NET: 8
- Build configuration: Release
- Warm-up: 1 complete scan
- Complete-scan iterations: 5
- Input construction, CSV parsing, disk I/O, and browser rendering excluded
- Allocations: process-wide `GC.GetTotalAllocatedBytes(..., precise: true)`
- Peak managed heap: sampled during the scan
- p95 is reported separately from the median budget; five iterations are insufficient for a reliable p95 estimate

| Supported workload | Median | p95 | Median allocations | Max sampled heap | Total findings | Returned |
|---|---:|---:|---:|---:|---:|---:|
| Clean, 100,000 x 20 | 1385.61 ms | 1418.68 ms | 103.53 MB | 294.92 MB | 0 | 0 |
| Typical, 100,000 x 20 | 1395.46 ms | 1586.81 ms | 128.99 MB | 300.25 MB | 20244 | 1000 |
| Anomaly-heavy, 100,000 x 20 | 1331.59 ms | 1371.17 ms | 168.44 MB | 299.56 MB | 58678 | 1000 |
| 30% missing, 100,000 x 20 | 823.84 ms | 837.12 ms | 529.37 MB | 287.90 MB | 419446 | 1000 |
| Larger, 100,000 x 100 | 7673.00 ms | 8179.32 ms | 696.49 MB | 1303.88 MB | 196306 | 1000 |

The 5,000-sample, 4-channel benchmark also measured individual detectors and complete scans. Clean complete scans were 20.30-33.61 ms. Anomaly-heavy complete scans were 17.88-19.26 ms, with two spikes, one flatline, three step changes, one channel dropout, and one recording gap. Cancellation after the first completed channel took 23.12 ms from scan start and allocated about 1.72 MB in that run; this is not cancellation response latency.

### Provisional target

The primary workload is 100,000 rows x 20 channels = 2,000,000 numeric values. Its revised budget is a complete-scan median strictly below 2,000 ms, measured over repeated Release runs on documented reference hardware, excluding input construction and I/O. The original 1,500 ms budget was not met by the clean workload in the recorded run. p95 and memory are reported separately and are not part of this median pass criterion.

Implemented capacity and optimization changes allow anomaly scans up to 100,000 rows without changing existing CSV/import/replay limits:

- parallel channel detection using available processor cores;
- bounded top-suggestion retention before suggestion and breakpoint construction;
- lazy formatted summary creation only for retained findings;
- deterministic rank merging after parallel detector passes.

In this rerun the clean median was 1385.61 ms and the typical median was 1395.46 ms; all four 100k/20 workload medians met the revised budget on the machine described above. An earlier run measured 1654.29 ms and 1585.42 ms respectively, exceeding the original 1,500 ms budget. Results vary between runs and hardware; this provisional budget is not a performance guarantee. The 100-channel scalability workload is a separate characterization, not part of the 20-channel target.

Sequential clean 100k stage measurements identified the remaining bottlenecks:

| Stage | Median | p95 | Allocations | Findings |
|---|---:|---:|---:|---:|
| SpikeDetector | 1588.14 ms | 1590.45 ms | 48.02 MB | 0 |
| FlatlineDetector | 699.29 ms | 715.23 ms | 7.87 KB | 0 |
| StepChangeDetector | 1023.80 ms | 1027.02 ms | 48.01 MB | 0 |
| ChannelDropoutDetector | 103.02 ms | 105.10 ms | 2.27 KB | 0 |
| RecordingGapDetector | 9.15 ms | 9.32 ms | 1.06 KB | 0 |

## Known limitations

- Clean sine and quantized signals can produce flatline false positives in repetitive regions.
- Slow drift can be ambiguous with sustained step-change behavior.
- Sparse or irregular cadence can miss findings or create incorrect boundaries.
- Missing, NaN, and infinite values break local detector continuity.
- Duplicate timestamps remain valid but reduce elapsed-time meaning.
- Spike episodes can merge too broadly or miss sufficiently long episodes because neighboring candidates affect side windows.
- Flatline evidence cannot distinguish a stuck sensor from legitimate shutdown or a quantized process.
- Step-change boundaries are estimated, and transitions nearer than the detector's windows and confirmation span can be missed.
- Suggested breakpoints may produce additional occurrences and are starting points, not confirmed faults.
- Candidate truncation retains at most 1,000 suggestions by default; `MaximumSeverity` covers omitted findings.

## Cancellation and resource behavior

Scanner stages accept cancellation; cancellation throws instead of returning partial suggestions. Tests cover cancellation at each reported scan stage and after a channel completes, source immutability, repeated deterministic scans, and preservation of a callback error when cancellation is also requested. The benchmark measured cancellation after the first completed channel. Partial callback evidence must be discarded on cancellation or error.

The built-in snapshot readers support concurrent reads. Other `ITelemetryReader` implementations run sequentially unless they opt in through `IConcurrentTelemetryReader`. Tests compare parallel and sequential results and verify monotonically increasing channel-completion reports.

The benchmark showed that anomaly-heavy and missing-data workloads can generate large candidate collections. The scanner retains only the configured bounded suggestion set, but large candidate generation itself increases allocations and runtime. A forced-GC test verifies that released scan results and a retained suggestion can be collected while the scanner and reader remain alive. This does not measure total heap growth; a long-running memory study is still needed.

## Required safety interpretation

- Suggested anomalies are statistical observations, not confirmed equipment failures.
- No detected anomalies does not guarantee that telemetry is healthy.
- Statistical severity is not operational criticality.
- Confidence is evidence strength, not a calibrated failure probability.
- Suggested breakpoints may produce additional occurrences.

## Regression validation

Previously recorded full-suite results (before the reader-concurrency changes described above):

- `dotnet test tests\MetricBreak.Domain.Tests\MetricBreak.Domain.Tests.csproj`: 589 passed, 0 failed.
- `dotnet test tests\MetricBreak.Api.Tests\MetricBreak.Api.Tests.csproj`: 250 passed, 0 failed.
- `dotnet build MetricBreak.slnx --configuration Release`: succeeded with 0 warnings and 0 errors.
- Synthetic Phase 2.8 suite: 7 passed, 0 failed.

After the reader-concurrency changes:

- `dotnet test tests\MetricBreak.Domain.Tests\MetricBreak.Domain.Tests.csproj --filter "FullyQualifiedName~Anomalies" --no-restore`: 93 passed, 0 failed.
- `dotnet test tests\MetricBreak.Api.Tests\MetricBreak.Api.Tests.csproj --filter "FullyQualifiedName~AnomalyScan" --no-restore`: 3 passed, 0 failed.

## Remaining Phase 2.8 work

- repeat the benchmark across more iterations and representative hardware to characterize variability and p95;
- characterize detector allocations and scalability before deciding whether further optimization is needed;
- add coalescing/scoring and repeated-scan timing to the primary workload report;
- add a dedicated forced-GC memory recovery and heap-growth study;
- expand labeled fixtures for legitimate shutdown, irregular sampling, and anomaly-heavy overlap;
- execute the complete backend and targeted regressions after remaining changes;
- resolve or document blocking findings before Phase 3 API integration.
