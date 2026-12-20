# Synthetic sample recordings

Start with **Dashboard → Try the sample** for the built-in pump-trip exercise. Its bundled CSV is [here](../src/MetricBreak.Web/public/samples/pump-trip.csv); the runtime URL has not changed.

Use this directory for customer-facing synthetic recordings and walkthroughs, not historical regression fixtures. All data are instructional, not operational data or validated physical models.

## Generate a demo

From the repository root, using the .NET 10 SDK:

```powershell
dotnet run --project tools/MetricBreak.SampleGenerator -- --list
dotnet run --project tools/MetricBreak.SampleGenerator -- --scenario frac-multiple-faults
dotnet run --project tools/MetricBreak.SampleGenerator -- --scenario hplc-instrument-faults
```

The [sample generator](../tools/MetricBreak.SampleGenerator/README.md) writes each scenario to `<domain>/recordings/`, with a matching native import preset under `<domain>/presets/` and independent ground truth under `<domain>/answer-keys/`. Generated files do not need to be committed for the automated tests to run. Use `--output <folder>` for a separate demo delivery; use `--all` for the complete catalog, including the large performance recording.

| Generated scenario | Samples | Purpose |
| --- | ---: | --- |
| `frac-clean` | 10,800 | Matched normal treatment |
| `frac-pump-trip` | 10,800 | Pump loss and recovery |
| `frac-screenout` | 10,800 | Pressure rise and rate cut |
| `frac-cavitation` | 10,800 | Blender suction loss |
| `frac-data-quality` | 10,785 | Missing values/rows, duplicate timestamp, stuck value and spike |
| `frac-multiple-faults` | 10,800 | Combined investigation |
| `frac-extended` | 28,800 | Longer clean treatment |
| `hplc-reference` | 9,000 | Matched normal injections |
| `hplc-instrument-faults` | 9,000 | Instrument fault exercise |
| `hplc-repeated-injections` | 18,000 | Repeated injections and retention shifts |
| `performance-max` | 32,400 × 100 channels | Maximum supported replay size |

- [Fracturing walkthrough](fracturing/walkthroughs/GENERATED_DEMO.md)
- [Chromatography walkthrough](chromatography/walkthroughs/GENERATED_DEMO.md)
- [Scenario checkpoints and migration plan](../docs/sample-modernization.md)

## Checked-in demos (no generation required)

| Recording | Purpose |
| --- | --- |
| [Stage 14 cavitation and screenout](frac_stage_14_screenout_cavitation.csv) | Short 22-sample investigation; [walkthrough](README_FRAC_DEMO.md), [native preset](frac_forensics_presets.json) |
| [Heart-rate telemetry](healthcare/heart_rate_3hr_1s_30channels_events_stages.csv) | Non-industrial multichannel events/stages example (10,800 samples); retained until a new healthcare scenario exists |

Both also act as application regression fixtures. Preserve their existing paths and data.

## Historical recordings

The previous large historical recordings have been separated by purpose, not deleted.

- [Regression fixtures](../tests/fixtures/recordings/README.md) — exact recordings used by .NET tests and the browser/screenshot tests, with their original answer keys where available. Older frac and HPLC walkthroughs remain available there.
- [Archive](../archive/samples/README.md) — older demo-only frac recordings and audits, preserved byte-for-byte pending migration validation.

For a blind exercise, distribute the chosen recording and preset but keep the answer key private. Do not distribute the entire archive or regression fixture collection as a customer demo. Do not check customer recordings into the repository.
