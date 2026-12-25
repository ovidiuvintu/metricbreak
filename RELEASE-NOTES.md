# MetricBreak v0.1.0-beta.13

**Bulk Treatment Intake and Well QA/QC**

MetricBreak is an offline-first debugger for recorded time-series telemetry.
Discover anomalies, set breakpoints, replay the evidence, and share reproducible
investigations — no code required.

## What's new in beta.13

- **Bulk treatment intake:** In a Fracturing presentation, open a well and import
  a folder or several treatment CSVs together. MetricBreak confirms one reusable
  mapping for the batch, applies it to matching files, archives compatible treatments,
  and reports mismatched or failed files without blocking the rest of the import.
- **Well-wide QA/QC scanning:** Review every registered treatment in the active
  well from the Well Treatment Matrix. The existing sequential scanner applies
  saved timestamp mappings, canonical channels and calculated definitions from
  each archived treatment, preserves per-treatment results, and supports cancel.
- **Bulk import validation:** Mismatched headers or units are skipped rather than
  silently reinterpreted. Import progress and per-file outcomes remain visible,
  and successful treatments become available to replay and archive-based triage.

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
  supported findings into breakpoints.
- Create calculated engineering channels and reusable import presets.
- Inspect recording discontinuities without inventing missing observations.
- Save, reopen and annotate investigations, compare recordings, and review
  multiple recordings using deterministic triage rules.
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
- Mapping profiles currently apply to the CSV import workflow, not batch triage.
  Maintained custom alias templates are local JSON files; confirmed profiles
  are stored locally and matched by exact ordered headers and declared units.
- Existing unmapped schema-v3 investigations remain readable. Mapped
  investigations use schema v4. Use beta.13 or later to open and share mapped
  evidence; do not downgrade a workspace that contains mapped recordings.
- Normal recording limits remain 32,400 samples and 100 channels, including
  calculated channels. ZIP uploads and expanded CSV contents are each limited
  to 512 MiB; the JSON investigation document is limited to 16 MiB.
- Older chart layouts containing only channel IDs must be reopened and saved
  in the current app before sharing. An import storage failure after validation
  may leave an unreferenced local catalog recording; existing investigations
  are not overwritten.
- Statistical anomaly suggestions require engineering interpretation and do
  not establish root cause. Synthetic datasets, formulas and thresholds are
  illustrative rather than validated equipment models or operating limits.
- Real-world recording validation and clean-Windows offline first-launch
  validation remain ongoing. Back up important recordings, investigations,
  and local mapping profiles before upgrading.
  See **Beta limits and release validation** in the README.

## Installation

1. Download `MetricBreak-0.1.0-beta.13-win-x64.zip` from GitHub Releases.
2. Extract the entire archive into a local directory.
3. Run `Launch.cmd`.
4. Open an example, import a CSV, or import an investigation ZIP.

No .NET SDK, Node.js, Docker, or cloud account is required at runtime.
Verify the product version and build identifier in **Settings → About**.

## Evaluation feedback

We welcome feedback on the import workflow, real-world CSV compatibility,
mapping accuracy, usability, performance and investigation sharing. Please
include the version and build identifier, steps to reproduce, and sanitized
or synthetic evidence where possible. Do not share confidential operational
data in public reports.

The release packaging command appends the exact build identifier and runtime
to the copy of these notes included with each downloadable archive.
