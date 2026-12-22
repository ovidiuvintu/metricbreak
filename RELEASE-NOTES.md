# MetricBreak v0.1.0-beta.9

**Four-Stage Additive Forensics Release**

MetricBreak is an offline-first debugger for recorded time-series telemetry.
This release introduces a comprehensive advanced sample project, completing
the beginner, intermediate and advanced evaluation progression.

## What's new in beta.9

- **Four-Stage Additive Forensics:** A bundled eight-hour, 1 Hz synthetic
  hydraulic fracturing recording with 28,800 samples, four stages,
  25 recorded channels and ten calculated engineering channels.
- **Chemical delivery investigation:** Compare actual and target doses for
  friction reducer, biocide, scale inhibitor and dry gel additive. Investigate
  twelve planted process and sensor abnormalities using ten preconfigured
  threshold, composite, flatline and missing-data breakpoints.
- **Two saved investigations:** An exercise beginning at sample zero and a
  completed example with twelve bookmarks, notes and focused chart context.
  Review the evidence and export the engineering report or bookmark workbook.
- **Offline onboarding:** Create the advanced project from the dashboard.
  The CSV and native preset are bundled with the client; no external dataset,
  cloud service or generator is needed at runtime. Existing projects are not
  replaced.
- **Documentation and regression coverage:** Added a walkthrough, answer key,
  native-preset and project-creation tests, and a browser regression covering
  the advanced recording, replay and saved evidence. Retained the dashboard's
  project-free CSV import guidance.

## Reliability improvements retained from earlier betas

- Removed the breakpoint-hit loading bar that caused periodic playback flicker.
- Improved investigation tree indentation and long source filename wrapping.
- Saved-investigation charts resolve regenerated channel identifiers by exact
  name, unit and value type, and remain isolated from other recordings.
- Project-free investigations request their full recording sample range.
- Core replay semantics and recording limits are unchanged.

## Included sample projects

- **Pump Trip (beginner):** A three-minute synthetic recording for a quick introduction
  to replay, conditional breakpoints, and bookmarked evidence.
- **Stage Forensics (intermediate):** Four deterministic, matched three-hour recordings
  covering a clean reference treatment, process disturbances, sensor integrity,
  and recording gaps and duplicate timestamps. Five saved investigations,
  including a completed Stage 14 example, demonstrate stateful and composite
  breakpoints, hidden-channel rules, calculated channels, investigation reports,
  and multi-recording triage. Start from **Dashboard → Explore Stage Forensics**.
  The scenarios are generated locally without additional downloads.
- **Four-Stage Additive Forensics (advanced):** Investigate the longer treatment,
  delivery discrepancies, process signatures and sensor faults. Start from
  **Dashboard → Explore Four-Stage Additive Forensics** and compare the exercise
  with the completed example.

## Core capabilities

- Import CSV recordings with typed channels and replay recorded telemetry
  forward or backward.
- Set threshold, composite, hold-duration, rate-of-change, flatline, and
  missing-data breakpoints, including on channels not currently plotted.
- Inspect pinned breakpoint hits, step around events, and reveal related channels
  explicitly without changing breakpoint definitions or automatically changing
  chart visibility.
- Discover statistical anomalies, inspect grouped episodes, and promote supported
  anomaly suggestions to breakpoints.
- Create calculated engineering channels and load reusable import presets.
- Inspect recording discontinuities without inventing missing observations.
- Bookmark recorded evidence, save or reopen investigations, and review
  multiple recordings using deterministic triage rules.
- Export printable HTML engineering investigation reports, Excel bookmark
  context, and JSON investigation documents.
- Explore synthetic hydraulic fracturing and chromatography demonstrations or
  import your own recorded telemetry.
- Operate locally without uploading operational data to the cloud; run the
  self-contained Windows package or use Docker.

## Beta limitations

- Intended for post-event engineering evaluation, not production monitoring
  or automated equipment control.
- Validation against real-world industrial recordings is ongoing.
- Statistical anomaly suggestions require engineering interpretation and
  do not establish root cause.
- Synthetic datasets, calculated models and thresholds are illustrative, not
  validated equipment models or operational limits.
- Clean-Windows offline first-launch validation remains outstanding.
- See the README's **Beta limits and release validation** section for known
  limits and pending verification.
- Back up important recordings and investigations before upgrading.

## Installation

1. Download `MetricBreak-0.1.0-beta.9-win-x64.zip` from GitHub Releases.
2. Extract the entire archive into a local directory.
3. Run `Launch.cmd`.
4. Choose **Try the sample**, **Explore Stage Forensics**, **Explore Four-Stage Additive Forensics**, or import your own CSV.

No .NET SDK, Node.js, Docker, or cloud account is required at runtime.
Verify the actual product version and build identifier in **Settings → About**.

## Evaluation feedback

We welcome feedback on usability, CSV compatibility, performance, and the
investigation workflow. Please include the version and build identifier, steps
to reproduce any issues, and sanitized or synthetic evidence where possible.
Do not share confidential operational data in public reports.

The release packaging command appends the exact build identifier and runtime
to the copy of these notes included with each downloadable archive.
