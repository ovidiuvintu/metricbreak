# MetricBreak v0.1.0-beta.6

**Engineering Evaluation Release — Stage Forensics**

MetricBreak is an offline-first debugger for recorded time-series telemetry.
This release introduces a comprehensive synthetic investigation project alongside
the introductory Pump Trip sample. It is intended for hands-on evaluation by
engineers investigating recordings from their own equipment and operations.
The next development phase focuses on feedback, bug fixes and reliability.

## What's new in beta.6

- **Stage Forensics sample project:** Choose **Dashboard → Explore Stage
  Forensics** for a guided 20–30 minute engineering exercise. The sample
  creates a separate project without replacing existing projects or investigations.
- **Four deterministic, matched three-hour recordings:** A clean reference
  treatment (Stage 13), multiple process disturbances (Stage 14), sensor
  integrity issues (Stage 15), and recording gaps and duplicate timestamps
  (Stage 16). The scenarios are generated locally without additional downloads.
- **Ready-to-use investigation exercises:** Preconfigured threshold, composite,
  hold-duration, rate-of-change, flatline, and missing-data breakpoints, with
  hidden-channel rules demonstrating replay independently of chart visibility.
  Calculated channels include hydraulic horsepower, treating-pressure rate of
  change, proppant delivery rate, and stage slurry volume.
- **Completed investigation example:** Review Stage 14 with five annotated
  bookmarks, saved chart context, the pressure-limit breakpoint hit, and an
  exportable engineering investigation report.
- **Multi-recording triage:** Add all four Stage Forensics recordings directly
  to the triage workspace using the existing rule set and review which files match.
- **Guided walkthrough and regression coverage:** The Stage Forensics workflow
  includes exercise instructions and an answer key. Automated coverage for
  generation, provisioning and the end-to-end investigation workflow has been added.
- The original three-minute Pump Trip sample remains available as a quick
  introduction.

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

1. Download `MetricBreak-0.1.0-beta.6-win-x64.zip` from GitHub Releases.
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
