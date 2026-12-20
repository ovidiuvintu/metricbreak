# Synthetic sample recordings

Start with **Dashboard → Try the sample** for the built-in pump-trip exercise. The CSV it uses is bundled with the web application at [src/MetricBreak.Web/public/samples/pump-trip.csv](../src/MetricBreak.Web/public/samples/pump-trip.csv). Its runtime URL is unchanged.

The remaining files are optional, manually imported synthetic data. Start with one of the recommended recordings below. All recordings are illustrative, not operational data or validated physical models.

## Generate new synthetic recordings

The [deterministic .NET sample generator](../tools/MetricBreak.SampleGenerator/README.md) creates matched clean/fault scenarios for hydraulic fracturing and chromatography, and a maximum-size performance scenario. From the repository root:

```powershell
dotnet run --project tools/MetricBreak.SampleGenerator -- --list
dotnet run --project tools/MetricBreak.SampleGenerator -- --scenario frac-multiple-faults
dotnet run --project tools/MetricBreak.SampleGenerator -- --scenario hplc-instrument-faults
```

Generated recordings, import presets and answer keys are written into the corresponding domain's `recordings/`, `presets/` and `answer-keys/` folders. Use `--all` for the entire catalog, including a large performance file, or `--output <folder>` to create a separate demo pack. Existing samples are not removed by the generator. The [modernization plan](../docs/sample-modernization.md) lists scenario checkpoints and the safe legacy-fixture migration gate.

For the new scenarios, see the [fracturing walkthrough](fracturing/walkthroughs/GENERATED_DEMO.md) and [HPLC walkthrough](chromatography/walkthroughs/GENERATED_DEMO.md).

## Recommended demos

| Recording | Purpose | Samples / nominal cadence |
| --- | --- | --- |
| [Stage 14 cavitation and screenout](frac_stage_14_screenout_cavitation.csv) | [Forensics walkthrough](README_FRAC_DEMO.md) with [import preset](frac_forensics_presets.json), calculations and exact breakpoint hits | 22 / 1 Hz |
| [Frac job, injected anomalies](fracturing/synthetic_frac_job_log_3hr_anomalies.csv) | [Frac forensic demo](../docs/demo-packs/frac-forensic-demo-pack/README.md); replay, breakpoints and anomaly discovery | 10,788 / 1 Hz |
| [Frac treatment with timeline](fracturing/hydraulic_fracturing_treatment_3hr_1s_timeline.csv) | [Example investigation](../docs/MetricBreak-Example-Investigation.md); stages, events and bookmarks | 10,800 / 1 Hz |
| [Frac engineering signals](fracturing/metricbreak_fracturing_3hr.csv) | [Calculated channels](../docs/calculated-channels.md) and multichannel engineering investigation | 10,800 / 1 Hz |
| [HPLC instrument faults](chromatography/metricbreak_hplc_instrument_faults.csv) | [Chromatography walkthrough](chromatography/metricbreak_hplc_demo_guide.md); detect six injected abnormalities | 8,980 / 5 Hz |
| [HPLC clean reference](chromatography/metricbreak_hplc_reference.csv) | Matched reference for comparison and multi-recording triage | 9,000 / 5 Hz |
| [Heart-rate telemetry](healthcare/heart_rate_3hr_1s_30channels_events_stages.csv) | Demonstrate typed channels, events and stages outside industrial telemetry | 10,800 / 1 Hz |

## Folder organization

- The Stage 14 CSV, preset JSON and walkthrough are paired at the samples root for the short forensics demo.
- [fracturing/](fracturing/) — main three-hour hydraulic-fracturing examples. Some include intentional data discontinuities or extra annotations.
  - [extended/](fracturing/extended/) — larger four- and eight-hour datasets, including clean, multi-fault, corrupted and unannotated variants; useful for performance, import robustness and calibration testing.
  - [answer-keys/](fracturing/answer-keys/) — audit documents and ground truth; not telemetry recordings.
- [chromatography/](chromatography/) — two 30-minute HPLC recordings and a demo guide.
  - [answer-keys/](chromatography/answer-keys/) — private-to-presenter answer key for the six faults.
- [healthcare/](healthcare/) — synthetic heart-rate example; not medical data or medical guidance.
- [diagnostics/](diagnostics/) — small general-purpose CSV examples for smoke tests and anomaly grouping.

Use recording CSVs as import inputs, not the answer-key CSVs. Extended files may intentionally contain irregular, malformed or missing data. Keep those original bytes unchanged: tests and documented ground-truth sequence numbers depend on them. When giving an independent exercise, share the dataset and walkthrough without the corresponding answer key.

## Additional fracturing recordings

| File | Use |
| --- | --- |
| [3-hour treatment data](fracturing/hydraulic_fracturing_3hr_1sec_treatment_data.csv) | Timeline parser regression |
| [3-hour fracking telemetry](fracturing/fracking_telemetry_3hr.csv) | Missing timestamp interval and chart gap examples |
| [3-hour baseline log](fracturing/synthetic_frac_job_log_3hr.csv) | Historical baseline with a units row; not the primary import demo |
| [4-hour stage data](fracturing/extended/hydraulic_fracturing_stage_data_4hr_1hz.csv) | Wall-clock timestamps and longer recording |
| [4-hour gaps and freezes](fracturing/extended/hydraulic_fracturing_4hr_1s_gaps_frozen.csv) | Annotated discontinuity and freeze exercise |
| [4-hour unannotated faults](fracturing/extended/hydraulic_fracturing_4hr_1s_unannotated_faults.csv) | Independent fault-finding exercise |
| [8-hour telemetry log](fracturing/extended/frac_job_telemetry_log_2026-11-22.csv) | Larger multichannel job recording |
| [8-hour synthetic log](fracturing/extended/synthetic_frac_job_log_8hr.csv) | Longer job replay |
| [8-hour clean log](fracturing/extended/synthetic_frac_job_log_clean_8hr.csv) | Reference recording |
| [8-hour clean milestones](fracturing/extended/synthetic_frac_job_log_clean_milestones_8hr.csv) | Long recording with milestones |
| [8-hour anomalies](fracturing/extended/synthetic_frac_job_log_anomalies_8hr.csv) | Injected anomaly study |
| [8-hour multi-faults](fracturing/extended/synthetic_frac_job_log_multi_faults_8hr.csv) | Spike and step-change regression fixture |
| [8-hour corrupted data](fracturing/extended/synthetic_frac_job_log_corrupted_8hr.csv) | Ingestion and data-quality edge cases |
| [8-hour smooth steps and anomalies](fracturing/extended/synthetic_frac_job_log_smooth_steps_anomalies_8hr.csv) | Step-change calibration exercise |

Ground truth: [3-hour audit](fracturing/answer-keys/3hr_anomalies_timeline_audit.md), [8-hour audit](fracturing/answer-keys/frac_job_logs_anomaly_audit.md), [engineering signals answer key](fracturing/answer-keys/metricbreak_fracturing_answer_key.csv), [smooth anomaly audit](fracturing/answer-keys/smooth_controlled_anomalies_audit.md), [smooth ground truth](fracturing/answer-keys/smooth_controlled_anomalies_ground_truth.csv).

## Small diagnostics

- [Tiny CSV](diagnostics/sample.csv): three samples, two numeric channels, no annotations; useful for checking import.
- [Synchronized freeze demo](diagnostics/synchronized_freeze_demo.csv): four numeric channels and 120 one-second observations. Sample numbers are zero-based.
  - Samples 40–59: all four channels hold steady. Anomaly results should group these into one **Possible recording-wide freeze** finding.
  - Samples 70–74: only `Pressure_psi` is missing; this should remain a channel-specific missing-data finding.
  - Samples 85–104: only `Rate_bpm` holds steady; this should remain a channel-specific frozen-signal finding.

A real steady process can produce a similar pattern; a statistical finding is not proof of a sensor or recording fault.

## Maintaining the samples

Keep new recordings in the relevant domain directory and accompanying answer keys in its `answer-keys/` directory. Use descriptive filenames without download suffixes such as `(1)`. Update this catalog and any tests or tutorials that refer to a moved file. Avoid committing customer recordings, even if they appear anonymized.

Existing regression fixtures are retained byte-for-byte. Large historical variants are kept under `extended/` rather than deleted because they are distinct files, including deliberately corrupted cases.
