# Phase 2.8 anomaly engine validation

## Status

Historical status: Phase 2.8 validation was in progress when these measurements were recorded. The 4-second median budget for a complete 100,000-row, 20-channel scan superseded the provisional 2-second budget used in the original measurements; historical workload medians are retained below for comparison. Later normalization work and current benchmark results are documented in [Phase 2.9.2 statistical normalization](phase-2.9.2-statistical-normalization.md).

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
- duplicate timestamps and irregular sampling;
- recording-level sampling gaps;
- legitimate equipment shutdown;
- simultaneous channel dropout and recording gap, and separate spike and dropout events;
- extreme numeric values.

Each fixture carries an expected episode type, channel scope, sequence range, and acceptable boundary error. The suite is deterministic and uses fixed seeds and fixed timestamps where timestamps are not the variable under test.

### Episode matching policy

- A suggestion matches only the same anomaly type, scope and channel (for channel-scoped episodes).
- The suggestion and expected episode must overlap or have an interval separation within the fixture's acceptable boundary error. Overlap has zero separation regardless of trigger position.
- Expected episodes are processed in start-sequence order; each consumes the closest unmatched suggestion, with suggestion ID breaking ties. This greedy policy is deterministic, not a globally optimal assignment.
- Each suggestion can match at most one episode. Remaining suggestions are unmatched additional findings.
- Precision is `correct / (correct + additional)`; recall is `correct / (correct + missed)`. A zero denominator is reported as unavailable.
- Start-boundary localization error is the absolute difference between the suggestion and expected episode start sequences, averaged over matches; it is unavailable when there are no matches. A low start error does not describe the end boundary or trigger latency.

### Sensitivity results

Measured on the expanded synthetic suite with 13 labeled episodes:

| Preset | Expected | Correct | Missed | Additional | Precision | Recall | Mean start error |
|---|---:|---:|---:|---:|---:|---:|---:|
| Conservative | 13 | 13 | 0 | 2 | 86.7% | 100.0% | 0.0 samples |
| Balanced | 13 | 13 | 0 | 2 | 86.7% | 100.0% | 0.0 samples |
| Sensitive | 13 | 13 | 0 | 17 | 43.3% | 100.0% | 0.0 samples |

The previously reported Balanced miss was a matching error, not a detector miss. For the expected freeze at 100-129, Balanced returned a flatline at 100-130 with trigger 109. The old matcher compared the trigger with the nearest expected edge (distance 9), exceeding its tolerance of 8 despite interval overlap, and counted the same finding as additional. The corrected matcher implements the previously documented overlap policy. The start-error metric above differs from the earlier trigger/edge metric, so those error figures are not directly comparable. No detector thresholds were changed.

Fixture-specific observations for all three presets:

- Legitimate shutdown: pressure changes from a small oscillation around 100 to zero at sequence 150 and remains there. No fault episode is labeled; each preset reports a step change at 150-169 and a flatline at 150-299, counted as two additional statistical observations, not proof of failure.
- Irregular cadence: timestamps alternate 1.6 and 0.4 seconds between samples; pressure is missing at 120-129. Each preset matches the channel dropout at 120-129 and returns no additional suggestions for this fixture. This single cadence pattern does not establish robustness to all irregular sampling.
- Overlap: pressure is missing at 150-159, and the recording has an additional 10-second gap between samples 149 and 150. Each preset matches both the channel dropout and recording-scoped gap at 149-150, with no additional suggestions. The separate spike at 100 and dropout at 180-189 fixture was previously mislabeled as overlapping and has been renamed.

Sensitive's other 15 additional suggestions are flatline and step-change observations on the quantized signal. These measurements are synthetic calibration evidence, not real-world fault accuracy; even observations labeled additional are not necessarily operational false alarms. Balanced remains the default, and all presets may miss real anomalies. Broader fixtures are needed before changing thresholds.

## Realistic and unrelated recording validation

Existing bundled fracturing recordings and detector tests validate the following documented observations:

- the bundled 3-hour recording checks a 30-sample treating-pressure dropout and a 12-sample estimated recording gap;
- the bundled 3-hour recording checks a 150-sample wellhead-pressure freeze;
- the bundled 8-hour multi-fault recording checks a five-sample negative pressure glitch and a documented pump-count reduction.

### Balanced complete-scan comparison with three injected events

`FracRecordingValidationTests` imports the complete `tests/fixtures/recordings/fracturing/synthetic_frac_job_log_3hr_anomalies.csv` recording and scans all 38 imported numeric channels with Balanced defaults. Its ground truth is `tests/fixtures/recordings/fracturing/answer-keys/3hr_anomalies_timeline_audit.md`, whose anomaly numbers 1, 2 and 5 correspond to the requested ANOM-01, ANOM-02 and ANOM-05 scenarios. Spreadsheet rows include the header, so sequence = CSV row - 2 for these events; all precede the omitted-row gap. The test checks the documented start and end timestamps and representative input values, rather than relying only on row numbers.

A scan with the default 1,000-result limit produced 1,975 total suggestions and returned 1,000; it was truncated. A second scan with `maximumSuggestions: 10000` returned all 1,975, enabling inspection of the full ranked output. In this run:

| Event | Audited sequence window | Evidence in untruncated scan | Default-limit result |
|---|---|---|---|
| ANOM-01, frozen wellhead pressure | 2520-2669 | Flatline 2520-2669, trigger 2529, 150 samples, representative value 8209.80 psi | The flatline was omitted by truncation. |
| ANOM-02, pump trip / reduced flow | 3900-4140 | Pump-count downward StepChange 3906-3925, baselines 16 to 13; recovery StepChange 4111-4130. No slurry-rate or treating-pressure suggestions overlapped this window. | Both pump-count step changes were returned. |
| ANOM-05, sustained pressure increase | 8520-8940 | No treating-pressure suggestions overlapped the window despite recorded pressure increasing from 8687.25 psi at 8520 to 9803.27 psi at 8610. A small slurry-rate spike at 8537-8538 was returned, but is not evidence of the sustained pressure rise. | No treating-pressure or slurry-rate suggestions overlapped the window. |

The freeze is detected but not visible under the default result cap in this recording; increasing the cap in a validation run is not a remedy for default users. ANOM-05's pressure rise is a missed statistical pattern for this scan, not evidence that the underlying event did not occur. Both result truncation and sensitivity to sustained ramps warrant investigation before claiming readiness for public integration. The audit describes the frozen value as approximately 8092.45 psi, whereas the CSV and flatline evidence show 8209.80 psi; the time window and 150 identical values agree. The separately bundled smooth-controlled audit uses different event numbering (its screenout is ANOM-04) and must not be conflated with this fixture.

These are limited statistical observations and do not establish diagnosis of equipment failures or screenout behavior. The test requires the freeze and pump-count evidence in the untruncated scan but does not require the pressure miss or default truncation omission to persist.

### Historical pre-2.9.2 retention investigation

The measurements in this section describe the earlier Phase 2.8 scoring implementation, not the later 2.2.0, 2.3.0, or 2.3.1 scorers. For the immediate pre-change 2.2.0 measurements and revised production results, see [Phase 2.9.2 statistical normalization](phase-2.9.2-statistical-normalization.md).

The complete-recording test prints reproducible ranking diagnostics for Balanced scans with limits of 100, 1,000 and 10,000. For this recording the freeze ranked **1,229 of 1,975**, with severity 0.9375 and confidence 0.95. The rank-1,000 cutoff severity was approximately 0.999997. Ranking compares severity first, then confidence, then sequence and identity; higher confidence cannot compensate for a lower severity. The existing inspector requests 100 findings, not the scanner's default 1,000, and warns when results are truncated. In this run the freeze was absent there too.

| Findings | All 1,975 | Top 1,000 | Top 100 |
|---|---:|---:|---:|
| Spikes | 1,389 | 903 | 3 |
| Flatlines | 433 | 0 | 0 |
| Step changes | 150 | 97 | 97 |
| Dropouts | 3 | 0 | 0 |

In this historical Phase 2.8 run, 278 of the top 1,000 spikes were on `Biocide_Rate_gpm`, 275 on `Scale_Inhibitor_Rate_gpm`, 237 on `Dry_Oxidizer_Breaker_Rate_lb_min`, and 109 on `Fluid_pH`. All 903 retained spikes had zero pooled MAD, so their modified Z-score was unavailable. That earlier scorer substituted a numerical scale floor of `max(abs(baseline), 1e-12) * 1e-9`; this was not an estimate of measurement noise. For example, a biocide value of 0.260 versus a pooled baseline of 0.262 had zero pooled MAD and received severity approximately 0.99999954. Step changes also used a small numerical floor for zero-MAD windows, producing large normalized deviations. This paragraph records the historical Phase 2.8 behavior and does not describe the 2.2.0 or current production scorer; see the Phase 2.9.2 report for those results. These observations explain the earlier cross-type ranking imbalance; they do not prove that every higher-ranked finding is false.

### Historical pre-2.9.2 experimental zero-MAD scoring comparison

`QuantizedSpikeScoringTests` and the complete-recording test compare three test-only rankings. These are historical Phase 2.8 results: they ran that version's Balanced scanner without truncation, then re-sorted the same suggestions using the existing confidence and tie breakers. Only spikes whose pooled modified Z-score was unavailable were rescored; detection, all other scores and identities were unchanged. This is an offline comparison, **not** a production implementation or a benchmark of bounded retention.

- **Phase 2.8 baseline:** the numerical-floor fallback.
- **Threshold fallback:** assign severity 0.5, equivalent to scoring a strength exactly at the detection threshold.
- **Relative 1%:** `absolute deviation / (absolute deviation + max(0.01 * abs(baseline), 1e-12))`; 1% is an experimental reference, not a calibrated noise estimate.

The synthetic fixtures contain 360 samples: small +0.01 fluctuations every 31 samples and labeled spikes at 120 and 220. In four variants the labeled spikes are +/-1 (scaled together with the fluctuation), and offsets 0, +100 and -100 and a tenfold amplitude are exercised. Each yields 13 suggestions, including both labeled spikes. For all four large-spike variants, the Phase 2.8 baseline and Relative 1% rank both labeled spikes in the top five; Threshold fallback ranks them fourth and ninth, retaining only one in the top five. When the labeled spikes are only +/-0.01 against the +100 baseline, all three rank them fourth and ninth: local evidence alone cannot distinguish the positive labeled spike from identical background fluctuations. These are labeled synthetic injections, not evidence that the fluctuations are real-world faults.

| Test-only ranking | Freeze rank in 3-hour recording | Pump-trip rank | Top 1,000 spikes | Top 1,000 flatlines | Top 1,000 dropouts |
|---|---:|---:|---:|---:|---:|
| Phase 2.8 baseline | 1,229 | 32 | 903 | 0 | 0 |
| Threshold fallback | 167 | 32 | 438 | 409 | 3 |
| Relative 1% | 167 | 32 | 414 | 433 | 3 |

Both alternatives would bring the freeze into the top 1,000 in this offline re-ranking, but neither into the inspector's top 100. Threshold fallback loses amplitude ordering among zero-MAD spikes, so a genuine spike can be displaced by small fluctuations. Relative 1% is sensitive to arbitrary baseline offsets: the same +/-1 signal has score approximately 1 at offset zero but 0.5 at offset +/-100; near zero, even small deviations saturate. Neither has been calibrated across independent recordings or tested as a production streaming/bounded retention implementation. The tests verify repeated-scan ordering for these synthetic fixtures, but do not establish production performance of either alternative.

### Mixed-anomaly retention stress fixtures

`MixedAnomalyRetentionTests` independently synthesizes two deterministic 7,000-row, nine-channel recordings, separate from the fracturing data. They share a generator and deliberately contain dense, regularly spaced, one-quantum background fluctuations: these are stress scenarios, not representative production prevalence. Each has five injected channel-scoped episodes (zero-based inclusive sequences):

| Label | Scenario 0 | Scenario 1 | Matching tolerance |
|---|---:|---:|---:|
| Small quantized spike | 1300, -0.02 from 100 | 1500, +0.02 from 100 | 0 samples |
| Analog spike | 2200, +0.5 around 30 | 2400, -0.5 around 30 | 0 samples |
| Freeze | 3000-3149 | 3200-3279 | 2 samples |
| Channel dropout | 3900-3919 | 4100-4139 | 0 samples |
| Upward / downward step | 4800 | 5000 | 8 samples |

Both include four additional quantized channels with one-tick fluctuations every 23 or 26-29 samples. The analog channels use sine/cosine backgrounds. The test verifies the injected values, detection of all five labels in an untruncated Balanced scan, repeated deterministic ordering, and that actual bounded scans at 100 and 1,000 return the corresponding prefix of the full Phase 2.8 ranking. Each label matches at most one same-channel, same-type suggestion overlapping its interval or within its stated tolerance; a suggestion is consumed at most once. The experimental scores are offline re-rankings of the complete current candidate set, not actual bounded scans under alternate implementations.

| Scenario | Suggestions | Ranking | Labels in top 100 | Labels in top 1,000 | Small spike rank |
|---|---:|---|---:|---:|---:|
| 0 | 1,444 | Phase 2.8 baseline | 0/5 | 0/5 | 1,215 |
| 0 | 1,444 | Threshold fallback | 4/5 | 5/5 | 270 |
| 0 | 1,444 | Relative 1% | 4/5 | 4/5 | 1,219 |
| 1 | 1,246 | Phase 2.8 baseline | 0/5 | 0/5 | 1,017 |
| 1 | 1,246 | Threshold fallback | 4/5 | 5/5 | 269 |
| 1 | 1,246 | Relative 1% | 4/5 | 4/5 | 1,021 |

Under the Phase 2.8 baseline, all five were detected but ranked below 1,000 in both scenarios. Both alternatives put the analog spike, freeze, dropout and step in the top four; neither retained the small spike in the top 100. Relative 1% also omitted it from the top 1,000. Suggestions not matching the five injections are counted as unmatched, not necessarily false positives; the generated fluctuations are themselves statistically unusual. The comparisons do not measure true fault precision or performance and cannot generalize from these related, deliberately crowded recordings.

**Historical decision:** at the time of these Phase 2.8 experiments, do not change production scoring or retention based on these experiments alone. The later 2.9.2 change is documented separately and is supported by additional synthetic ranking and performance measurements; it does not establish independent calibration. The earlier tests showed a visibility risk but could not establish fault precision. Do not silently treat truncation as an absence of anomalies. Additional independent signal families and less artificially repetitive backgrounds remain necessary.

### Sustained-rise investigation

The untruncated Balanced scan returned no treating-pressure suggestion overlapping sequences 8520-8940. The step detector is designed for abrupt changes: it compares adjacent 12-sample medians against the larger MAD and then requires eight samples near the new baseline. A separate calculation on every boundary in the audited interval found that all 421 failed the Balanced normalized-deviation threshold of greater than 4. At sequence 8560 the two medians were approximately 8946.81 and 9118.34 psi, with MADs 39.11 and 44.98 psi: normalized deviation was about 2.57. The confirmation window also did not remain close to the new median at that boundary, consistent with a continuing ramp. The spike detector requires a value to deviate in the same direction from both neighboring baselines and is not a sustained-trend detector.

**Recommendation:** document this as a known gap for Phase 2.8 and evaluate an industry-agnostic sustained-trend capability separately if such changes are required for integration. It would need labeled rising and falling trends, ordinary drift and operating ramps, missing/irregular samples, and false-positive, determinism and performance evaluation. Lowering the step threshold solely for this recording is not supported by this evidence and would not by itself address the persistence requirement. Any trend finding would remain a statistical observation, not a screenout diagnosis.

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

### Current target

The primary workload is 100,000 rows x 20 channels = 2,000,000 numeric values. Its budget is a complete-scan median strictly below 4,000 ms, measured over repeated Release runs on documented reference hardware, excluding input construction and I/O. The original 1,500 ms budget and the provisional 2,000 ms budget used in the historical measurements were not met by the clean workload in their recorded runs. p95 and memory are reported separately and are not part of this median pass criterion.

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

After expanding synthetic fixtures and adding the complete-recording comparison:

- `dotnet test tests\MetricBreak.Domain.Tests\MetricBreak.Domain.Tests.csproj --no-restore`: 605 passed, 0 failed.
- `dotnet test tests\MetricBreak.Api.Tests\MetricBreak.Api.Tests.csproj --no-restore`: 250 passed, 0 failed.

## Remaining Phase 2.8 work

- repeat the benchmark across more iterations and representative hardware to characterize variability and p95;
- characterize detector allocations and scalability before deciding whether further optimization is needed;
- add coalescing/scoring and repeated-scan timing to the primary workload report;
- add a dedicated forced-GC memory recovery and heap-growth study;
- expand irregular-sampling and anomaly-heavy overlap coverage beyond the initial fixtures;
- execute the complete backend and targeted regressions after remaining changes;
- resolve or document blocking findings before Phase 3 API integration.
