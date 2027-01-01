# MetricBreak v0.1.0-beta.15

**Well QA/QC and Workflow Acceptance Beta**

MetricBreak is an offline-first debugger for recorded engineering time-series
data. This pre-release establishes a feature-frozen baseline for structured
acceptance testing, with hydraulic fracturing as the first dedicated engineering
workflow. It is intended for retrospective engineering evaluation, not
production-qualified monitoring, automated control, or equipment diagnosis.

## Highlights

- **Well-centric intake:** Recognize supported well name and API/UWI fields in
  CSV metadata, review advisory well matches and retain recordings with
  unresolved identity as unassigned. Create a well explicitly from valid
  unmatched CSV identity, then select related recordings for verified assignment
  without reimporting them. Review identity conflicts rather than guessing.
- **Bulk treatment review:** Separate timestamp, channel mapping and well
  destination sections so mapping controls are discoverable without scrolling
  through the entire import review. Compatible files can share one confirmed
  mapping; mismatched schemas require separate review.
- **Rule library:** Organize editable rules into Data quality, Hydraulic
  fracturing, User-defined profiles and Demonstration profiles. Built-in
  profiles append missing rules without replacing active rules. Save named
  local snapshots of rule definitions, thresholds and enable/disable states;
  loading a saved profile requires explicit replacement confirmation.
  The Falcon 61H profile is intentionally synthetic training data, not field
  operating limits.
- **Well QA/QC:** Scan archived treatments using their saved mappings and
  calculated channels. Use the collapsible, resizable rules pane, review
  confirmed channel mappings, distinguish incomplete evaluation from no
  findings and rescan after changing the rules.
- **Finding-to-evidence navigation:** Open an individual match at its exact
  recorded sample and page with the associated channel plotted when available.
  Return to the matrix without losing completed in-memory results while the
  well and archive identity are unchanged.
- **Chart investigation:** Independently zoom and pan X/Y ranges, use crosshair
  coordinate indicators, retain manually chosen viewports during replay, and
  use explicit Fit page/Fit Y controls. Playback should not move a manually
  selected viewport merely to follow the cursor; the cursor is visible when
  its sample lies within the view. Double-click is no longer a fit-page
  shortcut. Axis labels retain meaningful precision for small ranges.
- **Usability and regression coverage:** Fixed-header scrolling in the
  treatment catalog and Settings, clearer navigation and targeted
  regression tests for chart and well-triage workflows. Updated documentation
  describes the well-centered process and includes a reproducible screenshot
  capture workflow using synthetic recordings.

## Acceptance-testing focus

Use the checked-in fictional **Falcon 61H** treatment recordings 061–069 in
`samples/well/` from the source repository/tag. They include one-second
telemetry, well metadata, events, stages and intentionally planted deviations.
These files are training fixtures, not actual well data; the Windows package
includes the built-in guided pump-trip sample and does not promise to bundle
the full Falcon recording set.

1. Start the packaged application in a separate test workspace. Verify
   **Settings → About** shows this version and the expected commit identifier.
2. Import multiple treatment CSVs, review well identity and channel mappings,
   create/assign a well as appropriate, and verify sample and channel counts.
3. Configure data-quality and frac QA/QC rules; save and load a profile.
   For the Falcon files, select the demonstration profile and confirm channels.
4. Scan the complete well. Compare matched and unmatched results with
   independently specified expected signals; inspect not-applicable or failed
   rules instead of treating them as clean.
5. Open each selected finding, verify its exact cursor and channel, replay in
   both directions, change zoom while playing and exercise breakpoints.
6. Bookmark recorded evidence, save and reopen the investigation, verify
   revision isolation and export HTML, Excel and editable investigation ZIPs.
7. Restart the packaged application, verify source archive checksums and saved
   data, and run long-session responsiveness and memory checks.

Release acceptance requires results from the actual distributed build:
backend/frontend tests and repeated browser runs, a clean Windows offline
launch, manual acceptance cases, and investigation of failures. A synthetic
case validates software behavior, not physical diagnostic accuracy. No claim
is made that the field-validation or release-acceptance checklist has passed.

## Limitations and compatibility

- Recording import/replay supports up to 32,400 samples and 100 channels,
  including calculated channels. Bulk import supports up to 100 compatible
  CSVs; individual import is required to configure calculated channels.
  Manual file triage supports eight files.
- At most 20 enabled triage rules are applied per scan. Disabled drafts are
  retained. Well scan results are in memory and are not consolidated well
  audit reports; switching wells or reloading requires rescanning.
- Saved user-defined rule profiles are local to the browser/application
  origin, not included in a well folder or investigation ZIP. Exporting or
  synchronizing custom rule profiles between devices is not implemented.
- Channel aliases, inferred units, synthetic rule thresholds and statistical
  anomaly scores require review. Some gap/continuity semantics, slow-ramp
  detection, interrupted import recovery and independent field validation
  remain pending; consult the README for details.
- Well identity is based on available metadata, not regulatory verification.
  Identical content can be separately registered under different recording IDs.
- Original source recordings are preserved during normal analysis; destructive
  workspace reset and deletion operations have explicit confirmation.
  Back up and use a separate data/workspace directory for acceptance tests.
  Do not downgrade a workspace containing newer mapped investigations.
- Portable investigation ZIPs include complete source recordings and saved
  notes; they are neither encrypted nor redacted. Share only as authorized.
- Multiwell synchronization, field-validated fault diagnosis, persistent
  consolidated QA/QC reports and live telemetry ingestion are future work.

## Installation (Windows)

1. Download `MetricBreak-0.1.0-beta.15-win-x64.zip` and `SHA256SUMS.txt`
   from the matching GitHub pre-release (use the ARM64 archive instead if
   that is the packaged runtime).
2. Verify the archive SHA-256, then extract the entire ZIP into a separate
   local directory. Stop any earlier MetricBreak instance safely first.
3. Run `Launch.cmd`.
4. Verify **Settings → About**; try the bundled sample, then import the
   synthetic acceptance recordings from the source repository.

The self-contained Windows package does not require .NET SDK, Node.js,
Docker or internet access at runtime. Clean-machine offline launch remains
a release validation task. Docker users can build the same version from the
matching tag using the repository's documented workflow.

## Evaluation feedback

Record the version and build identifier, environment, test case ID, expected
and actual behavior, reproduction steps and synthetic/sanitized evidence.
Do not include confidential operational records or customer information in
public issue reports. Prioritize P0 data integrity, broken workflows and
reproducibility defects over new features during this testing period.

The Windows release packaging command appends the exact build identifier
and runtime to its copy of these notes.
