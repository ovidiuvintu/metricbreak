# Generated recording acceptance gate

The [sample modernization](sample-modernization.md) acceptance suite validates generated domain recordings independently of the small test-only regression fixtures. All test recordings are generated into per-test output folders and the regular isolated E2E backend configuration is used. Nothing is written into the public sample catalog or a user's saved investigations.

## Automated checks

Run from the repository root in PowerShell with the .NET 10 SDK and the project's supported Node.js version:

```powershell
node tools/generate-regression-fixtures.mjs
node tools/verify-sample-fixtures.mjs
dotnet test MetricBreak.slnx --configuration Release
Set-Location src/MetricBreak.Web
npm ci
npm run test:run -- --maxWorkers=2
npm run e2e:install # Only if Chromium is not already installed
npm run e2e:generated
npm run e2e
npx playwright test --config playwright.screenshots.config.ts
```

Run browser suites sequentially; they share dedicated E2E ports 5169 and 5273, not the normal development ports. The screenshot workflow regenerates documentation screenshots, so review any resulting documentation changes before committing them. The generated recording suite builds the actual API and generator, checks the test TypeScript, launches the isolated API and Vite app, and generates each scenario itself. Playwright retains traces and screenshots on failure in `src/MetricBreak.Web/test-results/generated-samples/`. No previously generated CSVs are required. The ordinary Vitest suite does not execute these browser tests.

### Expected coverage

| Scenario | Recorded samples | Exact rule-matching sequences (inclusive, zero-based) |
| --- | ---: | --- |
| frac-clean | 10,800 | None |
| frac-pump-trip | 10,800 | Pump trip 3600–3719 |
| frac-screenout | 10,800 | Screenout 7200–7319; over-pressure 7240–7319 |
| frac-cavitation | 10,800 | Cavitation 2400–2459 |
| frac-data-quality | 10,785 | Extreme pressure and over-pressure 1800 |
| frac-multiple-faults | 10,800 | Cavitation 2400–2459; pump trip 3600–3719; screenout 7200–7319; over-pressure 7240–7319 |
| frac-extended | 28,800 | None |
| hplc-reference | 9,000 | None |
| hplc-instrument-faults | 9,000 | High pressure 1000–1004; low flow 1800–1859; temperature 6000–6149; composition 7000–7119 |
| hplc-repeated-injections | 18,000 | None |

For every scenario the native preset parser and real API verify channel names, units, numeric types, sample count, timeline, timestamp bounds, calculated values and all matching samples (including expected nonmatches). Each rule is exercised forward and backward from the recording boundaries. Answer-key hashes and expected windows are checked against an independently declared acceptance table rather than trusting the generated answer key alone.

The data-quality recording additionally checks held temperature, 30 absent suction readings, the 16-second interval across 15 missing rows, the retained duplicate timestamp and the absence of a calculated derivative across these discontinuities. The chromatography fault recording checks a held detector value and ten missing UV readings. Statistical scanning must return the planted dropout evidence; the frac scenario also checks recording-gap evidence and that scanning leaves replay unchanged. Statistical findings are not equipment diagnoses; normal stage or gradient transitions can legitimately be suggested as anomalies.

Two browser cases import the actual generated CSV plus preset using the native wizard, then navigate through known rule hits in both time directions. The large `performance-max` scenario is excluded from this normal acceptance suite; generate and measure it separately when evaluating replay capacity.

## Manual review on Windows

Use `dotnet run --project tools/MetricBreak.SampleGenerator -- --scenario <id> --output C:\temp\metricbreak-validation` from the root, replacing the ID for each exercise.

- [ ] **frac-multiple-faults:** Apply its matching native preset. Visit sequences 2400, 3600, 7200 and 7240. Confirm the chart, replay cursor and Inspector agree. Bookmark the events, save the investigation, reopen it, and export the investigation report. Verify the report distinguishes recorded evidence from interpretation.
- [ ] **hplc-instrument-faults:** Compare with `hplc-reference`. Inspect the pressure, flow, detector, temperature and composition events, and navigate backward through a known rule. Run Find anomalies and inspect the missing detector values without treating every statistical finding as an instrument fault.
- [ ] **frac-data-quality:** Inspect the missing-cell span at 4000–4029, the recording gap between 4859 and 4860, and duplicate sequences 6644–6645. Confirm gaps are visually distinguished and duplicates remain separate samples. Test pan, wheel zoom, Fit page, and navigation without inadvertently moving the cursor.
- [ ] **Optional capacity check:** Generate `performance-max` separately, monitor API/browser memory and responsiveness while opening, switching and closing the recording. Record hardware and dataset dimensions.

## Retirement decision

Review the actual .NET, browser and manual acceptance results before merging the migration. The old recordings and archive are replaced by current generated scenarios and the [small deterministic regression fixtures](../tests/fixtures/recordings/README.md). Keep the exact planted-event, annotation, retention and browser workflow assertions; do not redefine import, replay, calculated channels or anomaly algorithms to accommodate fixture changes.
