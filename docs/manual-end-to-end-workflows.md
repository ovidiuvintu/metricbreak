# MetricBreak: 10 manual end-to-end test workflows

This is a hands-on acceptance plan for the current MetricBreak beta. It covers the main user journeys from startup through import, analysis, persistence and sharing. Workflows are intended to be performed in order; some build on data and investigations created earlier. Allow a few hours for a careful pass and additional time for setup.

**Status:** This document is a test plan, not a claim that these workflows have been executed. Record the actual result of each step. The suite gives broad functional coverage but cannot prove every feature, error condition, operating system, performance limit or security property. See [Coverage and follow-up](#coverage-and-follow-up).

## Before you start

1. Use a disposable installation or test workspace and a writable projects folder dedicated to this exercise. Back up any existing data first. Do not test deletion or workspace reset on a workspace containing anything valuable. A different browser tab or port alone does **not** isolate backend data; concurrent instances need separate data directories and project trees.
2. Start the application using the applicable instructions in [Development and deployment](development.md). For a source checkout on Windows, `Launch-MetricBreak.cmd` builds and launches the application; the first build may need internet access. Do not stop or interfere with another person's running instance.
3. In **Settings → About**, record product version and build identifier, plus OS, browser, installation type and date. Choose a unique run prefix such as `QA-20261228`; replace `QA` in project, well and mapping names below with that prefix to avoid collisions.
4. Unless a workflow says otherwise, use **Settings → Engineering domain → Hydraulic fracturing**. The UI may show **Well / Treatment / Stage investigations / Well Triage** where General telemetry shows **Project / Recording / Investigations / Triage**. Labels in dialogs can still use neutral terminology.
5. Prepare the fixtures below outside the projects folder so project deletion cannot delete the originals. Save each code block as UTF-8 CSV with the exact indicated filename. They contain synthetic values, not operating limits or equipment diagnoses. Sample sequences are zero-based.
6. Have a source checkout available for the checked-in Stage 14 CSV and preset, and the anomaly regression CSV. Packaged installations contain the guided sample, but these additional files must be obtained separately from the same source version. Also see [Sample catalog](../samples/README.md).
7. For each workflow record **Pass / Fail / Blocked / Not run**, actual observations, relevant sample numbers, screenshots or export filenames, and any error text. Never put confidential customer recordings or notes in a public issue.

### Fixture A: `QA-reference.csv`

```csv
Timestamp,Pressure,Rate
2026-12-20T10:00:00Z,100,10
2026-12-20T10:00:01Z,100,10
2026-12-20T10:00:02Z,100,10
2026-12-20T10:00:03Z,100,10
2026-12-20T10:00:04Z,100,10
2026-12-20T10:00:05Z,100,10
2026-12-20T10:00:06Z,100,10
2026-12-20T10:00:07Z,100,10
2026-12-20T10:00:08Z,100,10
2026-12-20T10:00:09Z,100,10
2026-12-20T10:00:10Z,100,10
2026-12-20T10:00:11Z,100,10
```

### Fixture B: `QA-event.csv`

The duplicate timestamp is at sequences 4 and 5; the interval from sequences 8 to 9 is five seconds. The pressure condition `> 150` first matches at sequence 6.

```csv
Timestamp,Pressure,Rate
2026-12-20T10:00:00Z,100,10
2026-12-20T10:00:01Z,100,10
2026-12-20T10:00:02Z,100,10
2026-12-20T10:00:03Z,100,10
2026-12-20T10:00:04Z,100,10
2026-12-20T10:00:04Z,100,10
2026-12-20T10:00:05Z,200,9
2026-12-20T10:00:06Z,200,9
2026-12-20T10:00:07Z,200,9
2026-12-20T10:00:12Z,100,10
2026-12-20T10:00:13Z,100,10
2026-12-20T10:00:14Z,100,10
```

### Fixture C: `QA-other-layout.csv`

```csv
Timestamp,Other
2026-12-20T10:00:00Z,1
2026-12-20T10:00:01Z,2
```

### Fixture D: `QA-alias.csv`

The second line declares source units. A matching second file can be made by copying these bytes to `QA-alias-second.csv`.

```csv
opaque_counter,TR_PRESS,SLRY_RATE
,[kPa],[L/min]
0,689.4757293168,158.987294928
1,1378.9514586336,317.974589856
```

Also create a plain-text file `QA-notes.txt` in the fixture folder. For workflow 3, put copies of fixtures A, B and C plus this text file in a dedicated `QA-bulk` folder, with no other CSV files. Keep the originals outside any project folder.

---

## 1. Launch, presentation and guided sample

**Goal:** Confirm startup, the two presentations and the basic replay path.

1. Start MetricBreak and open the local address reported by the launcher. In **Settings → About**, verify a product version and build identifier are shown; record them.
2. Select **Hydraulic fracturing** in **Settings → Engineering domain**. Verify the navigation uses well/treatment terminology. Switch to **General telemetry** and verify project/recording terminology, then return to Hydraulic fracturing.
3. Ensure no real well is active. From **Overview → Try the sample**, open the bundled pump-trip sample. If a well is active, the sample is added there; otherwise the application creates a sample well/project. Verify replay opens and note the sample name and initial position.
4. Use **Find next hit**. Verify an enabled sample breakpoint stops replay and displays a hit; write down the actual sequence and relevant values. Step backward, then forward, and use **Go to hit** if available. The hit and cursor should represent actual recorded samples.
5. Try playback and pause, change playback speed, and use reset/stop. Verify the cursor moves during playback, stops on pause and returns to the start on reset/stop.
6. Collapse and expand the inspector; switch among **Values**, **Channels**, **Breakpoints** and **Timeline**. Verify the session is retained. Review sample events/stages if present.

**Pass when:** Both presentations change terminology, the guided sample opens, replay controls work, and no data or session disappears merely from inspector navigation. Do not assume the older Pressure > 150 tutorial applies to the current bundled pump-trip sample.

## 2. Timestamp and channel mappings

**Goal:** Confirm mapping review, unit conversion configuration and reuse without modifying source CSVs.

1. Switch to **General telemetry**, with no active well, to keep this import project-free. Use **Recordings → Import recording** and choose `QA-alias.csv`.
2. In timestamp settings choose `opaque_counter` and **Relative elapsed seconds**. Verify the normalized preview represents seconds 0 and 1.
3. Expand **Map channel names and units** and inspect the built-in frac alias suggestions. Confirm `TR_PRESS [kPa] → Treating_Pressure [psi]` and `SLRY_RATE [L/min] → Slurry_Rate [bbl/min]`, then apply the suggestions. Check their names and units before continuing.
4. Check **Save CSV mapping for matching files**, name it `QA alias mapping`, and continue. Select the mapped channels and open the investigation. Inspect the first sample: approximately **100 psi** and **1 bbl/min** are expected. Source data must still contain the original kPa and L/min values.
5. Open `QA-alias-second.csv` with the same ordered headers and units. Review the matching mapping notice, timestamp preview and mappings; verify it is not silently marked for update. Continue and verify the same mapped channels are available.
6. In **Settings → CSV mappings**, confirm the profile appears. Optionally remove only this test profile after completing the workflow; confirm previously imported recordings remain usable. A reordered header or changed declared units should not be assumed to match the profile.

**Pass when:** The mapping is reviewed, numerical conversion is correct within display rounding, a matching file reuses it, and source files remain unchanged. Unit aliases are suggestions, not certified vendor mappings. See [Reusable CSV mappings](csv-mapping-profiles.md).

## 3. Well creation, identity and bulk intake

**Goal:** Confirm well-scoped archiving, import review and mixed-layout handling.

1. Switch to **Hydraulic fracturing**. Create a well named `QA Well A` in the dedicated test projects folder. Set a synthetic valid API/UWI, for example `1234567890`, if the well creation dialog offers it; otherwise use the well identity action. Verify the well is active.
2. Open **Treatments → Import treatments** (or **Bulk import treatments**) and select the `QA-bulk` folder. Confirm the representative header is `Timestamp,Pressure,Rate`, review the timestamp mapping, and verify one text file is ignored and the different-layout CSV is identified for skipping.
3. Review each included treatment's name and optional stage/well/API identity. Do not assume a filename suggestion is authoritative. Where the identity form supports it, deliberately enter a conflicting well identity and verify that an explicit confirmation and reason are required; correct it or provide a test reason before continuing. Record whether the scenario was available.
4. Complete the import. Expect **two compatible CSVs imported**, the different-layout CSV skipped, and no failed imports. Review the per-file results rather than relying only on the totals.
5. Select **Review in Well QA/QC** or return to **Treatments** and open the matrix. Confirm both archived treatments belong to `QA Well A`. If identity status is available in the matrix, open it and inspect the recorded identity and override reason, if one was used.
6. Verify the original fixture files are still present outside the project folder. Save or close any draft before continuing.

**Pass when:** Compatible files are archived in the active well, the incompatible layout is not silently remapped, and identity conflicts are not silently accepted. Bulk import supports at most 100 CSVs per batch and does not configure calculated channels.

## 4. Well-wide QA/QC and evidence drill-down

**Goal:** Distinguish matches, unevaluated rules and actual recorded evidence.

1. With `QA Well A` active, open **Well Triage → Well QA/QC**. Confirm the matrix lists `QA-reference` and `QA-event`.
2. Expand **QA/QC rules** and inspect the initial missing-row and duplicate-timestamp rules. If they have been changed, restore or configure those rules for this test. Optionally add the hydraulic-fracturing QA/QC profile and inspect its editable thresholds; this fixture does not have the canonical names/units required for those engineering checks, so review any **not applicable** results instead of interpreting them as clean.
3. Select **Scan well** and wait for **2/2 processed**. Confirm `QA-event` has a duplicate-timestamp match and is marked **Review**. Check `QA-reference` rule outcomes and distinguish a genuine no-match from unevaluated or failed rules. Counts are rule-specific, not counts of equipment failures.
4. Select the duplicate-timestamp finding and verify the opened treatment is `QA-event` at a relevant recorded sample. Inspect neighboring sequences 4 and 5 and their identical timestamps. Bookmark the evidence if useful.
5. Return to **Well Triage**. Confirm the completed matrix remains visible when returning from replay. Reload the page and verify the matrix results are not promised to persist; rescan if needed.
6. If convenient, scan a sufficiently large test well and select **Cancel scan** while it is running. Record this as **Not run** if the two-file scan finishes too quickly. Completed results should remain available in the current workspace and unprocessed treatments should not appear as successfully scanned.

**Pass when:** The duplicate is identified and opens recorded evidence, statuses are interpreted correctly, and the in-memory scan lifecycle behaves as described. A green/no-findings result is not proof of equipment health.

## 5. Manual multi-file triage

**Goal:** Exercise the separate card-based triage path and return from evidence.

1. In `QA Well A`, open **Well Triage → Manual file triage**. Select fixture A, B and C. This path accepts up to eight selected files and does not reuse saved import mappings or calculated definitions.
2. Add a **Channel condition** rule for `Pressure > 150`. Complete the rule and wait for the results to update.
3. Inspect **Rule details** on every card. `QA-event` should match, first at sequence 6; `QA-reference` should not match; `QA-other-layout` has no Pressure channel and should show the applicable unavailable/not-evaluated reason rather than a clean pressure result.
4. Open the matched event file at its first hit. Confirm **Current sample: 6**, inspect Pressure and Rate, and step backward to sample 5. Verify the prior pressure is 100 and the hit pressure is 200.
5. Return using **Back to triage / Back to Well Triage**. Confirm the file cards and rule results are available; reload and check saved manual-triage state as appropriate. Do not confuse these persisted manual references with the in-memory well matrix.

**Pass when:** Match, no-match and unevaluated outcomes are distinguished and the matching file opens at its evidence. Do not infer a root cause from a rule match.

## 6. Presets, calculated channels and breakpoint replay

**Goal:** Exercise deterministic multi-rule replay, derived channels and hidden-channel behavior.

**Inputs:** [`samples/frac_stage_14_screenout_cavitation.csv`](../samples/frac_stage_14_screenout_cavitation.csv) and [`samples/frac_forensics_presets.json`](../samples/frac_forensics_presets.json).

1. In `QA Well A`, use the explicit **Import treatment / Import CSV** wizard for the Stage 14 recording. Confirm timestamp settings and load the forensics preset. Verify the preview reports **3 calculations and 4 breakpoints** and review the mapped channel names and units.
2. Select treating pressure, slurry rate and hydraulic horsepower for the chart; leave at least one other relevant channel hidden. Continue through **Configure breakpoints** and choose **Debug** so replay starts paused at sample 0.
3. In **Breakpoints**, use the individual next-hit controls: the blender-level composite should hit sample **10**, the pressure-rate-of-change rule sample **18**, and treating pressure sample **20**. Use the pressure-rate rule's previous-hit control to return to **18**. Values and thresholds are illustrative; see the [Stage 14 answer key](../samples/README_FRAC_DEMO.md).
4. At a hit, inspect **What changed before this hit?**, step to the preceding sample and use **Go to hit**. Verify a hit involving hidden channels does not automatically change channel selection; use **Show channel / Show related channels** if offered.
5. Inspect hydraulic horsepower and its calculated status. Verify the value at sample 18 is approximately **15,743.21 HHP**, subject to display rounding. Do not interpret it as measured engine power.
6. Exercise a separate **Add breakpoint** dialog: inspect threshold/hold, rate-of-change, flatline and composite options, create one valid test rule, and verify it can be enabled/disabled or removed. For deterministic behavior, use the preset rules above rather than assuming this additional rule's hit sequence.
7. Bookmark one or more preset hits and save an investigation named `QA Stage 14`. Check that no scan or playback starts merely from creating a breakpoint.

**Pass when:** Preset definitions load, the specified deterministic hits are reached in both directions, derived values are visible, and chart visibility is independent of breakpoint evaluation.

## 7. Anomaly discovery, filters and chart context

**Goal:** Find a statistical candidate, inspect its evidence and preserve a useful observation.

**Input:** [`tests/fixtures/recordings/anomaly-regression.csv`](../tests/fixtures/recordings/anomaly-regression.csv). Use the same source revision as the running build.

1. Import the file through the explicit wizard, select `Treating_Pressure_psi`, and open paused without adding a breakpoint. Select **Scan for anomalies / Find anomalies** and wait for results.
2. In **Episodes**, expand and collapse an episode; then select **Individual findings**. Filter to **Sudden change** and channel `Scale_Inhibitor_Concentration_gpt`. On the regression fixture, look for the persistent upward change from **0 to 0.15**. Open its details and technical JSON; transition sequence **300** and confirmation sequence **319** are expected for the current regression algorithm.
3. Collapse and reopen the inspector, navigate away and return. Confirm the selected results and filters remain available in the active session without unexpectedly running a new scan.
4. Choose **Create breakpoint** on the finding. Review the proposal, set threshold **0.1**, and confirm. Verify the cursor stays at its current position; creating the rule does not itself run replay.
5. Select the finding to go to sample **300**, reveal its channel and focus the chart around the evidence. Use zoom, **Fit page**, axis assignment and **Layout: By unit / Overlay**. Verify the X-axis is sample sequence, not interpolated time.
6. Use **Bookmark anomaly**, enter a factual note and save it. Open **Noise filters**, set a large minimum frozen-signal duration such as `10000` seconds, rescan, and inspect any hidden-findings notice. If displayed, choose **Show hidden findings**. Actual findings can vary with source version and sensitivity; record deviations rather than treating a heuristic as a diagnosis.
7. Save the investigation as `QA anomaly review`, reload, and confirm the bookmark and promoted breakpoint remain. From sample 300, **Find next hit** on the new threshold should reach sample **307** on this fixture. The anomaly result list itself is not a saved investigation artifact.

**Pass when:** Evidence is navigable, filters behave visibly, and the saved bookmark and breakpoint survive reload. A scan is optional statistical assistance, not proof of cause or health.

## 8. Comparison, gaps and timestamp semantics

**Goal:** Compare a known reference and inspect discontinuities without inventing samples.

1. In `QA Well A`, open the archived `QA-event` treatment. Ensure `QA-reference` was archived in the same well. Select **Pressure** and **Rate**, and save or handle any unsaved changes before switching recordings.
2. Open the investigation's **Analysis** view and locate **Compare with a known-good recording**. Select `QA-reference`, align by **Sample number**, and choose **Compare**. Verify **12 sample pairs** are compared and Pressure/Rate differences are reported around sequences 6–8. Select a reported difference and verify it opens the corresponding sample in the current treatment.
3. Change alignment to **Timestamp**, optionally enter `0` for maximum time difference in milliseconds, and compare again. Inspect unmatched counts: matching is by elapsed time from each recording's start, and a reference sample may match more than one subject sample. Do not assume it is simultaneous dual-recording playback.
4. If both recordings with timeline events are available, choose **Event** alignment, select an event from each, and compare. Otherwise record event alignment as **Not run** rather than inventing event anchors.
5. Return to replay for `QA-event`. Inspect the duplicate timestamp at samples 4 and 5; each should remain a separate recorded observation. Examine the discontinuity between samples 8 and 9: five seconds elapsed at a nominal one-second cadence, with an estimated excess of four seconds. Inspect the gap marker if displayed, then step directly between samples 8 and 9. There must be no synthetic samples or interpolated readings.
6. Switch overlay/stacked layouts and zoom or pan around the gap; verify traces do not connect across a confirmed discontinuity. Check any missing-value display separately with a fixture that actually contains missing values.

**Pass when:** Comparison reports meaningful sample-aligned differences, timestamp matching and unmatched samples are explained, and replay preserves actual sequence and discontinuity boundaries. An event comparison needs suitable event-bearing inputs.

## 9. Save, reopen and share investigation evidence

**Goal:** Verify saved evidence and each supported sharing format, including an independent ZIP copy.

1. Open `QA Stage 14` or another saved test investigation. Create at least one bookmark with a descriptive title and note; select useful chart channels and zoom before bookmarking. Save the investigation and wait for confirmation.
2. In **Stage investigations / Investigations**, select the saved investigation. Inspect its **Bookmarks**, **Breakpoints**, **Charts**, **Analysis** and paginated **Source** as available. An inactive investigation selection is a preview; explicitly choose **Open investigation** to edit it.
3. Export the saved investigation as **HTML report**, **Excel**, **JSON** and **ZIP**. Open the HTML locally in a browser and inspect the source identity, notes, bookmark and plotted evidence. Open the workbook in a compatible spreadsheet viewer and inspect a bookmark worksheet. Confirm JSON contains saved investigation data. Record any unavailable viewer as **Blocked**, not Pass.
4. Inspect the ZIP contents without modifying them: it should include `investigation.json` and the original `recording.csv`. It contains the last saved revision, not unsaved edits, other treatments, complete revision history or unbookmarked anomaly results. Treat the full CSV and notes as sensitive.
5. Create or open a separate disposable destination well/project as allowed by the current presentation. Choose **Import investigation ZIP**, select the destination and file, then import. Open the imported copy and verify the name, recording, breakpoint, bookmark, notes and replay position. The copy must be independent; the original must remain available when its project is reopened.
6. Make an unsaved change, attempt to open another recording/investigation, and test **Cancel**. Verify the current work is retained. Repeat and choose **Save and continue**, then reopen to verify the change. Test **Discard and continue** only with an expendable change.

**Pass when:** Saved evidence reopens, exports reflect the saved revision, the ZIP restores an independent usable copy, and save/discard/cancel choices behave as selected. HTML, Excel and JSON do not bundle the original CSV.

## 10. Well switching, restart and safe lifecycle checks

**Goal:** Verify workspace isolation and persistence across ordinary navigation and restart.

1. In Hydraulic fracturing, open `QA Well A` and verify its imported treatments and saved investigation. Create `QA Well B` as a separate test well and open it. Confirm Well A closes as the active well and its treatments are not listed as Well B's treatments.
2. If a dirty investigation is open, attempt a well switch. Choose **Cancel** and verify the original well and draft remain active; repeat and save before switching. Return to Well A and verify its archived treatments and saved investigations are intact. Matrix scan results must be rescanned after switching wells.
3. Open a saved investigation, save any changes, and stop the test application normally using the launcher's documented shutdown method. Restart the same instance and reopen the test well and saved investigation. Confirm recording, breakpoint, notes and bookmarks remain available. Record whether the last saved investigation is automatically restored; restoration is not guaranteed in every context.
4. In **Settings → Appearance**, toggle **Show tooltips**, verify the preference in the current browser, then restore the original setting. Check **About** again and verify the recorded version/build are unchanged.
5. Optional, **only in a dedicated disposable test workspace after verifying backups**: close or save the active investigation, use the test well's three-dot **Delete well** action, and follow its confirmation. Verify that well disappears and its managed archive is removed, while the other test well and original fixture files outside the project folder remain. Do not use **Delete workspace data** as a substitute: that reset can delete tracked project directories and files inside them.
6. Restore any settings changed for the test. Remove only explicitly identified test artifacts and mappings when no longer needed; never delete another workspace's data or the `.metricbreak-host.lock` ownership file.

**Pass when:** Exactly one frac well is active at a time, saved work survives ordinary switching and restart, and any optional deletion affects only the explicitly selected disposable well as documented.

## Coverage and follow-up

| Area | Workflows |
| --- | --- |
| Startup, About, presentation, settings, sample and playback | 1, 10 |
| Timestamp mapping, aliases, units and reusable profiles | 2 |
| Wells, treatment identity, bulk import and archiving | 3, 10 |
| Well QA/QC, status interpretation and manual triage | 4, 5 |
| Breakpoints, calculated channels, presets, chart and timeline | 1, 6, 7, 8 |
| Anomalies, evidence, comparisons and recording discontinuities | 4, 7, 8 |
| Bookmarks, investigation lifecycle, reports and portable sharing | 6, 7, 9, 10 |

These workflows do not exhaustively validate every operator, channel type, event/stage breakpoint, API contract, cancellation race, malformed input, corrupted archive, concurrency boundary, browser, accessibility interaction, performance limit or failure-recovery path. Optional event alignment, cancellation and deletion are only covered if their steps are actually performed. Supplement this plan with the repository's automated .NET, frontend and Playwright tests, startup smoke test, accessibility checks, security review, performance benchmarks, field-data validation, and clean-machine offline launch validation appropriate to the release. See [Development and deployment](development.md), [recording discontinuities](recording-discontinuities.md), and the [README beta limits](../README.md#beta-limits-and-release-validation).

**Result summary:**

| Workflow | Pass / Fail / Blocked / Not run | Evidence / issue |
| --- | --- | --- |
| 1. Launch and sample | | |
| 2. CSV mappings | | |
| 3. Well and bulk intake | | |
| 4. Well QA/QC | | |
| 5. Manual triage | | |
| 6. Presets and replay | | |
| 7. Anomaly discovery | | |
| 8. Comparison and gaps | | |
| 9. Evidence and sharing | | |
| 10. Switching and restart | | |
