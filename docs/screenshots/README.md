# README screenshot gallery

The eight screenshots linked from the root README were produced by the
current well-centered capture workflow using synthetic Falcon 61H treatment
recordings. The older PNGs in this folder remain historical documentation.
The opt-in capture below uses the **real application**, not a mocked API
or a recreated interface.

## Regenerate the gallery

Run from a source checkout on Windows with the .NET 10 SDK, Git and Node.js 22 LTS.
After applying the current rule-library categories/user profiles changes:

```powershell
cd src\MetricBreak.Web
npm ci
npx playwright install chromium
npm run e2e -- --config=playwright.screenshots.config.ts
```

The screenshot configuration uses the normal isolated E2E infrastructure
(temporary data and workspace directories, ports 5169/5273), without reusing the
running packaged beta or accessing your real recordings. Stop any conflicting
test servers on these ports before running.

The capture uses nine checked-in three-hour synthetic recordings (061–069)
of the fictional Falcon 61H well in `samples/well`. The dataset includes a normal reference and planted
delivery, pressure/rate or additive abnormalities. It is a documentation fixture,
not validated field data and not a substitute for the separate acceptance suite.
The capture reviews channel mapping and well destinations, imports all nine
recordings into the isolated well, and runs actual QA/QC against archived
recordings, navigates to a matching channel and sample, configures a breakpoint,
saves an investigation and requests the real HTML export.

Expected output (1920 × 1080 CSS pixels except the 1280 × 1440 report):

| File | View |
| --- | --- |
| well-treatment-matrix.png | Lead image: actual results for nine synthetic treatments |
| import-channel-mapping.png | Bulk import: visible channel mapping and review tabs |
| rule-library.png | Four library categories, hydraulic-fracturing screening rules |
| user-rule-profiles.png | Named local rule profile |
| replay-debugger.png | Exact QA/QC evidence sample and affected channel |
| breakpoint-editor.png | Stateful rate-of-change breakpoint |
| well-investigation-tree.png | Active well, treatments and saved investigation |
| investigation-report.png | Actual offline HTML report |

All eight images are staged in the temporary Playwright results folder. If a UI
step fails, the public README gallery and existing PNGs are left untouched. Once
every capture succeeds, the script copies the images into this directory and
replaces only the marked screenshot gallery in the root README.

Before committing, open the new PNGs and confirm they have current labels, no
error notices, legible chart framing and correct synthetic sample context.
Check that all nine treatments were processed, the expected finding opened its
own sample/channel, and no private path or customer information appears.

```powershell
cd ..\..
git status --short
git diff -- README.md
```

If a locator fails, inspect the trace and staged screenshots under
`src/MetricBreak.Web/test-results/readme-screenshots`. Update the locator for the
current UI, rerun, and review all images. The screenshot capture is opt-in and
not part of the standard Playwright suite.
