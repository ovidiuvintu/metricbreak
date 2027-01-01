# MetricBreak: 10 sample-based end-to-end workflows

This manual acceptance plan uses the supplied synthetic three-hour treatments to exercise the main MetricBreak journeys: well intake, replay, breakpoints, anomaly discovery, comparisons, QA/QC, investigation persistence and sharing. Complete the workflows in order; later ones use earlier imports and saved investigations. Allow several hours, plus time to inspect exported reports.

**This is a test plan, not a test execution report.** Record each actual outcome as Pass, Fail, Blocked or Not run. Ten workflows cannot prove every feature or edge case; [remaining coverage](#coverage-and-limits) identifies further checks. These signals and thresholds are synthetic training material, not field evidence, diagnosis or recommended operating limits.

## Setup and sample inventory

1. Use a disposable MetricBreak data directory and a dedicated, writable projects folder. Back up anything important. A different browser tab or port alone does not isolate a workspace; concurrent backends require separate data directories **and** separate project trees. Do not stop or change an existing user's application.
2. Launch MetricBreak using [Development and deployment](development.md). In **Settings → About**, record product version, build ID, operating system, browser, installation type and date. Choose **Hydraulic fracturing** under **Settings → Engineering domain**, unless instructed otherwise.
3. Prepare one external test-input folder containing copies of these eight CSVs, without renaming or editing their contents. The samples are separate from the packaged application and require this source checkout or copies from the matching revision. Keep originals and exported reports outside the projects folder.

| Short name used below | Source file |
| --- | --- |
| T28 | [metricbreak_treatment_28_clean_3hr_stages_1_to_10.csv](../samples/metricbreak_clean_treatments_28_to_32_3hr/metricbreak_treatment_28_clean_3hr_stages_1_to_10.csv) |
| T29 | [metricbreak_treatment_29_clean_3hr_stages_1_to_10.csv](../samples/metricbreak_clean_treatments_28_to_32_3hr/metricbreak_treatment_29_clean_3hr_stages_1_to_10.csv) |
| T30 | [metricbreak_treatment_30_clean_3hr_stages_1_to_10.csv](../samples/metricbreak_clean_treatments_28_to_32_3hr/metricbreak_treatment_30_clean_3hr_stages_1_to_10.csv) |
| T31 | [metricbreak_treatment_31_clean_3hr_stages_1_to_10.csv](../samples/metricbreak_clean_treatments_28_to_32_3hr/metricbreak_treatment_31_clean_3hr_stages_1_to_10.csv) |
| T32 | [metricbreak_treatment_32_clean_3hr_stages_1_to_10.csv](../samples/metricbreak_clean_treatments_28_to_32_3hr/metricbreak_treatment_32_clean_3hr_stages_1_to_10.csv) |
| T33 | [metricbreak_treatment_33_3hr_pump_trip.csv](../samples/metricbreak_treatments_33_to_35_anomalies/metricbreak_treatment_33_3hr_pump_trip.csv) |
| T34 | [metricbreak_treatment_34_3hr_friction_reducer_underdelivery_wellhead_pressure_freeze.csv](../samples/metricbreak_treatments_33_to_35_anomalies/metricbreak_treatment_34_3hr_friction_reducer_underdelivery_wellhead_pressure_freeze.csv) |
| T35 | [metricbreak_treatment_35_3hr_proppant_delivery_dropout.csv](../samples/metricbreak_treatments_33_to_35_anomalies/metricbreak_treatment_35_3hr_proppant_delivery_dropout.csv) |

Each file has **10,800 data samples**, 28 telemetry channels, one-second sample intervals, a metadata preamble and a separate event/stage annotation section. Recording duration from first to last sample is **2:59:59**. The first five are clean reference variants, not identical recordings. T33–T35 contain planted episodes described in the [answer key](../samples/metricbreak_treatments_33_to_35_anomalies/answer-keys/metricbreak_treatments_33_to_35_answer_key.csv). Sample sequence numbers are **zero-based** and exclude the preamble, header, units row and annotation section. The `Stage_Number` channel denotes operational phases 1–10; it is not the treatment number.

4. Choose unique names such as `Sample QA Well A` and `Sample QA Well B` to avoid overwriting existing work. Record exact errors and screenshots for failures. A known limitation or missing capability is not automatically a pass. If a workflow cannot be completed, mark downstream dependent steps Blocked.
5. The fixture checkpoints below were checked against the CSV values; application actions and detector findings have **not** been executed as part of writing this plan. Treat UI expectations as acceptance criteria to verify on the actual build.

## 1. Import all treatments into one well

**Question:** Can an engineer archive a representative set of treatments without changing the source data?

1. In **Wells**, create and activate `Sample QA Well A`. The preambles say `Synthetic Demo 1H`; use that as the reviewed identity when appropriate. Do not assume preamble or filename metadata is automatically applied to every identity field.
2. Open **Treatments → Import treatments** (the button may say **Bulk import treatments**). Select the test-input folder containing exactly the eight CSVs. Do not select the answer-key CSV as a treatment.
3. Review the representative file's `Timestamp` column, ISO-8601 UTC preview and channel/unit mapping. These files have matching ordered headers and unit rows; confirm all eight are included. The source `Slurry_Rate_bpm` has declared unit `bbl/min`.
4. Review the treatment name, well name, optional stage number and other identity fields for each file. Correct any suggestion that confuses the operational `Stage_Number` channel with the treatment identifier. If an identity conflict is reported, resolve it or explicitly confirm an override with a factual test reason; never silently bypass it.
5. Start import and wait for the per-file results. **Expected:** eight imported, zero skipped and zero failed. Record any unexpected mismatch or identity error. Open **Review in Well QA/QC** or return to **Treatments** and verify all eight treatment entries are present.
6. Open T28 and inspect its information and channels: **10,800 samples**, 28 source channels, beginning `2026-12-29T20:00:00Z`. Verify the original copies remain present outside the well folder; normal import must not rewrite them.

**Pass when:** Eight distinct treatments appear in the intended well with the expected sample count and reviewed identity. Initial default matrix data-quality checks are not a substitute for process screening.

## 2. Establish the clean reference and explore replay

**Question:** Can we navigate a normal treatment's timeline and inspect synchronized values without treating planned operations as failures?

1. Open T28 from `Sample QA Well A`; select `Treating_Pressure_psi`, `Slurry_Rate_bpm`, `Slurry_Rate_Target_bpm` and `Active_Pump_Count` in **Channels**. Confirm replay starts at or can be reset to sample 0.
2. Open **Timeline**. Locate **Treatment Start (Pumps Online)** at `2026-12-29T20:22:00Z` and navigate to it. **Expected:** sample **1320**. Locate **Proppant Start / Sand On** at `20:50:00Z`, sample **3000**, and **Treatment End / Pumps Off** at `22:32:00Z`, sample **9120**. If annotations are not exposed, record a failure rather than substituting a guessed position.
3. Step backward and forward across a selected timeline event; use **Values** to inspect actual samples and timestamps. Play, pause, adjust playback speed and reset. Confirm stepping moves one recorded sample and the session remains open when navigating inspector tabs.
4. Switch between overlay and **By unit**, use zoom and **Fit page**, and assign pressure and rate to suitable axes. Verify selected channels remain synchronized and **Fit page** does not move the cursor.
5. Save an investigation named `T28 reference review`. Reopen it from **Stage investigations**, inspect **Charts**, **Source** and **Timeline**, and verify the source is T28. Planned phase changes can produce real signal changes; clean means no injected fault, not that every value is constant or every rule must be quiet.

**Pass when:** The timeline resolves to the stated samples, replay/chart controls work, and the saved reference reopens with its source intact.

## 3. Investigate the T33 pump trip with a composite breakpoint

**Question:** When did pump count fall during high target flow, and what happened to pressure and rate?

1. Open T33. Select `Active_Pump_Count`, `Slurry_Rate_Target_bpm`, `Slurry_Rate_bpm` and `Treating_Pressure_psi`. Reset replay to sample 0. Disable any other enabled breakpoints so they do not stop the run first.
2. Choose **Add Composite** in **Breakpoints**. Create an **AND** condition: `Active_Pump_Count < 10` and `Slurry_Rate_Target_bpm > 60`. Save it and choose **Find next hit**. **Expected:** sample **4080**, `2026-12-30T13:23:00Z`. For these eight sample files this condition matches only T33, at samples 4080–4129; these are fixture-specific thresholds.
3. Inspect sample 4080 and step back to 4079. **Expected:** active pumps **11 → 9**, actual slurry rate **64.761 → 51.791 bbl/min**, target **65 bbl/min**, and treating pressure **5640.704 → 4769.346 psi**. Values may be rounded in the UI.
4. Use **What changed before this hit?**, **Bookmark hit** and **Go to hit**. Step forward around sample 4140 and toward 4169 to inspect staged recovery; the planted episode spans 4080–4169, but the composite ceases to match earlier when pump count returns to 10.
5. Hide `Active_Pump_Count` from the chart, reset and run the same breakpoint again. It should still stop at 4080; use **Show related channels** if offered and confirm visibility changes only when requested.
6. Add a factual bookmark note, for example `Two-pump count reduction coincides with rate and pressure drop; investigate cause separately.` Save as `T33 pump trip review`, reload and confirm the breakpoint, note and bookmark survive.

**Pass when:** The composite hits the stated recorded sample, the values and recovery are inspectable, and hidden-chart channels still participate in replay.

## 4. Investigate T34 friction-reducer underdelivery

**Question:** Can the debugger isolate low dosing during active flow rather than normal pre-job zero flow?

1. Open T34, reset to sample 0, and select `Friction_Reducer_Concentration_gals_per_1000`, `Friction_Reducer_Rate_gals_min`, `Friction_Reducer_Volume_gals`, `Slurry_Rate_bpm` and `Treating_Pressure_psi`.
2. Disable unrelated rules. Add a composite **AND** breakpoint: `Friction_Reducer_Concentration_gals_per_1000 < 0.4` and `Slurry_Rate_bpm > 40`. Run from the start. **Expected:** first hit **5703**, within the planted interval 5700–5879; the raw condition matches 167 samples through 5869 in T34 and none in the other seven supplied files.
3. Inspect the lead-up and the interval. At sample 5699, concentration is **0.8936 gals/1000** and rate is **2.4169 gals/min**; at 5710, they are **0.1791** and **0.4837**, while slurry rate is **67.876 bbl/min**. Inspect the cumulative volume trend and pressure change; do not treat the simulated pressure change as proof of causation.
4. Use the per-breakpoint next/previous hit controls, zoom to the evidence window, and bookmark a representative observation with the channels visible. Save `T34 additive review` and confirm the bookmark context and rule reopen.
5. In **Anomalies**, run a scan and filter by the friction-reducer channel. Inspect any sudden-change findings or episodes near the answer-key interval; record the chosen sensitivity and any absence. Scanning is heuristic: a precise finding or exact transition is not guaranteed.

**Pass when:** The deterministic compound condition reaches sample 5703 and the recorded delivery changes are inspectable. Do not use a low-concentration-only rule as proof of underdelivery during idle periods.

## 5. Investigate the T34 frozen pressure signal

**Question:** Can a frozen sensor be distinguished from actual pressure changes?

1. Reopen T34, select `Wellhead_Pressure_psi`, `Treating_Pressure_psi` and `Slurry_Rate_bpm`, and disable other breakpoints for this check.
2. Add a **Value comparison** breakpoint on `Wellhead_Pressure_psi`; choose **Condition Mode → Frozen signal**, tolerance `0`, **Min Window Samples** `30`, and leave additional hold fields empty unless the UI requires them. Reset and search. A frozen-signal breakpoint reports a *qualified* point, not necessarily the beginning of the frozen run. Review any earlier hits and use the per-rule next-hit control until the planted interval is reached.
3. The answer key places the freeze at samples **7140–7199**, `2026-12-30T17:29:00Z–17:29:59Z`. Verify the recorded wellhead pressure stays **6061.368 psi** across that range while treating pressure changes (for example **6104.533** at 7140 and **6115.171** at 7169). Sample 7200 resumes a different wellhead value (**6050.171 psi**).
4. On **Anomalies**, scan and filter for **Frozen signal** on the wellhead channel. Inspect any finding in the interval, including trigger and evidence window. If none appears, record the sensitivity and result separately from the deterministic breakpoint result.
5. Bookmark the qualified hit and a point after recovery, add a note distinguishing the observed sensor plateau from inferred physical conditions, and save `T34 pressure integrity review`.

**Pass when:** A configured frozen-signal rule can locate the plateau and the differing treating-pressure observations are visible. A threshold result alone is not a diagnosis of a physical fault.

## 6. Investigate T35 proppant delivery and derived values

**Question:** Does surface concentration deviate from target, and how should a later bottomhole estimate be interpreted?

1. Open T35, disable unrelated rules and plot `Proppant_Conc_ppg`, `Proppant_Conc_Target_ppg`, `Bottomhole_Proppant_ppg` and `Slurry_Rate_bpm`.
2. Create an **AND** composite: `Proppant_Conc_ppg < 0.4` and `Proppant_Conc_Target_ppg > 1.2`. Reset and search. **Expected:** first hit **6602**; the condition matches samples 6602–6678 in T35 and none of the other seven sample files. The wider planted episode is 6600–6689.
3. Step back to 6599 and inspect the interval. At 6599, actual/target surface concentrations are **1.531 / 1.530 ppg**. At 6610, they are **0.061 / 1.530 ppg**, with slurry rate **66.656 bbl/min**. Inspect `Bottomhole_Proppant_ppg` at the same time and later; it is a precomputed, delayed synthetic estimate, not a measured downhole sensor.
4. Bookmark the surface dropout and recovery with chart context. Save `T35 proppant review`. Compare with the [answer key](../samples/metricbreak_treatments_33_to_35_anomalies/answer-keys/metricbreak_treatments_33_to_35_answer_key.csv); the answer-key episode and a chosen threshold's first/last hit need not coincide.
5. Test explicit calculated-channel import separately: reimport T33 using **Import treatment / Import CSV**, expand **Add calculated channels (optional)**, choose **Frac: Hydraulic horsepower**, and map treating pressure and slurry rate. Confirm the units and give the calculation a name distinct from the existing recorded `Hydraulic_Horsepower_HHP`. This creates a separate recording; bulk import cannot add a calculation to the existing archive.
6. Use the T33 composite from workflow 3 to reach 4080. Verify the new calculation is approximately **6054.15 hp** (`4769.346 × 51.791 / 40.8`) and close to the source HHP subject to source/display rounding. Save, reopen and verify the derived definition remains available. Do not interpret the calculated value as measured engine power.

**Pass when:** The surface dropout breakpoint reaches 6602 and the independently configured horsepower calculation reproduces the stated fixture value after reopening.

## 7. Compare a fault treatment with a clean reference

**Question:** Can an engineer inspect differences without assuming the two treatments are physically identical or synchronized?

1. With the original T33 open in `Sample QA Well A`, open its **Analysis** view and locate **Compare with a known-good recording**. Select T28 as reference. Both recordings are in the active well and have compatible shared channel names/units.
2. Choose **Align by → Sample number**, then **Compare**. Confirm the result reports **10,800 sample pairs** and shared-channel differences. Because the samples have different synthetic seeds and scale factors, differences are expected throughout, not only in the injected trip.
3. Inspect a difference and navigate to the corresponding T33 sample. Examine the vicinity of 4080 alongside the benchmark and T33 target channel; record the observed difference without claiming that all differences indicate a fault.
4. Compare again by **Timestamp**. Matching uses elapsed time from each recording's start, not the absolute UTC time; the two recordings start on different dates. A reference sample can match more than one subject sample. Review compared and unmatched counts and, optionally, set a maximum time difference.
5. Choose **Event** alignment, select **Treatment Start (Pumps Online)** in both recordings, and compare. Both events are at sample 1320, so corresponding event-relative samples should align in this fixture. Verify selected event labels and result anchor positions. If events are unavailable in the imported recording, record the failure or block this step.
6. Save a factual comparison note and reopen the saved investigation. Comparison is an analysis of shared compatible channels, not a simultaneous dual-recording replay, calibrated waveform synchronization or proof of root cause.

**Pass when:** Sample, elapsed-time and event-aligned comparisons run, report their scope, and allow navigation to actual T33 evidence.

## 8. Well-wide and manual-file triage

**Question:** Can QA/QC screen the well while clearly distinguishing rule matches from no findings and evaluation failures?

1. Open **Well Triage → Well QA/QC** for `Sample QA Well A`. Confirm at least the original eight treatments are listed; the separate T33 reimport from workflow 6 may add a ninth, depending on how it was archived. Write down the actual catalog count before scanning.
2. Review **QA/QC rules**. Use only the default **missing rows** and **duplicate timestamps** rules for the first scan, disabling or removing other test rules as necessary. Select **Scan well** and wait for all catalog entries to be processed. The eight original files have continuous one-second timestamps and no duplicates: both checks should have no matches for those originals. A process anomaly is not a timestamp gap, so no timestamp match on T33–T35 is expected.
3. Add a **Frozen channel** rule for `Wellhead_Pressure_psi` with a 30-second duration and zero tolerance if these inputs are offered by the rule editor. Rescan and inspect T34's rule details. It should identify the planted freeze; review any other matches and their context rather than assuming all flatlines indicate a fault. Open the match and confirm it leads to recorded evidence in or around the plateau.
4. Return to the matrix and verify results remain available in the active workspace. Reload or switch wells and verify a new scan is needed; matrix results are not persistent scan reports. If a rule cannot evaluate, distinguish **Not fully evaluated** from **No findings** and **Scan failed**.
5. Open **Manual file triage** and select the eight original input files. Configure a **Channel condition** `Friction_Reducer_Concentration_gals_per_1000 < 0.4`; review **Rule details** and open T34. This simple rule also matches normal idle zeros, so its first hit is not a reliable underdelivery location; use workflow 4's gated composite for that. Manual triage does not reuse saved mappings or calculated definitions.
6. Add a ninth file in manual triage and verify that all nine are scanned, eight cards are shown at once, and the remaining card is accessible on page 2. Filter by result and confirm the counts still describe the entire batch. Open a recording on page 2 and return from replay; verify the page and filter are retained. The batch limit is 100 files within the existing 512 MiB upload budget. Automatic statistical ranking across the whole well is not implemented.

**Pass when:** The data-quality controls distinguish clean timestamps from process anomalies, the sensor rule can be reviewed and drilled into, and manual pagination, batch limits and rule limitations are clear.

## 9. Save, export and exchange evidence

**Question:** Can another engineer reopen the exact saved evidence without the sender's project?

1. Open `T33 pump trip review`. Verify its breakpoint, bookmark, notes, selected channels and sample position, then **Save investigation**. In **Stage investigations**, expand its **Bookmarks**, **Breakpoints**, **Charts**, **Analysis** and **Source** views; verify that preview and explicit **Open investigation** are distinguishable.
2. Export the saved investigation as **HTML report**, **Excel**, **JSON** and **ZIP**. Open the HTML locally in a browser and inspect the saved rule, sample, channel values, bookmark and note. Open the workbook in an available compatible viewer and inspect its bookmark worksheet; if no viewer exists, record that subcheck as Blocked. Check JSON is a saved investigation document.
3. Inspect the ZIP contents: `investigation.json` and the complete original `recording.csv` should be present. The ZIP contains the last saved revision, not unsaved edits, all well treatments, revision history or unbookmarked anomaly results. The source CSV and notes are not redacted or encrypted; share only when authorized.
4. Create and activate `Sample QA Well B`. Select **Import investigation ZIP**, choose the saved archive and the allowed destination, and import. Open the copy and verify it contains T33 data, the saved composite breakpoint and bookmark, and the expected recorded sample. Change the copy's note, save and reopen the original in Well A: the original note must remain unchanged.
5. In either well, make a disposable unsaved change and try to open another investigation. Test **Cancel** and verify the draft remains. Repeat with **Save and continue**, reopen and verify the change. Test **Discard and continue** using only a deliberate expendable change.

**Pass when:** Each available export represents the saved evidence, the ZIP restores an independent editable copy, and unsaved-change choices preserve or discard work as requested. HTML/Excel/JSON alone do not include the full source CSV.

## 10. Recording quality, presentation and recovery

**Question:** Can the application preserve real sample order, recover saved work and safely separate wells?

1. The supplied treatments have no timestamp gaps or duplicates. To exercise that behavior, create a **separate disposable** `QA-gap.csv` outside the projects folder using the rows below; do not alter any supplied treatment. Import it into `Sample QA Well B`.

   ```csv
   Timestamp,Pressure
   2026-12-20T10:00:00Z,100
   2026-12-20T10:00:01Z,101
   2026-12-20T10:00:02Z,102
   2026-12-20T10:00:03Z,103
   2026-12-20T10:00:04Z,104
   2026-12-20T10:00:04Z,105
   2026-12-20T10:00:05Z,106
   2026-12-20T10:00:06Z,107
   2026-12-20T10:00:07Z,108
   2026-12-20T10:00:12Z,109
   2026-12-20T10:00:13Z,110
   ```

2. Inspect samples **4 and 5**: both have the same timestamp but different pressure values and remain separate observations. Inspect the discontinuity between **8 and 9**: five seconds elapsed, with an estimated four-second excess against the one-second cadence. Step directly across it and verify no synthetic samples or interpolated readings appear. If the confirmed-gap marker is shown, inspect its detail and verify the trace breaks at the gap.
3. Switch between Well A and Well B, saving or canceling any dirty work as prompted. Only one frac well should be active; Well A's treatments should not appear as Well B's treatments. Return to A and confirm `T33 pump trip review` and the original treatments are intact.
4. Save work, stop the test application normally and restart it. Reopen Well A and the saved T33 investigation; verify its source, bookmark, rule and notes. Do not assume unsaved edits survive a restart.
5. In **Settings → Engineering domain**, switch to **General telemetry** and confirm project/recording terminology, then return to Hydraulic fracturing. In **Settings → Appearance**, test **Show tooltips** and restore the original preference. Confirm **About** still shows the recorded version/build.
6. Optional destructive check: only in the dedicated disposable workspace and after verifying backups, delete `Sample QA Well B` through its well actions and confirmation. Verify Well A and the original fixture files outside project folders remain intact. Do not use **Delete workspace data** as a substitute: it can remove tracked project directories and files inside them. Do not remove `.metricbreak-host.lock`.

**Pass when:** Real sequence and gap semantics are preserved, saved work survives ordinary restart, and well isolation and presentation switching work. Record optional deletion as Not run if not performed.

## Results

| Workflow | Result | Evidence, actual result or issue |
| --- | --- | --- |
| 1. Well import | | |
| 2. Reference replay | | |
| 3. Pump trip | | |
| 4. Additive underdelivery | | |
| 5. Frozen pressure signal | | |
| 6. Proppant and calculation | | |
| 7. Comparison | | |
| 8. Triage | | |
| 9. Evidence sharing | | |
| 10. Quality and recovery | | |

## Coverage and limits

The plan covers the supplied eight files, timeline annotations, well identity and archives, threshold/composite/frozen breakpoints, anomaly inspection, calculated horsepower, chart controls, comparisons, triage, bookmarks, persistence and exports. It does **not** exhaustively cover every typed channel, breakpoint mode/operator, saved mapping and conversion, import format, API route, cancellation, corrupted archive, concurrency boundary, browser, accessibility interaction, performance limit or failure recovery. Additional fixtures and automated tests are needed for missing-channel values, timestamp mapping conversions, all stateful histories, malformed input, and limits. See the [general manual workflows](manual-end-to-end-workflows.md), [development guide](development.md), [recording discontinuities](recording-discontinuities.md) and [beta limits](../README.md#beta-limits-and-release-validation).

Statistical anomalies, screened conditions and these sample answer keys are illustrative. No finding does not prove health; a finding or temporal coincidence does not establish equipment failure or causation.
