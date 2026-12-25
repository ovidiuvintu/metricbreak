# MetricBreak v0.1.0-beta.13

**Frac Well Workspace, Bulk Treatment Intake, and Well-Wide Treatment QA/QC**

MetricBreak is an offline-first debugger for recorded time-series telemetry.
Discover anomalies, set breakpoints, replay the evidence, and share reproducible
investigations — no code required.

## What's new in beta.13

- **Frac-default single-active-well workspace:** Production UI now defaults to
  Hydraulic fracturing. One well is active at a time. Treatments can be
  archived without creating an investigation. Stage investigations are
  organized by treatment. Switch wells with save, discard, or cancel when a
  draft has unsaved changes. General telemetry remains available in
  **Settings → Engineering domain**.
- **Bulk treatment intake:** With an active frac well, **Treatments → Import
  treatments** accepts a folder or multiple CSVs, up to 100 files per batch.
  Confirm one reusable timestamp and channel mapping for the batch, then
  archive matching files sequentially. Files whose ordered headers or declared
  units differ are skipped rather than silently reinterpreted, and per-file
  outcomes remain visible. Calculated channels still require single-file
  import. Numbered frac stages are not inferred from filenames.
- **Well QA/QC matrix:** With a frac well active, **Well Triage → Well QA/QC**
  scans every archived treatment sequentially, without the manual eight-file
  cap. The matrix reuses each treatment's saved timestamp mapping, canonical
  names, unit conversion and calculated channels, and rejects missing or
  unreadable archives rather than reporting success. Drill-down opens the
  matched sample. Results stay in memory; switching wells or reloading drops
  them. Manual eight-file triage remains on a second tab. Zero configured
  rules, unevaluated rules and failed scans are not treated as clean.
- **Optional anomaly noise filters:** Off by default. Set spike and step unit
  floors, a minimum frozen-signal duration, hide idle flatlines near zero, and
  an active-state gate of one or two numeric comparisons with optional
  transition grace. Dropouts and recording gaps stay visible. **Show hidden
  findings** rescans without filters. Default scans keep algorithm **2.3.2**.
  The inspector shows five results until more are revealed.
- **Updated README and supporting docs:** README now describes the well
  workflow, bulk intake, noise filters, new limits, and extra well-workflow
  release checks. See the single-active-well, well-triage, domain-presentation
  and CSV-mapping notes. Public README screenshots still use older General
  labels and do not yet show the well matrix.

### Try the new well workflow

1. Open or create a well in Hydraulic fracturing presentation.
2. Choose **Treatments → Import treatments**, select a folder or several CSVs,
   review the confirmed mapping, and archive matching files.
3. Open **Well Triage → Well QA/QC**, review the default missing-row and
   duplicate-timestamp rules, and choose **Scan well**.
4. Select a matched rule to open the archived treatment at the first matching
   sample. Choose **Back to Well Triage** to return.
5. In a treatment replay, open **Anomalies → Find anomalies**. Optional
   **Noise filters** stay off until you enter them; default scans are unchanged.

See [Single-active-well workspace](https://github.com/ovidiuvintu/metricbreak/blob/v0.1.0-beta.13/docs/single-active-well.md),
[Well-wide treatment QA/QC](https://github.com/ovidiuvintu/metricbreak/blob/v0.1.0-beta.13/docs/well-treatment-triage.md),
[Engineering domain presentation](https://github.com/ovidiuvintu/metricbreak/blob/v0.1.0-beta.13/docs/domain-presentation.md),
and [CSV mapping profiles](https://github.com/ovidiuvintu/metricbreak/blob/v0.1.0-beta.13/docs/csv-mapping-profiles.md)
for workflow details, supported conversions and compatibility.

## What's new in beta.12

- **Reusable CSV mapping profiles:** Save timestamp-column and format settings,
  canonical names, and confirmed unit mappings for a recurring CSV layout.
  Files with identical ordered headers and declared units can reuse the profile
  after review. Manage or remove profiles in **Settings → CSV mappings**.
- **Canonical channels and real unit conversion:** Standardize channel names
  across exports and convert compatible numeric values before calculations,
  breakpoints, anomalies, comparison and charting. Supported conversions
  include pressure, volumetric flow, volume and temperature. Original CSV
  bytes, timestamps, sample sequence and missing measurements remain unchanged.
- **Deterministic header auto-mapping:** The bundled common frac alias template
  proposes familiar names and compatible units in the explicit import wizard.
  Conflicting names and incompatible known units require review. Missing or
  unrecognized units are not guessed or silently relabeled.
- **Custom JSON alias templates:** Load an editable, local alias dictionary
  for another logger or domain. Review, apply, edit or remove suggestions
  before importing; no cloud service, AI or fuzzy matching is required.
- **Reproducible evidence:** The exact confirmed mapping is retained with
  recordings and saved investigations, including portable investigation ZIPs.
  Updating or deleting a reusable profile cannot reinterpret previously
  imported evidence. HTML reports retain source-to-canonical mapping provenance.
- Added mapping-validation tests, unit-conversion and investigation round-trip
  tests, frontend suggestion tests and browser regression coverage.

### Try the new import workflow

1. Open **Recordings → Import CSV** and select a recording.
2. Confirm the timestamp column and format.
3. Expand **Map channel names and units**; review the proposed aliases and units.
4. Choose **Apply suggested mappings**, adjust any uncertain mapping, and
   optionally load another alias template from a local JSON file.
5. Check **Save CSV mapping for matching files**, name the profile, and
   continue importing.
6. Import another file with the same ordered headers and declared units.
   Review the saved profile and continue the investigation.

See [CSV mapping profiles](https://github.com/ovidiuvintu/metricbreak/blob/v0.1.0-beta.13/docs/csv-mapping-profiles.md) for supported conversions,
template examples, and compatibility details.

## Core capabilities

- Replay recorded CSV telemetry forward or backward; define conditional,
  composite, threshold, hold-duration, rate-of-change, flatline and missing-data
  breakpoints, including on channels not currently plotted.
- Inspect current sample values, discover statistical anomalies and promote
  supported findings into breakpoints. Optional noise filters can hide selected
  spikes, steps and frozen signals without changing default scans.
- Create calculated engineering channels and reusable import presets.
- Reuse confirmed CSV mappings, canonical channel names and unit conversion.
- Inspect recording discontinuities without inventing missing observations.
- Save, reopen and annotate investigations, compare recordings, review multiple
  recordings using deterministic triage rules, and scan an active well's
  archived treatments in the Well Treatment Matrix.
- Export standalone HTML engineering reports, Excel bookmark context and JSON
  investigation documents.
- Share saved investigations and their original, unmodified CSVs as ordinary
  ZIP files. Import independent editable copies into an open project or
  without a project; saved replay position, breakpoints, calculated channels,
  chart configuration, stages, events and bookmarks are retained.
- Explore three built-in sample projects: **Pump Trip**, **Stage Forensics**
  and **Advanced Frac Treatment**, a 90-minute treatment with four planted
  abnormalities and a completed example.
- Run locally using the self-contained Windows package or Docker, without
  uploading operational data to the cloud.

### Share an investigation

Save the investigation, choose **Export ZIP** in the Investigations explorer,
and share the resulting archive with an authorized recipient. In the receiving
workspace, choose **Import investigation ZIP**, select a destination project
or **No project**, then open the imported copy and switch to **Recordings**.

The archive contains `investigation.json` and the original `recording.csv`.
Only the last saved revision is included. Unsaved edits, other recordings,
revision history and unbookmarked anomaly suggestions are not bundled.
The ZIP contains the complete source recording and saved notes; it is neither
encrypted nor redacted.

## Beta limitations and compatibility

- Intended for post-event engineering evaluation, not production monitoring
  or automated equipment control.
- Built-in common frac aliases are illustrative, not verified compatibility
  claims for specific service companies or vendor exports. Engineers must
  confirm channel meaning and units.
- Mapping profiles apply to the CSV import workflow. Manual file triage does
  not reuse saved import mappings; Well QA/QC uses the archived treatment's
  confirmed mappings and calculated definitions. Bulk intake confirms one
  mapping for files with the same ordered headers and declared units;
  mismatched headers are skipped. Calculated channels during bulk import,
  numbered-stage metadata, packaged frac rule packs, persisted well scan
  reports, well-level exports and automatic batch anomaly ranking are not
  implemented. No 40-treatment timing or field-data throughput guarantee is
  claimed.
- Well QA/QC results stay in the active workspace in memory. Switching wells
  or reloading discards them. Changing rules requires a rescan.
- Existing unmapped schema-v3 investigations remain readable. Mapped
  investigations use schema v4. Use beta.13 or later to open and share mapped
  evidence; do not downgrade a workspace that contains mapped recordings.
- Normal recording limits remain 32,400 samples and 100 channels, including
  calculated channels. Bulk intake accepts up to 100 CSV files per batch.
  ZIP uploads and expanded CSV contents are each limited to 512 MiB; the JSON
  investigation document is limited to 16 MiB.
- Older chart layouts containing only channel IDs must be reopened and saved
  in the current app before sharing. An import storage failure after validation
  may leave an unreferenced local catalog recording; existing investigations
  are not overwritten.
- Statistical anomaly suggestions require engineering interpretation and do
  not establish root cause. Optional noise filters hide selected findings;
  they do not recalibrate detectors. Synthetic datasets, formulas and
  thresholds are illustrative rather than validated equipment models or
  operating limits.
- Public README screenshots still use older General labels and do not show the
  well matrix. The first tutorial still describes the earlier Pressure > 150
  sample.
- Real-world recording validation and clean-Windows offline first-launch
  validation remain ongoing. Back up important recordings, investigations,
  and local mapping profiles before upgrading.
  See **Beta limits and release validation** in the README.

## Installation

1. Download `MetricBreak-0.1.0-beta.13-win-x64.zip` from GitHub Releases.
2. Extract the entire archive into a local directory.
3. Run `Launch.cmd`.
4. Open an example, import a CSV, import treatments into a well, or import an
   investigation ZIP.

No .NET SDK, Node.js, Docker, or cloud account is required at runtime.
Verify the product version and build identifier in **Settings → About**.

## Evaluation feedback

We welcome feedback on the well workflow, bulk intake, well QA/QC scanning,
anomaly noise filters, real-world CSV compatibility, mapping accuracy,
usability, performance and investigation sharing. Please include the version
and build identifier, steps to reproduce, and sanitized or synthetic evidence
where possible. Do not share confidential operational data in public reports.

The release packaging command appends the exact build identifier and runtime
to the copy of these notes included with each downloadable archive.
