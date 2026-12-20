# MetricBreak synthetic telemetry generator

A developer tool, not a runtime dependency. It has no network calls or external packages.
Run from the repository root with the .NET 10 SDK:

```powershell
dotnet run --project tools/MetricBreak.SampleGenerator -- --list
dotnet run --project tools/MetricBreak.SampleGenerator -- --scenario frac-multiple-faults
dotnet run --project tools/MetricBreak.SampleGenerator -- --scenario hplc-instrument-faults
dotnet run --project tools/MetricBreak.SampleGenerator -- --all
```

By default outputs go into `samples/<domain>/{recordings,presets,answer-keys}/`.
Use `--output C:\temp\metricbreak-generated` (or another folder) for a standalone demo delivery.
The performance scenario creates approximately 3.24 million numeric cells and may take longer.
Existing byte-identical outputs are reused; any differing output blocks the complete collision preflight.
Pass `--force` only if you intend to replace a generated file. No old data or unrelated files are deleted.
A filesystem failure during publication can leave some complete outputs published; rerun to finish.
Keep the recording and answer key paired by SHA-256.

## Design contract

- Fixed start UTC: 2026-11-22 14:00:00.000Z.
- Fixed seed and stateless integer noise; clean and fault scenarios share exact readings outside injected windows when they have the same schedule.
- UTF-8 without BOM, LF, invariant decimal format with three fractional digits, ISO UTC timestamps, bracketed engineering units row, optional standard CSV timeline after one blank line.
- The scenario specifies the sampling interval, count, channel schema, reference process, planted disturbances, ordinary stage annotations and native version-1 import preset.
- Fault descriptions are separate in the answer key so the recording can be used as a blind exercise. The timeline contains only planned operations.
- Answer keys use half-open nominal grid windows `[startTick,endTickExclusive)`. They also give actual zero-based recorded sequence bounds, first recorded timestamp, next recorded sequence, and explicit first expected breakpoint hit, when applicable. A missing-row window has no first or last recorded sequence. The duplicate timestamp retains both rows.
- Threshold rules and negative expectations are planted independently of detector scores; statistical scan recipes are suggestions and not guaranteed findings. Clean process transitions can generate statistical anomalies.
- Native preset rules are short, deterministic threshold or AND comparisons. Import with **Import CSV → Load forensics preset (optional)**; use the matching preset and select appropriate channels. Rule names/severity remain preset metadata. Save the investigation to persist actual native rules.
- All channels are synthetic. Concentration lag, correlations, volume conversion, pressure behavior and chromatographic peak shapes are illustrative mathematical models, not validated physical or operational models. Do not infer root cause or safe operating limits from the sample's threshold labels.

## Verification and migration

```powershell
dotnet test tests/MetricBreak.Domain.Tests --filter FullyQualifiedName~SyntheticSampleGeneratorTests
dotnet test MetricBreak.slnx --configuration Release
```

The new tests generate fixtures in isolated temporary folders, then use the production importer, calculation engine and breakpoint compiler. They check exact complete matching windows and clean-reference nonmatches, missing/duplicate samples, culture-independent bytes and collision behavior. This means they do **not** need newly generated large files checked into git. Performance generation is opt-in by scenario or included with `--all`; tests check its ceiling configuration without importing the full stress fixture.

The generator never moves or deletes existing recordings. Historical regression inputs are preserved under [tests/fixtures/recordings](../../tests/fixtures/recordings/README.md); older demo-only CSVs are retained in the [archive](../../archive/samples/README.md). The Stage 14 and built-in samples remain unchanged. See the [sample modernization plan](../../docs/sample-modernization.md) before permanent cleanup.
