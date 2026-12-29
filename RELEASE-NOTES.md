# MetricBreak v0.1.0-beta.14

**Treatment Identity, Frac QA/QC and Archive Integrity**

MetricBreak is an offline-first engineering debugger for recorded time-series
telemetry, with a dedicated post-job hydraulic-fracturing QA/QC workflow.
Debug your data. No code required.

## What's new in beta.14

- **Treatment identification review:** Edit the treatment name, optional frac
  stage number, well name and API/UWI in the single-treatment wizard or
  bulk-treatment import. Exclude files during bulk review. The CSV preview
  recognizes supported metadata preambles and structured filenames; the
  identity form currently uses its own filename suggestions, so review and
  complete the fields rather than assuming all preview metadata was applied.
- **Destination well identity:** Configure an optional well API/UWI.
  The backend checks treatment identities against the destination well;
  conflicts with detected or entered identity require explicit confirmation
  and a reason. Configured-well API/UWI validation accepts 10–14 digits
  after removing spaces and hyphens.
- **Source traceability:** Treatment registration retains confirmed and
  detected identities, source checksum and size, review time and override
  reason. Inspect the identity status and details in Well QA/QC. These are
  metadata-based checks, not regulatory verification.
- **Frac QA/QC screening profile:** Select **Add hydraulic fracturing QA/QC
  profile** in the well matrix's rules editor to append editable screening
  rules for sustained pressure rise with non-increasing slurry rate,
  pressure flatline during pumping, rapid rate reduction and missing
  pressure/rate measurements. Review channel mappings and units
  (`Treating_Pressure` in psi and `Slurry_Rate` in bbl/min) and adjust
  thresholds before scanning. Default data-quality rules remain available.
- **Treatment registration safeguards:** Stage, hash-check and publish a
  treatment archive before updating the manifest. Caught archive and manifest
  write failures use best-effort cleanup; registration retries with the same
  recording ID and matching metadata are idempotent.
- **Archive integrity:** Recording import/open paths that have a saved source
  identity check expected SHA-256 and byte length; checksum mismatches can
  raise explicit integrity errors rather than replay silently altered bytes.
  The well QA/QC scanner also checks archived recording identity.
- **Synthetic commercial workload harness:** Opt-in Windows benchmark for
  1, 10, 40, 60 or 100 generated treatment CSVs. Collect import, scan,
  replay, cancellation and sampled memory measurements, alongside
  deterministic source checks and expected data-quality outcomes. See
  [benchmark instructions](https://github.com/ovidiuvintu/metricbreak/blob/v0.1.0-beta.14/benchmarks/README.md).
  This release does not claim a measured field-data performance target or
  a speedup over Excel/Python.

## Core capabilities

- Work with one active frac well at a time, or use the General telemetry
  presentation with the underlying industry-neutral engine.
- Import individual timestamped CSVs, or archive a batch of up to 100
  compatible treatment files with one reviewed mapping. Reuse confirmed
  timestamp formats, canonical channel names and real unit conversions.
- Scan all archived treatments in the active well with the Well Treatment
  Matrix; drill down from matched conditions to recorded samples.
- Find statistical anomalies, inspect synchronized channels and set
  conditional, composite and stateful breakpoints (including channels
  not currently plotted).
- Step forward or backward, replay recorded samples, inspect discontinuities
  and compare compatible channels from two recordings using the existing
  comparison workflow.
- Define calculated channels and reusable import presets.
- Save and reopen investigations, add bookmarks and notes, export HTML
  engineering reports and Excel bookmark evidence, and share editable
  investigation ZIPs with original CSVs.
- Explore the guided built-in Pump Trip example. Advanced synthetic recordings
  and presets remain available for manual import.
- Run locally using the self-contained Windows package or Docker, without
  uploading operational recordings to a cloud service.

## Try the well QA/QC workflow

1. Create or open a well in Hydraulic fracturing presentation and optionally
   configure its API/UWI.
2. Choose **Treatments → Import treatments**. Review the timestamp/channel
   mapping and each treatment's identity; exclude unrelated files and confirm
   only intentional identity overrides.
3. Open **Well Triage → Well QA/QC**, review the default data-quality rules
   and optionally append the frac screening profile. Choose **Scan well**.
4. Inspect matched and unevaluated rules. Select an evidence location to open
   replay, investigate the recorded conditions and save bookmarks.
5. Export a saved investigation as an HTML report, Excel bookmark evidence
   or an editable investigation ZIP.

## Beta limitations and compatibility

- Normal recording limits remain 32,400 samples and 100 channels, including
  calculated channels. Bulk imports accept up to 100 files; calculated
  channels still require single-file import. Manual file triage remains
  limited to eight files.
- Bulk intake uses one shared confirmed mapping. Files with incompatible
  ordered headers or declared units are skipped. Header aliases and
  engineering thresholds are illustrative, not certified vendor mappings
  or validated equipment limits.
- Identity suggestions and statuses depend on available metadata. Not all
  parsed preamble or filename fields populate the import form.
  Identical CSV content with different recording IDs can still be
  registered independently. Full interrupted-import/orphan recovery and
  concurrent-registration guarantees remain future work. Failed imports can
  leave unreferenced catalog entries.
- Well scan results remain in memory; switching wells or reloading discards
  them. Persisted well-level audit exports, design-vs-actual scorecards,
  enhanced visual treatment overlay and larger-recording support remain
  planned.
- Statistical anomaly suggestions and QA/QC matches are not diagnoses or
  proof of equipment failure. Review actual data, process conditions, units
  and discontinuities. Intended for post-event evaluation, not control.
- Existing mapped investigations use schema v4. Do not downgrade a workspace
  containing mapped recordings. Back up important recordings,
  investigations, mappings and well manifests before upgrading.
- Investigation ZIPs include the original source data and saved notes; they
  are neither encrypted nor redacted.
- Real-world recording validation, clean-Windows offline first launch,
  and performance validation on the exact distributed build remain release
  checks. README screenshots may show older terminology.

## Installation

1. Download `MetricBreak-0.1.0-beta.14-win-x64.zip` and the accompanying
   `SHA256SUMS.txt` from GitHub Releases.
2. Verify the downloaded archive's SHA-256, then extract the entire archive
   into a local directory.
3. Run `Launch.cmd`.
4. Open a built-in example or import recordings into a well.

No .NET SDK, Node.js, Docker or cloud account is required at runtime.
Verify the product version and build identifier in **Settings → About**.

## Evaluation feedback

Feedback from completions engineers and other engineering users is welcome,
especially on well-wide triage, identity review, CSV compatibility,
performance, usability and reproducible investigations. Include the version
and build identifier, reproduction steps and sanitized or synthetic evidence.
Do not share confidential operational data in public reports.

The Windows release packaging command appends the exact build identifier
and runtime to the copy of these notes included in the downloadable archive.
