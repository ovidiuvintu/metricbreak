# MetricBreak

**A debugger for recorded time-series telemetry**  
*Discover anomalies. Set breakpoints. Replay the evidence.*

MetricBreak helps engineers investigate long, multichannel recordings. Instead of manually searching charts, discover statistical anomalies or define your own conditions, turn supported findings into editable breakpoints, replay forward or backward, inspect related channels, and preserve the investigation.

> **Status: 0.1.0-beta.1 — active development.** Project-based and project-independent CSV investigations, deterministic replay, anomaly discovery, anomaly-to-breakpoint promotion, evidence exports, and eight-file rule-based triage are implemented. Public beta validation is still in progress: full frontend regression reliability, anomaly ranking validation, and offline launch on a clean Windows machine remain outstanding. Import and anomaly scans support up to 32,400 samples and 100 channels; only one full anomaly scan runs at a time.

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

1. Try the bundled sample from Dashboard to start automatically in a project, or drop a CSV to investigate it immediately without a project. You can optionally create or open a project before importing, or save the investigation to a project later. Alternatively, enter from Triage for multi-file intake.
2. Select the channels to inspect.
3. Run **Anomalies** to discover suspicious behavior, or add a breakpoint manually when you already know the condition.
4. Inspect a finding and jump to its exact trigger sample. For supported findings, choose **Create breakpoint**, review or edit the proposed condition, and confirm.
5. Use breakpoint navigation or playback to locate matching events.
6. Traverse forward or backward through the recorded samples and inspect related values.
7. Use **What changed before this hit?** to compare watched channels with the preceding sample.
8. Bookmark the evidence, then save the investigation when ready. Bookmarks preserve channels, axis pins, and the visible window; Excel exports one chart sheet per bookmark.

### Ad hoc investigations

Projects organize saved investigations, but they are not required to investigate a recording. To start an ad hoc investigation, open **Recordings**, drop a CSV, complete the timestamp and channel configuration workflow, and choose **Open investigation**. The debugger opens immediately using the same replay, breakpoint, anomaly, bookmark, notes, timeline, and evidence-export features used by project-based investigations.

An ad hoc investigation is marked as a draft or unsaved investigation while it has not been saved as an investigation. Navigating to another recording or investigation protects unsaved changes with **Save**, **Discard**, and **Cancel** choices. Moving between Dashboard, Recordings, and Investigations does not by itself discard the active workspace.

When ready to keep the investigation, choose **Save investigation** and select **No project**, an existing project, or **New project**. Saving to a project preserves the recording identity and checksum, channel configuration, replay position, breakpoints, bookmarks, notes, metadata, chart settings, and workspace state. The current session remains open while ownership changes; a failed save leaves the ad hoc investigation available for retry.

Ad hoc sessions use temporary imported recording resources while the active session is open. The original CSV is never modified. Temporary resources are released after the session is closed. A saved investigation without a project is retained in the workspace catalog and can be reopened later; choose a project when the recording should also be retained in that project's archive.

Reverse traversal is not just reverse playback. Its purpose is to help answer **“when did this condition begin?”** and **“what changed before this event?”**

### Sidebar

The sidebar has two groups:

1. Dashboard and Settings.
2. The current workspace: Recordings, Triage, and Investigations.

Use the project name in the toolbar to create, open, or close projects and see their storage paths.

Global display preferences are available in **Settings → Appearance**. Use **Show tooltips** to enable or disable explanatory, control, and chart hover tooltips throughout the application. The preference is saved in the browser and is enabled by default.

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
- Detector-level coalescing preserves distinct individual findings and their original deterministic IDs, evidence, scores, and breakpoint proposals.
- **Episodes** is the default anomaly results view. Collapsed cards summarize the sample/time range, affected channels, finding count and maximum severity. Expand a card to inspect, bookmark or promote each original finding; use **Go to episode start/end** to navigate its boundaries. **Individual findings** switches to the existing representative ranked list (up to 100) without rescanning.
- Grouping is temporal, not diagnostic: overlapping or nearby findings can involve different channels, anomaly types or recording-wide gaps. Policy v1 sorts by start sample, then longest end and stable ID. New members must begin within 30 samples **and** 30 seconds of the episode's first finding. Non-overlapping members additionally require a gap of at most 3 sample positions and 5 seconds from its furthest end. Backward start timestamps do not join an episode. This anchored window deliberately splits long transitive chains, even when intervals overlap; long individual findings remain intact. Duplicate timestamps retain distinct sample identities.
- Grouping follows type/channel filtering and precedes the episode display limit. A deterministic, severity/confidence-ranked pool processes up to 10,000 eligible findings; if more exist, the processing warning reports how many were excluded and episode membership/counts may be incomplete. Up to 100 ranked **complete** episodes are displayed; their children are not limited to 100 findings. Expanded cards reveal children in batches of 50. The display warning separately reports omitted processed episodes and findings. Severity is the maximum of member scores, not a combined fault probability.
- The legacy individual retention balances high-ranked findings with anomaly-type and channel representation. Existing API clients receive the original response when `includeEpisodes` is absent or false; request `includeEpisodes: true` on `POST /api/sessions/{sessionId}/anomaly-scan` for the additive `episodeGrouping` object, including the policy version, processing/display counts, and unchanged individual finding payloads. `maximumSuggestions` still controls the individual limit and caps the requested episode count (at most 100). Episodes are derived, not saved, and their IDs describe membership under that grouping policy; filters or processing truncation may change membership. No algorithm-version or individual identity change is required.
- Inspect typed evidence and jump to the exact trigger sample, including recordings with duplicate timestamps.
- **Create breakpoint** opens the existing editor with a supported proposed condition. Review, edit, and confirm it before creation; then use ordinary breakpoint navigation to find similar behavior.
- Supported proposals include directional spike thresholds, flatline conditions, step-change thresholds with persistence, and duration-based missing-data conditions where applicable.
- Opening, cancelling, or saving a proposal preserves replay position, findings, and active anomaly filters. Creation does not start playback, run to a hit, or rescan the recording.
- Unsupported findings remain inspectable and navigable without a creation action. Creation errors remain visible in the editor without discarding edits; pending submissions are guarded, and proposals cannot be saved to a different session.
- Anomaly scores are statistical heuristics, not fault probabilities. A proposed breakpoint approximates similar behavior and need not reproduce the detector exactly. No findings does not establish that a recording is healthy.
- Scans do not modify source telemetry and are not persisted. Saving a promoted breakpoint uses the existing investigation workflow.

- Run the episode stress benchmark with `dotnet run --project benchmarks/MetricBreak.Benchmarks -c Release -- --anomaly-episodes`. It compares five alternating legacy/grouped scans of 10,100 eligible findings and reports time, allocations and serialized response size. The bounded processing pool and child rendering tests cover the worst-case group size; response payloads can still be larger than individual mode.

Promoted breakpoints use ordinary channel/operator labels: editable breakpoint names and persistent anomaly provenance are not currently supported. A CSV can be opened and saved without a project. Choose a project when the investigation should be kept with that project's recording archive.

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
- **Settings → Appearance → Show tooltips** controls all application tooltips, including explanatory control tooltips and chart hover tooltips. The preference is persisted in the browser and is enabled by default.

For a hidden-channel finding, returning to the same inspector previously required **Go to event location → Channels → select channel → Anomalies** (four actions); it now needs only **Go to event location** (one). This is a control-path comparison, not measured first-time-user performance. Tests verify no additional anomaly requests during inspector collapse or Dashboard/Recordings switching and one chart mount through inspector collapse; no before/after CPU or memory benchmark was performed. The five-minute first-time-user target, screenshots, and human usability testing remain unverified. Opening and saving an investigation no longer requires a project.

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

- Open a CSV without a project. Saving can keep that investigation under **No project**, including its breakpoints, bookmarks, notes, replay position, and selected channels, or place it in an existing or new project. An already-open project is retained as a convenience for project-based imports, but it does not prevent choosing **No project** when saving.
- Local project manifests under `.metricbreak`. New projects are created under the projects folder configured in **Settings → Projects**; changing it does not move existing projects. Open lists projects immediately inside the selected folder; change the setting to find projects elsewhere. The Windows default is `C:\metricbreak\workspace`. Current project and investigation schema versions are required; older formats are not migrated.
- A project investigation uses that project's recording archive. If the archive is missing, restore it before reopening the investigation. An investigation saved without a project reopens from the workspace recording catalog.
- Named investigations retain bookmarks, notes, findings, replay position, selected channels, and chart layout.
- The Investigations explorer lists open projects and investigations saved without a project under **No project**, with **Analysis**, **Bookmarks**, **Breakpoints**, **Charts**, and **Source** entries under each investigation. **Analysis** opens the investigation editor directly for the active investigation, or its saved details for an inactive one. **Bookmarks** and **Breakpoints** show their content in the right pane: live editing controls for the active investigation, read-only saved previews otherwise. Use the preview's open button to edit an inactive investigation. Selecting **Charts** shows the combined chart immediately; expand it to select an individual channel. Charts cover the full recording; non-numeric channels are labeled rather than plotted.
- The fixed right-pane header distinguishes **Editing** from **Preview (read only)** and keeps the active investigation's unsaved state and Save action visible even while previewing another investigation. Previewing never replaces the active session. **Return to active investigation** restores its editor. Opening another investigation with unsaved name, bookmark, note, breakpoint, or layout changes offers **Save and continue**, **Discard and continue**, or **Cancel**; canceled or failed saves do not switch investigations.
- Select **Source** or its recording name to browse all channels in a read-only spreadsheet in the right pane, with sample numbers, timestamps, sticky column headings, and paged rows. This reads the saved investigation's recording source without replacing the active investigation.
- Use the delete icon beside an investigation in the tree to remove it after confirmation. The active investigation cannot be deleted here.
- Use the toolbar project menu to open or close projects and view their paths. Closing the active project ends the current session and warns that unsaved work will be lost. When no projects are open, the Investigations tree offers New and Open actions.
- **Excel**, beside the bookmark list, downloads a workbook of the bookmarks. If the investigation has unsaved changes, choose **Save and export** or **Export last saved revision** when that revision contains bookmarks. Each bookmark gets its own worksheet with the full title, note, sample, time, and channel values. The larger chart uses a short sample-number title and places the channel legend below the data. Its horizontal axis focuses on the exported sample window, and the chart uses the saved channels and axis pins. A zoom that leaves the bookmark sample outside that range keeps a short span, 40 samples before the bookmark and 10 after. Bookmarks without a saved view use the investigation's channels and that same short span. The original CSV stays the full recording.
- **HTML report**, beside Excel, saves any unsaved investigation changes and downloads a standalone file with the breakpoint hit and its saved rule, or the replay position, along with charts and notes. The saved rule includes its comparison, threshold or expected value, and any hold, rate-of-change, or flatline settings. Composite rules show the AND or OR operator and list each condition. Open the file in a browser, including offline.
- **JSON**, beside the other exports, downloads the selected saved investigation revision as a versioned JSON document. If the current investigation has unsaved changes, choose whether to export the last saved revision or save the current draft first.
- Investigation restoration and URL deep links for the CSV workspace flow.
- Local filesystem persistence with no required cloud account.
- **Settings → Delete workspace data** permanently removes open and tracked project folders, projects in the configured projects folder, imported recording copies, saved Triage scans, and MetricBreak browser data after confirmation. Files inside deleted project folders, including original CSVs, are removed; original files elsewhere are not deleted. Empty project folder structures left by an earlier reset are also removed, and their names can be reused. Unrecognized folders containing data are left untouched.

#### Analyze a CSV

In MetricBreak, a **project** organizes related recordings and investigations, but it is optional. An **investigation** is what you save, including the replay position, breakpoints, bookmarks, and notes.

1. **Open a project when you want one.** A project is optional. Select the project name in the toolbar, choose **New project…**, and enter a name. To reopen a project, choose **Open project…** and select it from the projects folder. Skip this step to investigate a CSV on its own.
2. **Import the CSV.** Go to **Dashboard → Open CSV** and select your file. If the import wizard asks, confirm the timestamp column and format so replay uses the correct timing.
3. **Select the channels to inspect.** In the CSV wizard, choose the signals you want, then select **Open investigation** to open the recording in the Investigations explorer. You can also choose **Configure breakpoints** to set up a breakpoint before opening the recording. For a pump trip, start with pressure, flow rate, and pump count if those columns are available.
4. **Add a breakpoint.** Open **Recordings**, choose **Add breakpoint**, and set a rule for what you’re looking for. For example, use **Rate of Change** to catch a sharp pressure drop, **Flatline** for one stuck sensor, or **Type → Frozen Row** to detect when every channel stops changing.
5. **Run and inspect the hit.** Click **Find next hit** to jump to the next match. Use **Step backward** to inspect the samples leading up to it. Use **Previous hit** in the Breakpoints panel to jump to the earlier occurrence of the same rule.
6. **Bookmark the evidence.** Zoom to the relevant chart window, then bookmark the hit or a nearby sample. Give it a short title and write down what you observed. The bookmark preserves the chart window and selected channels for that finding.
7. **Save the investigation.** Click **Save as investigation**. Leave **Project** as **No project**, or choose a project (including **New project…**). Enter an **Investigation name** and save. Cancel leaves the recording unpublished. A failed save stays in the dialog and does not add the investigation.
8. **Resume or share.** In **Investigations**, expand the appropriate project or **No project** group, select the investigation, and choose **Open investigation**. Choose **HTML report** to share the hit, charts, and notes as a file someone can open in their browser.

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

### Replay session lifetime

Replay sessions are temporary runtime state, not saved investigations. Successfully
opening another recording releases the previous runtime session; cancelled or failed
loads release their candidates. Section navigation preserves the active investigation.
For browser abandonment recovery and memory benchmark commands, see
[Replay session ownership and memory validation](docs/session-lifecycle.md).

### Windows startup

Repeated launches reuse a compatible running packaged instance on the same port and local data directory, preserving active investigations. An occupied port is reported without terminating the existing process. Each backend exclusively owns its local data directory while running; a different port alone does not permit a second writer. See [startup and port conflict recovery](docs/development.md#local-launch-on-windows) for usage and validation.

## More documentation

The README focuses on what MetricBreak does and how to get started. Detailed project information is available here:

- [Customer tutorials](docs/tutorials/README.md) — step-by-step sample, project, and triage workflows.
- [Product strategy](docs/product-strategy.md) — MVP status, intended users, positioning, and roadmap.
- [Architecture](docs/architecture.md) — design principles and technology choices.
- [Development and deployment](docs/development.md) — Windows, Docker, local development, and testing.
- [Anomaly detection reference](docs/anomaly-profiling.md) — deterministic profiling and anomaly candidates.
- [Frac Forensic Demo Pack](docs/demo-packs/frac-forensic-demo-pack/README.md) — a repeatable three-breakpoint completion demo with a 60-second recording script.

## Contributing

All changes must follow [docs/ORIGINATION.md](docs/ORIGINATION.md). Pull requests should explain the problem solved, testing performed, and any impact on replay or breakpoint behavior. See [.github/pull_request_template.md](.github/pull_request_template.md).

## License

Licensed under the [Apache License, Version 2.0](LICENSE).

Copyright © 2026 OPV Software (subject to confirmation of the legal rights holder).
