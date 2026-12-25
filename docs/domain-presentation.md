# Hydraulic fracturing terminology

MetricBreak defaults to **Hydraulic fracturing** presentation. Under **Settings → Engineering domain**, choose **General telemetry** to use the original terminology without changing any underlying data or project.

| General telemetry | Hydraulic fracturing |
| --- | --- |
| Dashboard | Overview |
| Projects / Project | Wells / Well |
| Recordings / Recording | Treatments / Treatment |
| Investigations (navigation) | Stage investigations |
| Stage (an interval marker inside a recording) | Treatment stage (some chart and report labels still use “phase”) |
| Event | Treatment event |
| Triage | Well Triage |
| Triage rules | QA/QC rules |
| Breakpoint | Breakpoint |
| Investigation | Investigation |
| Bookmark | Bookmark |

In frac operations a numbered stage often corresponds to an entire treatment; do not call its internal pad, proppant ramp or flush intervals additional frac stages. A treatment CSV can contain multiple numbered stages or partial treatment data. MetricBreak does not infer these identities from filenames or force one file per stage. Existing well and treatment names, original CSV fields, channel units, event/phase names, timestamps and user annotations remain unchanged.

The setting is a browser-local presentation preference. Saved investigations carry an optional `uiState.presentation` value for report labels; reopening a saved investigation does not override your workspace preference. Old investigations and unknown presentation values produce general-telemetry reports. Save an investigation in the selected mode to generate reports with its terminology. The UI preference itself does not make an investigation dirty.

API routes and domain models retain neutral project/recording identifiers; CSV timeline syntax (`Event`, `Stage`), breakpoints, replay, anomaly scanning and numerical calculations remain industry-agnostic. Technical identifiers and backend error messages may still use neutral terminology. The frac presentation also provides a single-active-well workflow, treatment-grouped investigation navigation, bulk treatment intake into the active well, and a Well Treatment Matrix that scans the active well's archives using the existing triage evaluator. Switching to General telemetry restores the original general multi-project workflow. The consolidated well-level audit report remains a future feature.

See [Single-active-well workspace](single-active-well.md) and [Well-wide treatment QA/QC](well-treatment-triage.md).

## Regression checks

Run from the repository root: `dotnet test`. From `src/MetricBreak.Web`: `npm ci`, `npm run build`, `npm run test:run`, and `npm run e2e`. Existing Playwright scenarios use the neutral terminology; the domain presentation browser test exercises both profiles.
