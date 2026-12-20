# Historical recording fixtures

This directory contains legacy data inputs with regression expectations tied to specific values, sample indices, event names, gap boundaries, and detector counts. These are not generated customer demos. The original filenames and bytes are deliberately unchanged.

[manifest.json](manifest.json) gives the original repository path, new path, SHA-256 and byte length of each preserved CSV (including its HPLC answer key). `RecordingFixtureIntegrityTests` checks the manifest on every normal Domain test run. The repository attributes preserve LF byte content on Windows checkouts. Do not open and resave the files in Excel, reformat them, or regenerate them.

## Verify after applying the relocation

A checkout that previously used `core.autocrlf=true` can retain CRLF in renamed working-tree CSVs despite the new Git attributes. Run the dependency-free verification tool from the repo root after applying the patch:

```powershell
node tools/verify-sample-fixtures.mjs --normalize-line-endings
```

This verifies both manifests, changes only CRLF pairs when the corrected bytes match the original SHA-256, and refuses to change a CSV with any actual content difference. Run without the option for read-only verification. The .NET integrity test always requires exact bytes.

## Test dependency map

Paths below are relative to this directory.

| Recording | Consumers and coverage retained |
| --- | --- |
| [fracturing/synthetic_frac_job_log_3hr_anomalies.csv](fracturing/synthetic_frac_job_log_3hr_anomalies.csv) | DropoutRecordingTests, FlatlineRecordingTests, FracRecordingValidationTests, StatefulBreakpointEvaluatorTests, AnomalyScanEndpointTests, anomaly-scan.spec.ts and readme-screenshots.spec.mjs |
| [fracturing/extended/synthetic_frac_job_log_multi_faults_8hr.csv](fracturing/extended/synthetic_frac_job_log_multi_faults_8hr.csv) | SpikeRecordingTests and StepChangeRecordingTests, including exact glitch and pump-count reduction |
| [fracturing/hydraulic_fracturing_treatment_3hr_1s_timeline.csv](fracturing/hydraulic_fracturing_treatment_3hr_1s_timeline.csv) | RecordingTimelineParserTests; original stage/event counts and [example investigation](../../../docs/MetricBreak-Example-Investigation.md) |
| [fracturing/hydraulic_fracturing_3hr_1sec_treatment_data.csv](fracturing/hydraulic_fracturing_3hr_1sec_treatment_data.csv) | RecordingTimelineParserTests; event/stage descriptions |
| [fracturing/extended/hydraulic_fracturing_stage_data_4hr_1hz.csv](fracturing/extended/hydraulic_fracturing_stage_data_4hr_1hz.csv) | RecordingTimelineParserTests; wall-clock timestamp parsing and duration |
| [chromatography/metricbreak_hplc_reference.csv](chromatography/metricbreak_hplc_reference.csv) | RecordingTimelineParserTests; 9,000 samples and injection markers |
| [chromatography/metricbreak_hplc_instrument_faults.csv](chromatography/metricbreak_hplc_instrument_faults.csv) | RecordingTimelineParserTests; 8,980 samples and injection markers |
| [diagnostics/sample.csv](diagnostics/sample.csv) | RecordingTimelineParserTests; telemetry-only import |
| [diagnostics/synchronized_freeze_demo.csv](diagnostics/synchronized_freeze_demo.csv) | FlatlineRecordingTests; joint and channel-specific evidence |

The [three-hour anomaly audit](fracturing/answer-keys/3hr_anomalies_timeline_audit.md), [eight-hour audit](../../../archive/samples/fracturing/answer-keys/frac_job_logs_anomaly_audit.md) and [historical HPLC walkthrough](chromatography/metricbreak_hplc_demo_guide.md) remain available. The [legacy frac forensics walkthrough](../../../docs/demo-packs/frac-forensic-demo-pack/README.md) uses the same preserved input.

The heart-rate demo, Stage 14 CSV/preset, built-in pump-trip, and existing Playwright pressure fixture are intentional shared or local inputs; their paths and bytes remain unchanged. Chart sampling gap E2E creates data in memory and does not read the archived fracking_telemetry_3hr.csv file.

New scenario tests should generate isolated temporary inputs via the sample generator or small inline fixtures when practical. Do not substitute a new generated recording for a historical input without explicitly validating equivalent or stronger regression coverage, including the original acceptance windows.
