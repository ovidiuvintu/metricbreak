# README screenshot gallery

The included investigation-report-design.png is the approved illustrative report
design, reconstructed from the bundled synthetic pump-trip recording. It is not
a screenshot of the running exporter.

To regenerate the public README gallery with **real application screenshots**,
run the opt-in Playwright capture workflow from a source checkout on Windows
(with .NET 10, Git, Node.js 22 LTS and the frontend dependencies installed):

```powershell
cd src\MetricBreak.Web
npm ci
npx playwright install chromium
npm run e2e -- --config=playwright.screenshots.config.ts
```

The screenshot configuration uses the existing E2E infrastructure: an isolated
temporary data/workspace directory and separate API/web ports (5169/5273).
It will not reuse your running Windows beta or access real project recordings.
If either port is already in use, stop the conflicting test server first.

The capture runs at 1920 × 1080 CSS pixels for application views, with a taller
1280 × 1440 view of the generated offline HTML report. It exercises the actual
application against bundled or in-memory synthetic CSV data:

- well-treatment-matrix.png (lead image: scanned Stage Forensics well)
- well-investigation-tree.png (active well, treatments and bookmark evidence)
- replay-debugger.png
- anomaly-detection.png
- breakpoint-editor.png
- triage.png
- investigation-workspace.png
- investigation-report.png

All eight PNGs are staged first. The capture explicitly selects the hydraulic-fracturing
presentation, even though the normal E2E test server uses general mode. The two
well views use a fresh isolated sample well; the matrix runs the real configured
missing-row and duplicate-timestamp rules, not simulated results. On success,
the marked screenshot block in the root README is replaced with links to the captured images. No missing image
links are inserted if a UI step fails; diagnostics stay in the Playwright output.

Review the rendered PNGs before committing them. In particular, confirm the
visible labels, selected channels, chart framing, absence of error notices,
that all four matrix treatments were processed, and that no private data or
local paths are shown.

```powershell
git status --short
git diff -- README.md
```

If the capture fails because a UI label has changed, inspect the Playwright trace
under test-results/readme-screenshots and update the matching locator in the
capture test. The screenshot workflow is opt-in and is not part of the normal
E2E suite.
