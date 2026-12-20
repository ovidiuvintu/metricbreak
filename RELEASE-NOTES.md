# MetricBreak v0.1.0-beta.3

Third beta release of the offline-first telemetry debugger, focused on
engineering investigations, usability, and representative industrial datasets.

## What's new

- Calculated channels for derived engineering measurements.
- Hydraulic fracturing stage forensics sample and reusable presets.
- Deterministic synthetic telemetry generator.
- Hydraulic fracturing and chromatography investigation scenarios.
- Organized sample datasets with answer keys and demonstration guides.
- Removal of legacy recordings in favor of deterministic regression fixtures.
- Improved chart navigation, pointer behavior, and tooltip positioning.
- Renamed Reset zoom to Fit page to clarify chart navigation.
- Expanded automated regression and end-to-end testing.
- Refreshed README documentation and application screenshots.
- Repository cleanup and packaging improvements.

## Core capabilities

- Import CSV recordings with typed channels.
- Replay recorded telemetry forward and backward.
- Define conditional, composite, and stateful breakpoints.
- Discover statistical anomalies automatically.
- Investigate recording discontinuities and sensor abnormalities.
- Calculate derived engineering channels.
- Bookmark evidence and save or reopen investigations.
- Review multiple recordings through triage rules.
- Generate printable engineering investigation reports.
- Operate locally without uploading operational data to the cloud.

## Beta limitations

- Validation against real-world industrial recordings is ongoing.
- Statistical anomaly suggestions are not confirmed equipment diagnoses.
- Synthetic datasets are intended for demonstration and testing.
- Clean-Windows offline installation validation remains outstanding.
- Back up important recordings and investigations before upgrading.

## Installation

1. Download the Windows ZIP archive from GitHub Releases.
2. Extract the entire archive into a local directory.
3. Run Launch.cmd.
4. Open the built-in sample or import your own CSV recording.

No .NET SDK, Node.js, or Docker installation is required.

The release packaging command appends the exact build identifier and
runtime to the copy included with each downloadable archive.
