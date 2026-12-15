# MetricBreak

**A debugger for recorded time-series telemetry**  
*Discover anomalies. Set breakpoints. Replay the evidence.*

MetricBreak helps engineers investigate long, multichannel recordings. Instead of manually searching charts, discover statistical anomalies or define your own conditions, turn supported findings into editable breakpoints, replay forward or backward, inspect related channels, and preserve the investigation.

> **Status: 0.1.0-beta.1 — active development.** The project-based CSV investigation workflow, deterministic replay, anomaly discovery, anomaly-to-breakpoint promotion, evidence exports, and eight-file rule-based triage are implemented. Public beta validation is still in progress: full frontend regression reliability, anomaly ranking validation, and offline launch on a clean Windows machine remain outstanding. Import and anomaly scans support up to 32,400 samples and 100 channels; only one full anomaly scan runs at a time.

## The problem

When a failure appears in recorded telemetry, engineers often need to answer questions such as:

- When did pressure first cross its limit?
- What changed immediately before the failure?
- Was a valve `ON` when pressure spiked?
- Did the abnormal condition persist, or was it a single sample?
- Was a missing-data period part of the incident?
- Can the exact evidence be saved and shared with another engineer?

Traditional charts are useful for seeing trends, but they make these questions slow to answer when recordings are long and many channels interact.

## The core workflow

1. Try the bundled sample from Dashboard to start automatically in a project, or create or open a project and open a CSV. Alternatively, enter from Triage for multi-file intake.
2. Select the channels to inspect.
3. Run **Anomalies** to discover suspicious behavior, or add a breakpoint manually when you already know the condition.
4. Inspect a finding and jump to its exact trigger sample. For supported findings, choose **Create breakpoint**, review or edit the proposed condition, and confirm.
5. Use breakpoint navigation or playback to locate matching events.
6. Traverse forward or backward through the recorded samples and inspect related values.
7. Use **What changed before this hit?** to compare watched channels with the preceding sample.
8. Bookmark the evidence, then save the investigation when ready. Bookmarks preserve channels, axis pins, and the visible window; Excel exports one chart sheet per bookmark.

Reverse traversal is not just reverse playback. Its purpose is to help answer **“when did this condition begin?”** and **“what changed before this event?”**

### Sidebar

The sidebar has two groups:

1. Dashboard and Settings.
2. The current workspace: Recordings, Triage, and Investigations.

Use the project name in the toolbar to create, open, or close projects and see their storage paths.

For step-by-step examples, see the [customer tutorials](docs/tutorials/README.md): a sample investigation, a project-based incident review, and multi-file triage.

## Why MetricBreak?

MetricBreak is designed for **post-event investigation**, not live monitoring or dashboard construction.

Its differentiating idea is breakpoint-driven replay:

- Find a meaningful event instead of manually searching a chart.
- Move backward to locate the beginning of a condition.
- Evaluate breakpoints deterministically in either direction.
- Inspect typed values without converting states into misleading numbers.
- Preserve the recording context and evidence for later review.

The initial product is deliberately offline-first and does not require cloud services, telemetry streaming, or AI inference.

## Current capabilities

### Recording and ingestion

- Typed CSV ingestion for numeric, Boolean, categorical, and missing values.
- **Try the sample** opens a three-minute simulated hydraulic fracturing stage with a pump trip. Choose **Find next hit** to stop when slurry rate falls below 50 barrels per minute. Step backward to see when the pump count falls, or open **Timeline** to jump to the pump trip and inspect the short pumping phases under **Stages**. Bookmark the hit and save the investigation. If no project is active, it automatically creates **Sample project** in the configured projects folder, adding a number when that name is already used. Otherwise it uses the active project. The sample investigation is saved in that project; no local CSV is required.
- After a recording is open, the dashboard keeps **Open CSV**, **Try the sample**, and the imported-recordings list beside the status cards, so another recording can be started from there.
- Timestamp selection and format handling for ambiguous CSV files.
- Preservation of source sample order, including duplicate timestamps.
- Explicit missing-value semantics; missing readings are not fabricated as zeroes.
- Recording/session management through an ASP.NET Core API.
- Sample recordings covering industrial, scientific, infrastructure, health, finance, and other telemetry-shaped data.

### Replay and breakpoints

- Deterministic seek, step, and replay operations.
- Forward and reverse traversal.
- Play/pause with adjustable speed.
- Timestamp-based and sample-based playback pacing.
- Numeric threshold and edge conditions.
- Boolean and categorical equality, inequality, and change conditions.
- Missing-data conditions for recording gaps and prolonged empty channels.
- **Frozen Row** in **Add breakpoint → Type** checks every channel in the recording, even when only some are plotted. Set **Longer than (seconds)** and use **Find next hit** to stop at the first sample that exceeds the duration. Each unchanged run produces one hit.
- Event and stage breakpoints at imported timeline markers.
- Composite `AND` and `OR` breakpoints. The API also accepts stateful options on individual clauses. Qualified stateful clauses remain satisfied while their conditions continue, so `AND` combines overlapping qualifying periods rather than requiring simultaneous one-shot hits.
- **Find next hit** searches forward across enabled breakpoints; **Play** advances in recorded time and also stops at enabled breakpoints. The **Next hit** and **Previous hit** controls in the Breakpoints panel navigate hits for that specific rule. Replay step controls move one sample at a time.
- Coverage information for supported threshold and composite comparisons. Breakpoint evaluation continues when chart rendering is throttled.

#### Stateful breakpoints

A stateful breakpoint uses recent samples to decide when to hit.

In **Recordings**, choose **Add breakpoint**, select a numeric channel, and set **Condition Mode**.

| Mode | When it hits | Example |
| --- | --- | --- |
| **Threshold** | A sample matches the comparison. Set **Min Hold (sec)** to require the comparison to stay true for that long, measured from the first matching sample using recording timestamps. | Set pressure to `> 9000` psi and **Min Hold (sec)** to `3` to catch a sustained rise above the threshold. |
| **Rate of Change (Δ/s)** | The change from the earlier sample to the current sample, divided by elapsed seconds, matches the comparison. **Lookback Samples** defaults to one. | Set the pressure rate to `< -100` psi/sec to catch a rapid drop. |
| **Flatline (Stuck Sensor)** | Values stay within **Tolerance** of the first value for **Min Window Samples**. The defaults are exact equality and 10 samples, with zero readings ignored. | Use the defaults to catch a pressure gauge that reports the same nonzero reading 10 times in a row. |

**Min Hold (sec)** can also debounce rate-of-change hits or impose a time requirement on a flatline. If a rule has both a sample minimum and a time minimum, both must be met. Missing or invalid samples interrupt a streak. A single stateful breakpoint produces one hit per qualifying streak. The chart shades the contributing hold or lookback window beside the hit marker.

A composite containing stateful clauses fires when its combined `AND` or `OR` condition first becomes satisfied, and rearms when that combined condition becomes false. For example, if pressure stays above 8,000 psi from 0 seconds and requires a 10-second hold, then flow drops below 50 at 15 seconds, the `AND` breakpoint fires at 15 seconds. For `OR`, overlapping satisfied clauses form one continuous qualifying period, not separate hits as each clause qualifies. This replaces the earlier simultaneous-stateful-hit semantics for saved composite rules too. Stateless-only composites still match every qualifying sample. `Changed`, `RisingEdge`, and `FallingEdge` remain sample-local events: they are never latched, and each matching edge can fire the composite even during a sustained qualifying period.

### Automated anomaly discovery

- On-demand deterministic detection of spikes, flatlines, step changes, channel dropouts, and recording timestamp gaps.
- Conservative, Balanced, and Sensitive presets; filter by anomaly type and numeric channel before result retention.
- Detector-level episode finalization, distinct episode counts, and explicit reporting of omitted matching findings when the result limit is reached.
- Bounded representative retention balances high-ranked findings with anomaly-type and channel representation.
- Inspect typed evidence and jump to the exact trigger sample, including recordings with duplicate timestamps.
- **Create breakpoint** opens the existing editor with a supported proposed condition. Review, edit, and confirm it before creation; then use ordinary breakpoint navigation to find similar behavior.
- Supported proposals include directional spike thresholds, flatline conditions, step-change thresholds with persistence, and duration-based missing-data conditions where applicable.
- Opening, cancelling, or saving a proposal preserves replay position, findings, and active anomaly filters. Creation does not start playback, run to a hit, or rescan the recording.
- Unsupported findings remain inspectable and navigable without a creation action. Creation errors remain visible in the editor without discarding edits; pending submissions are guarded, and proposals cannot be saved to a different session.
- Anomaly scores are statistical heuristics, not fault probabilities. A proposed breakpoint approximates similar behavior and need not reproduce the detector exactly. No findings does not establish that a recording is healthy.
- Scans do not modify source telemetry and are not persisted. Saving a promoted breakpoint uses the existing investigation workflow.

Promoted breakpoints use ordinary channel/operator labels: editable breakpoint names and persistent anomaly provenance are not currently supported. Recording import and investigation saving still require a project in the UI.

See the [anomaly detection reference](docs/anomaly-profiling.md) and [ranking validation report](docs/phase-2.9-anomaly-ranking-validation.md).

### Debugger working surface

The usability review identified inspector remounts that discarded anomaly results and filters, hidden affected channels after finding navigation, forced zoom changes on breakpoint hits, missing sample qualification in breakpoint summaries, and a project-name tooltip that could block **Create project**. The debugger now addresses these without changing the engine or adding permanent panels:

- Collapse the **Inspector** to give charts more space; expand it to restore the active view, filters, findings, and expanded details. Moving between Dashboard, Recordings, and Investigations retains an already-open debugger workspace for the same session.
- **Find anomalies** is optional and appears before configuration. Balanced remains the default; expand **Sensitivity: Balanced** only to change it. Type and channel filters remain directly available.
- Going to a channel-specific finding reveals its channel without removing your other channels. Navigation uses the exact sample sequence, including duplicate timestamps. Contextual sample navigation pauses active playback rather than resuming it; chart click and drag retain their existing playback-aware behavior.
- Clicking an anomaly finding or **Go to event location** moves to its exact trigger sample and zooms the chart to the finding's sample range with surrounding context (20% of its span, at least 20 samples per side, within the current page and stage). Other navigation keeps an already-visible target in the current viewport; offscreen targets are revealed without changing the zoom width. Recording pages and stage boundaries retain their existing rules.
- Right-click the chart or current sample label to inspect, bookmark, or copy sample details. Keyboard users can focus the current sample label and press **Shift+F10** or the **Menu** key to open the same menu. Chart clicks move the cursor; drag zooms, Shift+drag pans, the wheel zooms at the pointer, and **Reset zoom** restores the viewport. Chart shortcuts do not consume text-field or dialog input.
- Step tooltips explicitly say **one sample**; **Find next hit** searches enabled breakpoints. If no breakpoints are enabled or no match is found, feedback appears in a dismissible floating notification without resizing the chart or moving replay controls. Individual breakpoint controls still navigate previous and next occurrences. Breakpoint summaries include time/sample holds, flatline windows, and disabled state.
- At a hit, **What changed before this hit?** opens the existing deterministic previous-sample comparison. Bookmarking and saving remain explicit actions using the existing investigation workflow.
- Explanatory project-field tooltips no longer intercept clicks, and individual channel checkboxes are keyboard reachable.

For a hidden-channel finding, returning to the same inspector previously required **Go to event location → Channels → select channel → Anomalies** (four actions); it now needs only **Go to event location** (one). This is a control-path comparison, not measured first-time-user performance. Tests verify no additional anomaly requests during inspector collapse or Dashboard/Recordings switching and one chart mount through inspector collapse; no before/after CPU or memory benchmark was performed. The five-minute first-time-user target, screenshots, and human usability testing remain unverified. Project-free import/save limitations remain unchanged.

### Inspection and visualization

- Numeric channel plotting with channel selection, series colors, and a left or right Y axis. Use **Layout: By unit** to stack synchronized plots by recorded unit. If unit metadata is absent, the chart recognizes `_bpm`, `_psi`, `_lbs`, and `_gpt` name suffixes and labels those units as inferred; other channels without a unit get separate plots. **Layout: Overlay** returns to the original axis assignments. The layout is a temporary view and is not saved with investigations or exported charts.
- Recording charts use a **Sequence** X-axis. Adjacent recorded samples stay adjacent even across long elapsed intervals; duplicate timestamps retain distinct sample positions. Clicking or dragging selects a real recorded sample, never a rendering separator. Paginated sample windows and chart zooming remain available. During playback, a sliding window follows the replay cursor. Page buttons stay available when that window is turned off.
- Switch the chart between **Full treatment** and **Current stage**. The stage follows the replay cursor and runs from its marker up to the next stage; long stages remain paginated. If there is no active stage, the full treatment is shown.
- Consecutive samples where every plotted channel is blank are shaded as **No Data**. The shade covers only those samples, and the label appears when the blank span is wide enough to read.
- Recording discontinuities break numeric traces and appear as narrow dashed boundaries, not intervals drawn to scale. Labels show **Recording gap: 1m 1s** for a 61-second elapsed interval; with a 1-second representative cadence, the **estimated excess interval** is 60 seconds, not 61 seconds of known missing data. Inspect a marker or **Inspect discontinuities** for exact boundary samples/timestamps, cadence, estimated excess, and explicit boundary navigation. Inspection alone does not move the replay cursor.
- Gap classification reuses the recording-gap detector at a stable Balanced policy: an interval strictly greater than 3× the median positive adjacent interval, at least eight positive intervals, and at least 80% within ±20% of that median. Classification is cached once per recording and independent of anomaly scans, sensitivity, filters, and chart page size. Irregular or insufficient cadence does not establish that observations are missing; backward timestamps are identified separately. Missing channel values break only the affected trace and display **N/A** during inspection, without interpolation or zero filling. See [Recording discontinuities](docs/recording-discontinuities.md) for details, validation, and limitations.
- Replay cursor and scrubber. Stepping crosses a recording gap directly between adjacent recorded samples; time-based **Play** retains its existing recorded-time wait across the interval.
- Values, channels, breakpoint, timeline, and **Anomalies** inspection tabs.
- Before/after value inspection around the current sample.
- On a breakpoint hit, **What changed before this hit?** compares the previous sample on the watched channels and can bookmark that change.
- Under **Analysis**, compare shared channels with a known-good recording. Channels with differing value types or unit labels are flagged and excluded from value comparisons; unit labels are trimmed and compared case-sensitively, and missing units on both sides are treated as compatible (not verified). Timestamp alignment compares elapsed time from each recording's first sample and selects the nearest reference timestamp, choosing the earlier timestamp on a tie. Samples outside the reference timestamp range are unmatched; optionally set a maximum time difference in whole milliseconds (inclusive, with zero requiring an exact timestamp). Leave it blank for no additional limit. Results count unmatched subject samples and reference samples never selected; one reference sample can match multiple subject samples.
- Imported events and stages on the recording timeline.
- Context-menu actions for inspecting, bookmarking, copying, and adding breakpoints.
- Boolean and categorical values remain inspectable even when they are not plotted as numeric series.

### Investigations and projects

An anomaly is a discovered observation to investigate. A breakpoint is a reusable condition that locates matches. A bookmark points to one recorded observation and can carry a title and notes.

Use the chart sample menu or **Quick bookmark** to capture a sample, **Add with note…** to review it first, or **Bookmark anomaly** on a finding to capture its trigger sample. The **Previous bookmark** and **Next bookmark** buttons navigate in sample order without wrapping. Save the investigation to preserve these observations with its existing revisions and exports.

See [Bookmark workflow and requirement assessment](docs/bookmark-evidence-workflow.md) for identity, duplicate handling, and validation scope.

- Create or open a project before opening a recording; a new CSV becomes an investigation in the active project.
- Local project manifests under `.metricbreak`. New projects are created under the projects folder configured in **Settings → Projects**; changing it does not move existing projects. Open lists projects immediately inside the selected folder; change the setting to find projects elsewhere. The Windows default is `C:\metricbreak\workspace`. Current project and investigation schema versions are required; older formats are not migrated.
- Each saved investigation uses its project recording archive. If that archive is missing, restore the project archive before reopening the investigation.
- Named investigations retain bookmarks, notes, findings, replay position, selected channels, and chart layout.
- The Investigations explorer lists open projects and their investigations, with **Analysis**, **Bookmarks**, **Breakpoints**, **Charts**, and **Source** entries under each investigation. **Analysis** opens the investigation editor directly for the active investigation, or its saved details for an inactive one. **Bookmarks** and **Breakpoints** show their content in the right pane: live editing controls for the active investigation, read-only saved previews otherwise. Use the preview's open button to edit an inactive investigation. Selecting **Charts** shows the combined chart immediately; expand it to select an individual channel. Charts cover the full recording; non-numeric channels are labeled rather than plotted.
- The fixed right-pane header distinguishes **Editing** from **Preview (read only)** and keeps the active investigation's unsaved state and Save action visible even while previewing another investigation. Previewing never replaces the active session. **Return to active investigation** restores its editor. Opening another investigation with unsaved name, bookmark, note, breakpoint, or layout changes offers **Save and continue**, **Discard and continue**, or **Cancel**; canceled or failed saves do not switch investigations.
- Select **Source** or its recording name to browse all channels in a read-only spreadsheet in the right pane, with sample numbers, timestamps, sticky column headings, and paged rows. This reads the project recording archive without replacing the active investigation.
- Use the delete icon beside an investigation in the tree to remove it after confirmation. The active investigation cannot be deleted here.
- Use the toolbar project menu to open or close projects and view their paths. Closing the active project ends the current session and warns that unsaved work will be lost. When no projects are open, the Investigations tree offers New and Open actions.
- **Excel**, beside the bookmark list, downloads a workbook of the bookmarks. If the investigation has unsaved changes, choose **Save and export** or **Export last saved revision** when that revision contains bookmarks. Each bookmark gets its own worksheet with the full title, note, sample, time, and channel values. The larger chart uses a short sample-number title and places the channel legend below the data. Its horizontal axis focuses on the exported sample window, and the chart uses the saved channels and axis pins. A zoom that leaves the bookmark sample outside that range keeps a short span, 40 samples before the bookmark and 10 after. Bookmarks without a saved view use the investigation's channels and that same short span. The original CSV stays the full recording.
- **HTML report**, beside Excel, saves any unsaved investigation changes and downloads a standalone file with the breakpoint hit and its saved rule, or the replay position, along with charts and notes. The saved rule includes its comparison, threshold or expected value, and any hold, rate-of-change, or flatline settings. Composite rules show the AND or OR operator and list each condition. Open the file in a browser, including offline.
- Investigation restoration and URL deep links for the CSV workspace flow.
- Local filesystem persistence with no required cloud account.
- **Settings → Delete workspace data** permanently removes open and tracked project folders, projects in the configured projects folder, imported recording copies, saved Triage scans, and MetricBreak browser data after confirmation. Files inside deleted project folders, including original CSVs, are removed; original files elsewhere are not deleted. Empty project folder structures left by an earlier reset are also removed, and their names can be reused. Unrecognized folders containing data are left untouched.

#### Analyze a CSV using a project

In MetricBreak, a **project** organizes your work. An **investigation** is what you save inside it, including the replay position, breakpoints, bookmarks, and notes.

1. **Create or open a project.** Select the project name in the toolbar, choose **New project…**, and enter a name. To reopen a project, choose **Open project…** and select it from the projects folder. You can also choose an existing project or create one when you open a CSV without an active project.
2. **Import the CSV.** Go to **Dashboard → Open CSV** and select your file. If the import wizard asks, confirm the timestamp column and format so replay uses the correct timing.
3. **Select the channels to inspect.** In the CSV wizard, choose the signals you want, then select **Open investigation** to save them and open the Investigations explorer. You can also choose **Configure breakpoints** to set up a breakpoint before opening the recording. For a pump trip, start with pressure, flow rate, and pump count if those columns are available.
4. **Add a breakpoint.** Open **Recordings**, choose **Add breakpoint**, and set a rule for what you’re looking for. For example, use **Rate of Change** to catch a sharp pressure drop, **Flatline** for one stuck sensor, or **Type → Frozen Row** to detect when every channel stops changing.
5. **Run and inspect the hit.** Click **Find next hit** to jump to the next match. Use **Step backward** to inspect the samples leading up to it. Use **Previous hit** in the Breakpoints panel to jump to the earlier occurrence of the same rule.
6. **Bookmark the evidence.** Zoom to the relevant chart window, then bookmark the hit or a nearby sample. Give it a short title and write down what you observed. The bookmark preserves the chart window and selected channels for that finding.
7. **Save it to the project.** Click **Save as investigation**, choose your project in the **Project** dropdown, enter an **Investigation name**, and save. You can also choose **New project…** from that dropdown if you skipped step 1.
8. **Resume or share.** In **Investigations**, expand the project, select the investigation, and choose **Open investigation**. Choose **HTML report** to share the hit, charts, and notes as a file someone can open in their browser.

### Multi-file triage

Triage charts a collection of CSV recordings, then opens one file for replay. MetricBreak does not replay every file at once.

```text
Choose CSV files
    ↓
Scan each file and draw a mini chart
    ↓
Apply deterministic triage rules
    ↓
Open one recording at the first relevant match
    ↓
Investigate, then return to triage
```

Choose CSV files uploads them from this computer. Another selection adds charts, and choosing a file already shown updates that chart. Triage holds at most eight charts. A selection that would pass eight files is rejected, and the charts already shown stay.

Each chart:

- Shows the file name and a short numeric trace. Preview downsampling retains recording-gap boundaries and channel missing-value transitions so traces do not reconnect across them; preserving these boundaries can exceed the nominal 64-point preview size.
- Uses a red outline when a rule matched.
- Uses a green outline when every rule ran and none matched. Missing values and gaps do not change that outline.
- Uses a gray outline when the file failed, no rules were configured, or a rule could not be evaluated.
- Summarizes rule outcomes on the card. **Rule details** and the hover tooltip list each rule, including hit counts, first-hit times, and reasons a rule could not be evaluated.
- Opens that recording when clicked. Replay starts at the earliest matching sample. Recordings opened from triage offer **Back to triage**.

Triage uses an IDE-style layout: a compact toolbar with colored Matched / No match / Not evaluated count badges, "Triage results" and "Triage rules" tool windows with title bars, and a status bar showing the state and file counts.

Rules live in a collapsible drawer on the right edge, like the sidebar: click the chevron on the slim rail (or **Rules**) to expand it and the chevron in its header to collapse it. **Add rule** also expands it, and the open or closed state is remembered. Rules apply automatically once all are complete; an unfinished rule prevents applying the updated set. The drawer shows one expanded rule at a time.

Rules:

- Channel condition, with threshold and edge comparisons, minimum hold time for threshold comparisons, signed rate of change, and flatline detection.
- Missing data on one channel, or a timestamp gap when no channel is chosen.
- Missing rows implied by a confirmed cadence.
- Duplicate timestamps.
- Frozen channel and frozen row, when a value or a whole sample stays unchanged longer than N seconds.
- Required channel and absent channel.
- Minimum and maximum sample count.
- Minimum and maximum recording duration.

After a scan, channel rules offer the scanned names in a dropdown. A saved name that is not in the latest scan stays selectable.

The scan snapshot keeps file identity, last-write time, a rule-set version, scan time, and parser version. Reopening Triage restores the charts from that snapshot. The CSVs you chose stay with that scan, so clicking a chart opens the recording after a reload. Older saved previews remain readable but need a rescan to include sequence-aware recording discontinuities.

Scan manifests are stored with other local MetricBreak data. A manifest left in the temporary directory is moved there the next time the API starts.

## MVP assessment

The CSV investigation workflow is complete enough to use. The release checklist is not.

| Area | Current assessment |
| --- | --- |
| Replay and breakpoint engine | Implemented |
| Automated anomaly discovery | Implemented: typed evidence, sensitivity presets, filters, distinct episode counts, and bounded representative retention. Final ranking validation remains open |
| Anomaly-to-breakpoint promotion | Implemented using the existing editor and breakpoint engine; focused tests cover editing, creation, save/reopen, and restored execution. Reverse-navigation, stale-session, and repeated-save integration coverage remains open |
| CSV investigation workflow | Implemented with project-based investigations |
| Investigation persistence | Implemented. Saved investigations use schema version 3, and older documents are upgraded on load. Excel charts the window saved with each bookmark |
| Multi-file CSV triage | Implemented: up to eight CSV charts, rules, red matched, green no-match, and gray not-evaluated outlines, open at the first match, return to triage, and restore of the scan snapshot. The CSVs you chose stay with that scan, so clicking a chart opens the recording after a reload |
| Browser and end-to-end validation | Domain, API, and web tests cover individual parts of the workflow, including fixture-backed anomaly scans and the Anomalies panel. Playwright covers the main CSV investigation workflow and anomaly evidence, promotion, persistence, and restored breakpoint execution. Triage is not yet covered end to end |
| Large-file and performance validation | Import and anomaly scans enforce a maximum of 32,400 samples and 100 channels (9 hours at one sample per second); only one full anomaly scan runs at a time. The Release benchmark fails if import, chart pages, page JSON, or retained memory miss their budgets |
| Packaging and installation | A self-contained Windows package and Docker Compose launch are available. Offline launch on a clean Windows machine still needs validation |

A public CSV MVP release still needs a clean Windows launch check, a fully passing frontend regression baseline, final anomaly ranking validation, and release packaging verification. Automated tests cover malformed CSV handling and investigation save and reopen. Import and anomaly scans enforce recording dimensions; the Release benchmark enforces performance budgets.

## Intended first users

MetricBreak is intentionally domain-neutral in its architecture, but the first product audience should be narrower:

- Test and validation engineers.
- Industrial automation and controls engineers.
- Instrumentation and laboratory engineers.
- Robotics and vehicle telemetry teams.
- SRE and observability engineers investigating recorded incidents.

The strongest initial use case is a long, multichannel recording where the failure is known but the beginning and preceding cause are not.

## Positioning

Recommended product description:

> **MetricBreak helps engineers find what happened immediately before a failure in recorded telemetry. Set a breakpoint, replay forward or backward, inspect related channels, and save the evidence.**

MetricBreak should not initially position itself as a replacement for Grafana, Datadog, MATLAB, or full measurement suites. Those products solve broader or different problems. MetricBreak should focus on the investigation workflow those tools do not make central: breakpoint-driven replay of recorded data.

## Similar and complementary products

MetricBreak overlaps with several categories, but is not a direct clone of any one product:

- **Grafana, Datadog, and Splunk:** strong observability, dashboards, search, and incident workflows; generally not centered on deterministic sample-level forward/backward replay.
- **MATLAB/Simulink Data Inspector:** strong signal inspection and run comparison; typically more powerful but heavier for a simple CSV investigation workflow.
- **NI DIAdem and measurement tools:** strong engineering test-data capabilities; MetricBreak aims to be lighter-weight and debugger-oriented.
- **Jupyter, pandas, Polars, and DuckDB:** flexible and powerful analytical alternatives; MetricBreak provides a visual, no-code starting point with replay and breakpoint semantics.

These products validate that the problem exists. MetricBreak needs to win on investigation speed, simplicity, and reproducible evidence for a focused audience.

## Roadmap

### Complete the CSV MVP

- [x] Typed CSV ingestion and recording sessions.
- [x] Deterministic forward and reverse replay.
- [x] Numeric, Boolean, categorical, composite, missing-data, and timeline breakpoints. Stateful modes include minimum hold, rate of change, and flatline.
- [x] Recording dashboard with chart and sample inspection.
- [x] Project-based CSV investigation workflow with draft-first bookmarks.
- [ ] Complete project-free recording import and investigation persistence in the UI.
- [x] Investigation persistence foundation, bookmarks, an Excel workbook that charts each bookmark window, notes, and layout restoration.
- [x] Choose up to eight CSV files and chart each one.
- [x] Apply deterministic triage rules across the catalog.
- [x] Mark each chart red when a rule matched, green when every rule ran and none matched, and gray when a file or rule was not evaluated.
- [x] Open a selected recording directly at its first relevant match, with a way back to triage.
- [x] Persist catalog identity, scan metadata, rule-set version, and stale-file state for the life of the scan manifest.
- [x] Store triage scan manifests with the other local MetricBreak data, and move manifests left in the temporary directory.
- [x] Browser end-to-end coverage for the main CSV workflow (import, breakpoint, bookmark, save, reopen).
- [x] Malformed CSV, encoding, mixed-type, recovery, and cancellation handling.
- [x] Large-file performance and memory validation. The supported recording is 32,400 samples and 100 channels, and the Release benchmark enforces the time and memory budgets for that recording.
- [x] Versioned investigation schema and upgrade of older saved investigations.
- [x] One-step Windows launch (`Launch-MetricBreak.cmd`) that serves the UI and API locally without external network access.
- [x] Docker Compose launch (`docker compose up --build`) with a separate API and web client, and no external network access at runtime.

### Make investigations shareable

- [x] Export a standalone HTML investigation report with charts and notes.
- [x] Include the saved breakpoint definition, hit timestamp, and notes in the HTML report.
- [ ] Add a surrounding-sample table and source integrity metadata to the HTML report.
- [x] Add categorical and Boolean state-transition timelines alongside numeric charts, with click-to-seek state segments.
- [ ] Improve portability of projects between machines.

### Investigation capabilities already implemented

- [x] Expose recording comparison in the UI, including sample-number, elapsed-timestamp, and event-relative alignment for shared channels.
- [x] Add deterministic on-demand statistical anomaly candidates to the API and replay inspector, with typed evidence and trigger-sample navigation.
- [x] Filter anomaly findings by type and channel; retain representative distinct episodes with accurate result counts.
- [x] Create editable breakpoints from supported anomaly findings.
- [x] Detect divergence from a known-good recording.

### Public beta release gates

- [ ] Resolve frontend test failures and establish a repeatable passing full-suite baseline.
- [ ] Complete anomaly ranking validation on labeled and unrelated recordings.
- [ ] Extend promotion regression coverage for reverse navigation, stale sessions, and repeated submissions.
- [ ] Simplify the existing debugger workflow without adding new panels or features.
- [ ] Validate offline launch on a clean Windows machine.
- [ ] Build and verify release archives from a clean commit.

### After the CSV MVP

- [ ] Calibrate anomaly thresholds and scoring against operationally labeled recordings; expand data-quality diagnostics and telemetry search.
- [ ] Evaluate Parquet, database, and other recording formats.
- [ ] Evaluate streaming sources only after the recorded-data workflow is validated.
- [ ] Add optional issue-tracker references and integrations.

## Validation and launch plan

The next validation goal is not broad advertising. It is to work with 5–10 engineers from one initial segment and measure whether MetricBreak is faster than their current workflow.

A useful evaluation asks whether a new user can:

1. Import a recording without assistance.
2. Discover an anomaly or define a useful condition, then create a breakpoint.
3. Find an event and traverse backward.
4. Identify a plausible preceding change.
5. Save and explain the evidence.

Potential launch channels after this workflow is stable:

- GitHub with sample recordings and a short demo.
- Hacker News through a technical Show HN post.
- Targeted LinkedIn outreach to test, controls, instrumentation, robotics, and observability engineers.
- Relevant engineering communities and meetups.
- Technical articles about recorded-telemetry investigation and deterministic replay.
- Product Hunt after packaging and onboarding are ready.

Avoid broad paid advertising until a specific audience repeatedly finds value in the product.

## Architecture

```text
CSV Source
    |
    v
CSV Ingestion & Type Inference
    |
    v
Recording + Typed Channel Metadata
    |
    v
Telemetry Reader / Replay Engine <---- Playback Controller
    |                                      |
    v                                      v
Breakpoint Evaluation                Direction / Clock / Speed
    |
    v
ASP.NET Core API <----- Anomaly Scanner
    |                    (deterministic domain)
    v
React / TypeScript UI
     |              |              |             |
Recording     Investigations    Triage     Anomalies
Dashboard                                  Inspector
```

The replay engine, recording model, and breakpoint evaluation are independent of projects. Projects organize references and saved investigation state; they do not own or silently delete the original recording source.

The web UI keeps replay and navigation orchestration in its feature containers, with separate components for investigation saving, bookmark lists, and sampling health. Chart page loading and caching, previous-sample comparison, paging calculations, and analysis formatting live in independently testable modules. These boundaries simplify maintenance without changing replay behavior or implying a measured rendering-speed improvement.

The [anomaly detection reference](docs/anomaly-profiling.md) documents deterministic profiling and spike, flatline, step-change, and dropout candidates; the on-demand API and replay inspector carry typed evidence through to sample navigation. These are statistical candidates, not confirmed faults or calibrated health assessments.

## Design principles

1. **Deterministic by default.** Identical recordings, rules, and sample positions produce identical evaluations regardless of navigation direction.
2. **Immutable source telemetry.** Debugging operations do not alter the original recording.
3. **Typed data remains typed.** Numeric, Boolean, categorical, and missing values retain their semantics.
4. **Breakpoint correctness over rendering speed.** UI batching must not skip breakpoint evaluation.
5. **Offline-first.** Core workflows do not require cloud services or external inference APIs.
6. **Project-based work.** Recordings and investigations are organized in projects.
7. **Industry-neutral core, focused initial market.** The architecture is general, but the first user segment must be specific.
8. **No LLM in the product.** Replay, breakpoints, and investigations are deterministic; shipped artifacts do not call language models or expose assistant chat.

## Technology

- C# / .NET 10
- ASP.NET Core API
- React / TypeScript with Material UI and ECharts
- Local filesystem persistence
- CSV as the initial import format
- Modular domain, ingestion, replay, API, and UI components

## Local launch (Windows)

`Launch-MetricBreak.cmd` builds a self-contained package and starts the API and web UI as one process at <http://127.0.0.1:5069>. The first run needs the .NET SDK and Node.js. The package is written to `artifacts/metricbreak-windows` and includes `LICENSE` and `THIRD_PARTY_NOTICES.md` at its root.

After that build, `artifacts\metricbreak-windows\Launch.cmd` starts the same package with no SDK, Node, or network access. The UI is served by the API and uses local fonts, so it does not request Google Fonts or other external assets. The API accepts only `localhost` and `127.0.0.1` Host values and rejects browser API requests whose Origin names another host.

The two-process development setup below remains the way to work on the API and the Vite dev server separately.

## Product version and releases

`src/MetricBreak.Web/package.json` is the single product-version source. .NET builds read its version; Vite embeds it; Docker builds check their requested version against it. The current product version is **0.1.0-beta.1**.

Settings > About shows the version and build identifier. The API exposes the same metadata at `/api/about`. `METRICBREAK_BUILD_ID` stamps both builds (CI uses the full commit SHA); unstamped development builds explicitly show `local`. Metadata is compiled into the binaries/assets, not read from runtime environment variables.

To bump the version, run `npm --prefix src/MetricBreak.Web version 0.1.0-beta.2 --no-git-tag-version` and update the heading and content of `RELEASE-NOTES.md`. This updates the manifest and lockfile together; there is no backend version to edit.

Create a self-contained Windows release without changing or starting the usual local package:

```powershell
.\Launch-MetricBreak.cmd -ReleaseArchive
```

On x64 Windows this writes `artifacts\releases\0.1.0-beta.1\MetricBreak-0.1.0-beta.1-win-x64.zip`, `SHA256SUMS.txt`, and `RELEASE-NOTES.md`. ARM64 Windows uses `win-arm64`. The ZIP contains the launcher, API, web UI, license notices, and release notes with the exact build identifier. Packaging stamps the Git commit automatically (with `-dirty` for uncommitted changes); an explicit `METRICBREAK_BUILD_ID` can be used by a release system. Only publish artifacts built from a clean, reviewed commit. Verify downloads with `Get-FileHash <archive> -Algorithm SHA256` against `SHA256SUMS.txt`.

## Local launch (Docker)

From the repository root, set the version from the manifest and optionally stamp the commit:

```powershell
$env:METRICBREAK_VERSION = (Get-Content src\MetricBreak.Web\package.json -Raw | ConvertFrom-Json).version
$env:METRICBREAK_BUILD_ID = git rev-parse HEAD
docker compose up --build
```

This builds `metricbreak-api:0.1.0-beta.1` and `metricbreak-client:0.1.0-beta.1`, with matching OCI version/revision labels. No images are pushed to a registry by this command.

This starts two services:

- Web client at <http://127.0.0.1:5069>. It serves the built UI and forwards `/api` to the API.
- API at <http://127.0.0.1:5070>. The Scalar reference is at <http://127.0.0.1:5070/scalar>. Imported recordings, investigations, and triage scan manifests are stored in the `metricbreak-data` volume.

Neither service calls external hosts while running. Projects default to `/var/lib/metricbreak/workspace` inside the API container, persisted in the `metricbreak-data` volume. Settings paths refer to the API container, not the browser host. To access project files on the host, bind-mount a writable host directory at `/var/lib/metricbreak/workspace`; ensure the container's `app` user can write to it. CSV files chosen in the browser are uploaded and do not need that mount.

If the build reports a certificate chain error because antivirus or a proxy replaces HTTPS certificates, export that CA in PEM form and build each image with it:

```text
docker build --secret id=extra-ca,src=path/to/ca.crt --build-arg METRICBREAK_VERSION --build-arg METRICBREAK_BUILD_ID --target api -t "metricbreak-api:$env:METRICBREAK_VERSION" .
docker build --secret id=extra-ca,src=path/to/ca.crt --build-arg METRICBREAK_VERSION --build-arg METRICBREAK_BUILD_ID --target client -t "metricbreak-client:$env:METRICBREAK_VERSION" .
docker compose up -d --no-build
```

## Development setup

### API

The API project is `src/MetricBreak.Api`.

### Web application

The web application is `src/MetricBreak.Web`.

```text
cd src/MetricBreak.Web
npm install
npm run dev
```

### Tests

The .NET projects under `tests/` cover ingestion, replay, breakpoints, investigations, projects, and API workflows, including a sample window read from an archived recording and the bookmark workbook. The web app has Vitest coverage for triage charts, rules, restoration and storage, investigation drafts, bookmark chart windows, and first-investigation helpers. Playwright covers the main CSV workflow and anomaly scanning with typed evidence and trigger-sample navigation. Triage remains a release-level end-to-end testing gap.

```powershell
dotnet test MetricBreak.slnx
npm --prefix src/MetricBreak.Web run check
```

`check` runs ESLint and then the Vitest suite. `npm run lint` and `npm run test:run` still run each half on its own.

The focused promotion validation passed 14 frontend tests, 65 selected API anomaly/breakpoint tests, and one Playwright workflow. Frontend and workspace builds passed. After merging `main`, the 14 frontend tests, Playwright workflow, and workspace build passed again. These are targeted results, not a full-suite release sign-off. See the [promotion validation details](docs/anomaly-profiling.md#create-a-breakpoint-from-a-finding).

The historical full frontend run documented in the [ranking validation report](docs/phase-2.9-anomaly-ranking-validation.md) passed 155 of 158 tests; three workflow tests timed out. During usability validation, default-concurrency runs also hit five-second workflow timeouts; the final full run with two workers passed all 176 tests. Use `npm.cmd --prefix src\MetricBreak.Web run test:run -- --maxWorkers=2` on Windows to pass the worker option reliably. A passing bounded-worker run does not establish reliability at default concurrency.

Usability end-to-end validation passed both selected Playwright workflows: discovery with preserved inspector state, channel visibility, promotion, contextual bookmarking and restored execution; and manual CSV debugging, bookmarking, save/reopen and viewport persistence without scanning. Run `npm.cmd --prefix src\MetricBreak.Web run e2e -- anomaly-scan.spec.ts csv-investigation.spec.ts --grep "preserves discovery|imports a CSV"`. Lint reported no errors and ten existing hook-dependency warnings. No backend code or contracts changed; the API build and browser-driven replay/persistence workflows passed, but the .NET unit suites were not rerun for this frontend-only change.

#### ECharts lifecycle reliability

The chart wrappers own ECharts initialization and disposal. Recording cursor synchronization now attaches only to the ready instance, checks that its target series is installed before partial updates, and skips unchanged mark-line updates to avoid a `finished`/`setOption` feedback loop. Cleanup cancels queued cursor/wheel frames and avoids event calls on disposed instances. A single coalesced resize observer follows the ready chart's actual element, skips zero-sized hidden containers, and explicitly remeasures with automatic dimensions rather than retaining the wrapper's initial dimensions; the same-session workspace remains mounted. Triage and investigation previews retain wrapper-owned disposal, with no charting architecture or investigation-persistence changes.

The discovery workflow originally reproduced four disposed-instance warnings and one unknown-series error. After hardening, discovery and the new lifecycle browser test passed without these lifecycle messages or browser exceptions. The lifecycle test checks the same recording chart instance and correct visible dimensions across five inspector/section-navigation cycles, sample stepping and playback, actual disposal of three investigation previews and two triage previews, and disposal across three recording replacements. Selected manual save/reopen and stacked-chart zoom/seek workflows also passed:

```powershell
npm.cmd --prefix src\MetricBreak.Web run e2e -- chart-lifecycle.spec.ts anomaly-scan.spec.ts stacked-chart.spec.ts csv-investigation.spec.ts --grep "retains one recording|preserves discovery|groups series|imports a CSV"
```

All four selected browser workflows passed. The full frontend suite passed 180 tests using `npm.cmd --prefix src\MetricBreak.Web run test:run -- --maxWorkers=2`, including four new real-ECharts cursor lifecycle tests. An earlier two-worker run timed out in six unchanged triage-editor cases; all seven triage-editor tests subsequently passed in isolation and in the full rerun. Bounded workers reduce contention but do not establish default-concurrency reliability.

The lifecycle test attaches post-GC Chromium JavaScript heap samples as `chart-heap-samples` and prints them in runner output. One observed run measured 20.6 MiB initially, 24.2 MiB after five navigation cycles, and 25.9 MiB after preview creation/disposal and recording replacements (5.3 MiB total growth). This is a short, small-recording diagnostic, not a memory budget or proof of leak-free extended sessions. It includes React, application caches and test instrumentation, not just ECharts; native canvas/GPU memory and long-session responsiveness still require dedicated browser profiling.

The browser tests cover the main investigation workflow (CSV import, breakpoint, bookmark, save, and reopen) and the anomaly workflow (scan a bundled regression recording, inspect typed step-change evidence, and jump to its trigger sample), as well as promotion of a supported anomaly to a breakpoint and reopening the saved investigation. The investigation test also checks that reloading preserves the saved zoom without a false unsaved-changes prompt, while a genuine zoom change still requires confirmation. The E2E runner starts its own API and web server on ports 5169 and 5273, and stores data in a temporary folder through `METRICBREAK_DATA_DIR`, so it never touches your workspace. Install the browser once, then run the suite:

```powershell
npm --prefix src/MetricBreak.Web run e2e:install
npm --prefix src/MetricBreak.Web run e2e
```

The API reads `METRICBREAK_DATA_DIR` to move its local data folder. Leave it unset for normal use.

### Performance benchmark

Run the synthetic CSV benchmark from the repository root.

```powershell
dotnet run --project benchmarks/MetricBreak.Benchmarks -c Release
```

The benchmark imports 32,400 samples across 100 channels, which is 9 hours at one sample per second. It measures import time, peak memory, server-side chart-page reads, and memory across repeated session opens and closes. The run fails when that recording misses a budget:

| Budget | Target |
| --- | --- |
| Import | 20 seconds |
| Import peak heap growth | 768 MB |
| All chart pages | 8 seconds |
| First chart page JSON | 64 MB and 4 seconds |
| Heap still held after the session closes | 192 MB |
| Extra heap across five open and close cycles | 32 MB |

Browser drawing is outside this run. The same sample count can be a different file size when the CSV has more or fewer columns. CI runs this benchmark.

See [CONTRIBUTING.md](CONTRIBUTING.md) for development and contribution guidance.

## Contributing

All changes must follow [docs/ORIGINATION.md](docs/ORIGINATION.md). Pull requests should explain the problem solved, testing performed, and any impact on replay or breakpoint behavior. See [.github/pull_request_template.md](.github/pull_request_template.md).

## License

Licensed under the [Apache License, Version 2.0](LICENSE).

Copyright © 2026 OPV Software (subject to confirmation of the legal rights holder).
