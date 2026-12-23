# MetricBreak v0.1.0-beta.11

**Shareable Investigations**

MetricBreak is an offline-first debugger for recorded time-series telemetry.

## What's new in beta.11

- **Portable investigations:** Export a saved investigation and its original,
  unmodified CSV recording together in an ordinary ZIP file.
- **Offline import:** Import a received ZIP into an open project or without a
  project. Reopen the imported copy to continue the investigation without
  needing access to the sender's computer, workspace, or recording path.
- **Preserved investigation context:** Retain saved breakpoints, bookmarks,
  notes, calculated channels, timeline events and stages, chart configuration,
  and replay position.
- **Independent copies:** Every successful import creates new investigation and
  recording identities. Existing investigations and original recordings are
  not overwritten.
- **Archive validation:** Check the supported investigation schema, archive entry
  names and sizes, original CSV SHA-256, sample count, and replay restore
  compatibility before saving.
- Added import/export controls in the Investigations explorer, automated
  round-trip and invalid-archive test cases, and updated workflow documentation.

### How to share

1. Save the investigation.
2. Open **Investigations** and choose **Export ZIP** for the active saved
   investigation or **Export selected ZIP** from a saved preview.
3. Download and share the ZIP with an authorized recipient.
4. In the receiving MetricBreak workspace, choose **Import investigation ZIP**,
   select the destination project or **No project**, and open the imported copy.
5. Switch to **Recordings** to continue replaying the evidence.

The archive contains exactly `investigation.json` and `recording.csv`.
Only the last saved revision is included. Unsaved edits, other recordings,
revision history and unbookmarked anomaly suggestions are not bundled.
The ZIP contains the full source recording and saved notes; it is neither
encrypted nor redacted.

## Existing capabilities

- Replay CSV telemetry forward or backward; define conditional, composite,
  threshold, hold-duration, rate-of-change, flatline and missing-data breakpoints,
  including on channels not currently plotted.
- Inspect current sample values, discover statistical anomalies and promote
  supported findings into breakpoints.
- Create calculated engineering channels and reusable import presets.
- Inspect recording discontinuities without inventing missing observations.
- Save, reopen and annotate investigations, compare recordings, and review
  multiple recordings using deterministic triage rules.
- Export standalone HTML engineering reports, Excel bookmark context and JSON
  investigation documents. ZIP sharing complements these evidence exports.
- Explore the three built-in sample projects: **Pump Trip**, **Stage Forensics**
  and **Advanced Frac Treatment**, a compact 90-minute treatment with four
  planted abnormalities and a completed example.
- Run locally using the self-contained Windows package or Docker, without
  uploading operational data to the cloud.

## Beta limitations

- Intended for post-event engineering evaluation, not production monitoring
  or automated equipment control.
- Normal recording limits remain 32,400 samples and 100 channels, including
  calculated channels. ZIP uploads and expanded CSV contents are each limited
  to 512 MiB; the JSON investigation document is limited to 16 MiB.
- Older chart layouts containing only channel IDs must be reopened and saved
  in the current app before sharing.
- An import storage failure after validation may leave an unreferenced local
  catalog recording; existing investigations are not overwritten.
- Statistical anomaly suggestions require engineering interpretation and
  do not establish root cause.
- Synthetic datasets, formulas and thresholds are illustrative rather than
  validated equipment models or operating limits.
- Real-world recording validation and clean-Windows offline first-launch
  validation remain ongoing.
- Back up important recordings and investigations before upgrading.
  See **Beta limits and release validation** in the README.

## Installation

1. Download `MetricBreak-0.1.0-beta.11-win-x64.zip` from GitHub Releases.
2. Extract the entire archive into a local directory.
3. Run `Launch.cmd`.
4. Open an example, import a CSV, or import an investigation ZIP.

No .NET SDK, Node.js, Docker, or cloud account is required at runtime.
Verify the product version and build identifier in **Settings → About**.

## Evaluation feedback

We welcome feedback on usability, CSV compatibility, performance, and the
investigation sharing workflow. Please include the version and build identifier,
steps to reproduce, and sanitized or synthetic evidence where possible.
Do not share confidential operational data in public reports.

The release packaging command appends the exact build identifier and runtime
to the copy of these notes included with each downloadable archive.
