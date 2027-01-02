# README screenshot gallery

The root README uses genuine application captures with synthetic data. The
existing Falcon 61H PNGs are from an earlier interface revision; the old
report image predates the executive QA/QC scorecard. The opt-in capture below
regenerates the gallery from the **real application**, not a mocked API or a
recreated interface.

## Regenerate the gallery

Run from a current source checkout with the .NET 10 SDK, Git and Node.js 22 LTS,
including the Mustang Draw demo and Reports workspace:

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

The capture shows the Mustang Draw loader and then uses exactly nine
checked-in three-hour synthetic recordings (061–069) of the fictional
Falcon 61H well in `samples/well`. Later treatment files in the same folder
are deliberately excluded. It reviews channel mapping, imports the nine
treatments, applies the Falcon demonstration profile, scans the well, opens
a matched finding, creates and reproduces a breakpoint, bookmarks its hit,
saves an investigation and opens Reports. Both HTML exports are generated
by the actual API. No full 48-treatment demo import is needed for the gallery;
see [Mustang Draw acceptance checks](../MUSTANG_DRAW_DEMO.md) for that separate
exercise.

Expected output (1920 × 1080 CSS pixels; report images 1280 × 1440):

| File | View |
| --- | --- |
| well-treatment-matrix.png | Lead image: current results for nine synthetic treatments |
| mustang-demo-launcher.png | Overview with the 4-well demo action |
| mustang-demo-dialog.png | Review before starting the local 48-treatment import |
| wells-workspace.png | Active well indicator with treatment and investigation counts |
| import-channel-mapping.png | Bulk import mapping and review tabs |
| rule-library.png | Rule library categories and hydraulic-fracturing rules |
| user-rule-profiles.png | Named local rule profile |
| replay-debugger.png | Exact QA/QC evidence sample and affected channel |
| breakpoint-editor.png | Stateful rate-of-change breakpoint |
| well-investigation-tree.png | Active well, treatments and saved investigation |
| reports-workspace.png | Completed well scan and saved-investigation export actions |
| well-qaqc-report.png | Actual multi-treatment HTML exception scorecard |
| investigation-report.png | Actual saved HTML executive QA/QC scorecard |

All 13 captures are staged in the temporary Playwright results folder. If a UI
step fails, the public README gallery and existing PNGs are left untouched.
After every capture succeeds, the script copies the images into this directory
and replaces only the marked screenshot gallery in the root README. Historical
images not linked from the gallery are retained; do not substitute a design
mockup for an actual report capture.

Before committing, open the new PNGs and confirm current labels, no error
notices, legible chart framing, and correct synthetic sample context. Check
that all nine treatments were processed, the expected finding opened its own
sample/channel, Reports shows enabled exports, the HTML scorecards display
the correct evidence and no private paths or customer information appear.

```powershell
cd ..\..
git status --short
git diff -- README.md
```

If a locator fails, inspect the trace and staged screenshots under
`src/MetricBreak.Web/test-results/readme-screenshots`. Update the locator
for the current UI, rerun, and review all images. The screenshot capture is
opt-in and not part of the standard Playwright suite.
