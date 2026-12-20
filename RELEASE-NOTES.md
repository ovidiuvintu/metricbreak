# MetricBreak v0.1.0-beta.4

Debugger Usability and Reliability — engineering evaluation release of the
offline-first debugger for recorded time-series telemetry.

MetricBreak brings familiar software debugging workflows to engineering
recordings: discover unexpected behavior, define conditions, replay the
surrounding observations, and preserve evidence for further investigation.

## What's new in beta.4

- The breakpoint-hit panel preserves the last recorded hit while the replay
  cursor moves. It distinguishes the current hit from the last hit.
- **Go to hit** returns to the original matching sample without starting
  playback; **Bookmark hit** preserves that sample even when the cursor
  is elsewhere.
- **What changed before this hit?** remains available while inspecting the
  lead-up to an event.
- Dismiss the hit panel without disabling the breakpoint or discarding saved
  evidence. A subsequent hit opens the panel again.
- Playback shows a compact hit indicator. Reset, stop, or replacing the
  recording clears the previous hit; saved investigations can restore their
  own evidence.
- Updated debugger button styling, documentation, and regression coverage.

## Core capabilities

- Import CSV recordings with typed channels and replay recorded telemetry
  forward or backward.
- Set threshold, composite, hold-duration, rate-of-change, flatline, and
  missing-data breakpoints.
- Discover statistical anomalies and inspect grouped episodes.
- Create calculated engineering channels and load reusable import presets.
- Inspect recording discontinuities without inventing missing observations.
- Bookmark evidence and save or reopen investigations.
- Review multiple recordings through deterministic triage rules.
- Export printable HTML engineering investigation reports, Excel bookmark
  context, and JSON investigation documents.
- Explore the built-in pump-trip scenario and additional reproducible
  hydraulic fracturing and chromatography demonstrations.
- Operate locally without uploading operational data to the cloud.

## Beta limitations

- Intended for post-event engineering evaluation, not production monitoring
  or automated equipment control.
- Validation against real-world industrial recordings is ongoing.
- Statistical anomaly suggestions require engineering interpretation and
  do not establish root cause.
- Synthetic datasets are intended for demonstration and testing.
- Clean-Windows offline first-launch validation remains outstanding.
- Back up important recordings and investigations before upgrading.

## Installation

1. Download `MetricBreak-0.1.0-beta.4-win-x64.zip` from GitHub Releases.
2. Extract the entire archive into a local directory.
3. Run `Launch.cmd`.
4. Choose **Try the sample** or import your own CSV recording.

No .NET SDK, Node.js, Docker, or cloud account is required at runtime.
Verify the actual product version and build identifier in **Settings → About**.

Feedback on usability, compatibility, performance, and investigation workflows
is welcome.

The release packaging command appends the exact build identifier and runtime
to the copy of these notes included with each downloadable archive.
