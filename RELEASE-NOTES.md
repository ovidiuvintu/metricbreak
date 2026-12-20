# MetricBreak v0.1.0-beta.5

Independent Breakpoint Channels — engineering evaluation release of the
offline-first debugger for recorded time-series telemetry.

MetricBreak brings familiar software debugging workflows to engineering
recordings: discover unexpected behavior, define conditions, replay the
surrounding observations, and preserve evidence for further investigation.

## What's new in beta.5

- Chart visibility is independent of breakpoint evaluation. Create rules on
  any applicable imported channel, including calculated channels, even when
  the channel is not displayed.
- The single and composite breakpoint editors identify unplotted channels
  as **Not on chart**. Hiding a channel does not disable its breakpoints.
- Replay and forward/backward breakpoint navigation no longer automatically
  reveal hidden breakpoint channels. Use **Show channel** or
  **Show related channels** in the hit panel when you want to inspect them.
- You can configure and run an investigation with no channels plotted,
  and reveal channels when needed.
- **Bookmark hit** preserves relevant hidden-channel evidence without
  changing the live chart. Saved investigations restore chart selection
  independently of their breakpoint definitions.
- Expanded regression coverage for hidden channels, calculated channels,
  composite breakpoints, hit navigation, and saved investigations.

## Core capabilities

- Import CSV recordings with typed channels and replay recorded telemetry
  forward or backward.
- Set threshold, composite, hold-duration, rate-of-change, flatline, and
  missing-data breakpoints.
- Discover statistical anomalies and inspect grouped episodes.
- Create calculated engineering channels and load reusable import presets.
- Inspect recording discontinuities without inventing missing observations.
- Inspect pinned breakpoint hits with **Go to hit** and
  **What changed before this hit?**, bookmark evidence, and save or reopen
  investigations.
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

1. Download `MetricBreak-0.1.0-beta.5-win-x64.zip` from GitHub Releases.
2. Extract the entire archive into a local directory.
3. Run `Launch.cmd`.
4. Choose **Try the sample** or import your own CSV recording.

No .NET SDK, Node.js, Docker, or cloud account is required at runtime.
Verify the actual product version and build identifier in **Settings → About**.

Feedback on usability, compatibility, performance, and investigation workflows
is welcome.

The release packaging command appends the exact build identifier and runtime
to the copy of these notes included with each downloadable archive.
