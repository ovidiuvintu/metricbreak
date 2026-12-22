# MetricBreak v0.1.0-beta.10

**Frac Treatment Investigation Release**

MetricBreak is an offline-first debugger for recorded time-series telemetry.

## What's new in beta.10

- **Advanced Frac Treatment:** One 90-minute, 1 Hz synthetic Stage 18
  treatment with 5,400 samples, 19 recorded channels, four calculated channels,
  three liquid additives and one dry additive.
- Optional matched Stage 17 reference CSV for manual import and elapsed-time
  recording comparison.
- **Complete operational chronology:** Pre-job preparation, line test, acid,
  breakdown, pad, proppant ramps, diverter, flush, pumps off, illustrative ISIP,
  5-/10-/15-minute shut-in readings and handover in both recordings.
- **Four preconfigured native breakpoints:** Friction reducer underdelivery,
  pump trip, pressure sensor freeze and potential screenout. The treatment
  exercise opens at sample zero; a completed example has four evidence bookmarks.
- **Simpler sample portfolio:** Pump Trip and Stage Forensics are unchanged;
  the original eight-hour recording and preset remain available for manual
  import. Existing projects are not replaced.
- Updated walkthrough, separate answer key, deterministic recording generator,
  regression tests and browser validation scenarios.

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
- **Advanced Frac Treatment:** A single compact 90-minute treatment with four
  planted abnormalities, four breakpoints and a completed investigation.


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

1. Download `MetricBreak-0.1.0-beta.10-win-x64.zip` from GitHub Releases.
2. Extract the entire archive into a local directory.
3. Run `Launch.cmd`.
4. Choose **Try the sample**, **Explore Stage Forensics**, **Explore Advanced Frac Treatment**, or import your own CSV.

No .NET SDK, Node.js, Docker, or cloud account is required at runtime.
Verify the actual product version and build identifier in **Settings → About**.

## Evaluation feedback

We welcome feedback on usability, CSV compatibility, performance, and the
investigation workflow. Please include the version and build identifier, steps
to reproduce any issues, and sanitized or synthetic evidence where possible.
Do not share confidential operational data in public reports.

The release packaging command appends the exact build identifier and runtime
to the copy of these notes included with each downloadable archive.
