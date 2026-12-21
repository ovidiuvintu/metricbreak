# MetricBreak v0.1.0-beta.8

**Playback and Usability Release**

MetricBreak is an offline-first debugger for recorded time-series telemetry.
This maintenance release improves playback stability and investigation tree
readability while preserving the full engineering evaluation workflow.

## What's new in beta.8

- **Playback UI stability:** Removed the animated breakpoint-hit loading bar
  that appeared and disappeared during sliding-window playback. The existing
  textual scanning status remains available, without the extra progress bar
  changing the chart's available height on every refresh.
- **Investigation tree readability:** Increased indentation for investigation
  leaves, chart and source folders, and their children. Long source filenames
  can wrap within the tree.
- **Regression coverage:** Added checks for hit-status refresh without a
  progress bar and for investigation tree indentation.

## Reliability improvements retained from beta.7

- Saved-investigation chart previews resolve regenerated channel IDs by exact
  channel name, unit and value type.
- Chart previews remain isolated from other recordings, even where channel
  names overlap.
- Project-free investigations request their full recording sample range.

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

1. Download `MetricBreak-0.1.0-beta.8-win-x64.zip` from GitHub Releases.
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
