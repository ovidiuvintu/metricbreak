# MetricBreak v0.1.0-beta.7

**Investigation Reliability Release**

MetricBreak is an offline-first debugger for recorded time-series telemetry.
This maintenance release corrects chart previews for saved investigations and
retains the full engineering evaluation workflow, including the introductory
Pump Trip and comprehensive Stage Forensics sample projects.

## What's new in beta.7

- **Saved investigation chart reliability:** Corrected the “The selected channel
  is no longer available” error when charting an inactive saved investigation.
  Channel selections are resolved by their exact name, unit and value type
  when temporary imports regenerate internal channel IDs.
- **Recording isolation:** Chart previews do not display sample data from a
  previously selected recording, even when the recordings share channel names.
  Live replay sessions continue to resolve channels by their internal IDs.
- **Project-free investigations:** Corrected the full-sample chart request
  for saved investigations that are not associated with a project.
- **Regression coverage:** Added tests for regenerated channel IDs, missing or
  ambiguous channels, recording isolation, and gap preservation. The Stage
  Forensics browser regression now opens Stage 16 charts while the Stage 14
  replay session remains active.

## Included sample projects

- **Pump Trip:** A three-minute synthetic recording for a quick introduction
  to replay, conditional breakpoints, and bookmarked evidence.
- **Stage Forensics:** Four deterministic, matched three-hour recordings
  covering a clean reference treatment, process disturbances, sensor integrity,
  and recording gaps and duplicate timestamps. Five saved investigations,
  including a completed Stage 14 example, demonstrate stateful and composite
  breakpoints, hidden-channel rules, calculated channels, investigation reports,
  and multi-recording triage. Start from **Dashboard → Explore Stage Forensics**.
  The scenarios are generated locally without additional downloads.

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

1. Download `MetricBreak-0.1.0-beta.7-win-x64.zip` from GitHub Releases.
2. Extract the entire archive into a local directory.
3. Run `Launch.cmd`.
4. Choose **Try the sample**, **Explore Stage Forensics**, or import your own CSV.

No .NET SDK, Node.js, Docker, or cloud account is required at runtime.
Verify the actual product version and build identifier in **Settings → About**.

## Evaluation feedback

We welcome feedback on usability, CSV compatibility, performance, and the
investigation workflow. Please include the version and build identifier, steps
to reproduce any issues, and sanitized or synthetic evidence where possible.
Do not share confidential operational data in public reports.

The release packaging command appends the exact build identifier and runtime
to the copy of these notes included with each downloadable archive.
