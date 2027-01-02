# MetricBreak

**Post-job hydraulic fracturing QA/QC. From treatment CSVs to defensible evidence.**

MetricBreak is a local, no-code application for completions engineers, frac service quality teams and consultants. Screen an entire well for exceptions, investigate treating pressure, slurry rate, proppant and chemical delivery at their exact recorded samples, and produce a vendor-review evidence packet — without uploading proprietary well data to the cloud.

| Why MetricBreak | What you can do |
| --- | --- |
| **Deterministic analysis** | Repeat the same rule evaluation and replay against the same recorded data and configuration. Inspect actual samples, not interpolated measurements or AI-generated explanations. |
| **Well-wide QA/QC** | Bulk-import compatible data-van CSVs, organize treatments by well, and find flagged recordings before reviewing individual traces. |
| **Time-series debugger** | Open a rule match directly on the chart, set conditional breakpoints, step backward or forward, inspect channels and bookmark evidence. |
| **Audit-ready reporting** | Share executive scorecards, timestamped evidence and charts in standalone HTML (print to PDF) or individual Excel audit workbooks; preserve investigations for further review. |
| **Local by design** | No cloud account or external inference service is required. Source recordings remain unchanged during analysis. |

**[Windows acceptance beta (v0.1.0-beta.15)](https://github.com/ovidiuvintu/metricbreak/releases/tag/v0.1.0-beta.15)** · [Quick start](#quick-start) · [Mustang Draw demo](#try-the-4-well-mustang-draw-demo) · [Well QA/QC](#well-wide-treatment-triage-and-qaqc) · [Reports](#reports-workspace) · [Developer setup](#developer-setup)

**Source version: 0.1.0-beta.15.** This README describes the current source workflow, which may be newer than the downloadable beta. Check **Settings → About** for the exact build. MetricBreak is intended for retrospective engineering review, not certified fault diagnosis, live control, production qualification or fracture simulation. See [beta limits and release validation](#beta-limits-and-release-validation).

<a id="post-job-frac-qaqc-and-stage-forensics"></a>
## From import to vendor QA/QC

1. **Import:** Use **Treatments → Bulk import treatments** to review timestamp/channel mappings and confirmed well destinations, or **Import treatment** for a single recording and optional calculated channels.
2. **Screen:** Open a well, then choose **Well Triage → Well QA/QC**. Apply compatible data-quality and hydraulic-fracturing rules or a reusable profile, and scan the archived recordings.
3. **Investigate:** Open a matched rule at its exact evidence sample and associated channel. Replay, inspect synchronized pressure/rate/additive traces, and use breakpoints to reproduce the condition.
4. **Preserve:** Bookmark observations, add notes and save a named investigation. Reopen saved investigations or compare compatible recordings.
5. **Report:** In **Reports**, preview or download the full-well or manual-batch HTML QA/QC Exception Report, or an individual investigation HTML/Excel audit deliverable. Print HTML to PDF using your browser.

| Review question | Available evidence |
| --- | --- |
| Which treatments need review? | Well Treatment Matrix: rule matches, first evidence sample, no-findings and incomplete statuses. |
| Was additive delivery interrupted while pumping? | Recorded slurry/clean rate, liquid and dry-additive channels, compatible calculated concentrations and configurable rules. |
| What changed before a pressure or rate excursion? | Conditional breakpoints, sample-by-sample replay and synchronized channel values. |
| Is a reading missing, frozen or duplicated? | Recording integrity rules and explicit gaps or missing values in replay. |
| What should a vendor or manager review? | A scorecard of all treatments with expanded evidence for flagged treatments, plus saved investigation reports and Excel audit sheets. |

Rules and anomaly findings are evidence for review, not equipment diagnoses or proof of vendor under-delivery. A no-findings result means the applied rules found no match; incomplete evaluation is reported separately. The engine remains industry-agnostic under the hydraulic-fracturing presentation. The optional [synthetic workload benchmark](benchmarks/README.md) measures local workflows; no field-data throughput or speedup against Excel is claimed.

### Oilfield terminology

The application defaults to **Hydraulic fracturing**. Switch to **General telemetry** in **Settings → Engineering domain** to restore the neutral terminology and existing general multi-project workflow. Both presentations use the same underlying engine, source data and storage models. The single-active-well navigation and Well QA/QC matrix are specific to the frac presentation.

| General telemetry | Hydraulic fracturing |
| --- | --- |
| Dashboard | Overview |
| Projects | Wells |
| Project | Well |
| Recordings / Recording | Treatments / Treatment |
| Investigations (navigation) | Stage investigations |
| Stage (timeline interval) | Treatment stage |
| Event | Treatment event |
| Triage | Well Triage |
| Triage rules | QA/QC rules |

A numbered frac stage normally identifies the section of a wellbore being stimulated; a treatment is an operation on that section. One stage can have multiple treatment attempts, and a recording can represent a partial treatment, one complete treatment or multiple stages. Pad, proppant ramp, main proppant and flush are internal treatment stages within a treatment, not additional numbered wellbore stages.

MetricBreak continues to store neutral project, recording, event and stage models. Import previews can recognize supported metadata preambles and structured filenames. The treatment identification UI offers filename-derived suggestions for supported names and editable fields; review them explicitly. CSV preamble metadata and all structured filename fields are not yet automatically bound to the treatment identity form. The presentation setting changes terminology and workspace navigation, not source names, measured values, timestamps or breakpoint semantics. Saved reports use the presentation recorded when the investigation was saved. See [domain presentation](docs/domain-presentation.md).


<!-- metricbreak-screenshots:start -->
## See MetricBreak in action

![MetricBreak Well Treatment Matrix with nine synthetic three-hour treatments](docs/screenshots/well-treatment-matrix.png)

Scan archived treatments and navigate each matching rule to its recorded evidence.

All screenshots use synthetic data and the real application: the Mustang Draw loader and the Falcon 61H QA/QC and reporting exercise. Demonstration thresholds are not validated field diagnoses. [Regenerate the screenshot gallery](docs/screenshots/README.md) from a current source checkout.

<details><summary><strong>Mustang Draw demo</strong> — Start the locally generated 48-treatment demo without mapping CSVs.</summary>

![Overview with the four-well Permian demo loader](docs/screenshots/mustang-demo-launcher.png)

</details>

<details><summary><strong>Load the demo</strong> — Review the four-well exercise before starting the local import.</summary>

![Mustang Draw demo import confirmation](docs/screenshots/mustang-demo-dialog.png)

</details>

<details><summary><strong>Well workspace</strong> — Identify the active well and its treatment and investigation counts.</summary>

![Falcon well with archived treatments and a saved investigation](docs/screenshots/wells-workspace.png)

</details>

<details><summary><strong>Treatment import</strong> — Review channel mapping, timestamps and well destinations before importing.</summary>

![Bulk treatment import with the Channel mapping tab selected](docs/screenshots/import-channel-mapping.png)

</details>

<details><summary><strong>Rule library</strong> — Choose data quality, hydraulic fracturing, user-defined or demonstration profiles.</summary>

![MetricBreak rule library showing the four categories](docs/screenshots/rule-library.png)

</details>

<details><summary><strong>Reusable rule profiles</strong> — Save a named copy of editable rules and reuse it in other wells.</summary>

![A locally saved synthetic Falcon review rule profile](docs/screenshots/user-rule-profiles.png)

</details>

<details><summary><strong>Replay debugger</strong> — Open the exact sample and channel for a QA/QC finding.</summary>

![Replay chart at a synthetic friction reducer interruption](docs/screenshots/replay-debugger.png)

</details>

<details><summary><strong>Stateful breakpoints</strong> — Configure a rate-of-change rule and its hold time.</summary>

![MetricBreak breakpoint editor showing a rate-of-change condition](docs/screenshots/breakpoint-editor.png)

</details>

<details><summary><strong>Stage investigations</strong> — Browse archived treatments and open saved investigation evidence.</summary>

![Active well's treatment and investigation hierarchy](docs/screenshots/well-investigation-tree.png)

</details>

<details><summary><strong>Reports</strong> — Preview and export saved well and investigation evidence in one place.</summary>

![Reports workspace with a completed QA/QC scan and a saved investigation](docs/screenshots/reports-workspace.png)

</details>

<details><summary><strong>Well QA/QC scorecard</strong> — Review every treatment and follow links to exception evidence.</summary>

![Actual offline well QA/QC Exception Report](docs/screenshots/well-qaqc-report.png)

</details>

<details><summary><strong>Investigation report</strong> — Review the executive QA/QC scorecard and saved evidence; print HTML to PDF.</summary>

![Actual offline HTML investigation report with executive scorecard](docs/screenshots/investigation-report.png)

</details>

<!-- metricbreak-screenshots:end -->

## Quick start

### Local launch (Windows)

**From source:** Install the .NET 10 SDK, Node.js 22.12 or later in the Node 22 LTS series (CI uses Node 22), and Git. Use 64-bit Windows (x64 or ARM64). From the root of a Git checkout:

```powershell
.\Launch-MetricBreak.cmd
```

The launcher builds the web UI, publishes a self-contained API with bundled web assets, and opens <http://127.0.0.1:5069/>. The initial build may need internet access to restore dependencies. The running application does not require it. For an extracted source ZIP without `.git`, set `METRICBREAK_BUILD_ID` explicitly to a known revision identifier before building, or use a Git checkout; the launcher otherwise attempts to read the Git revision.

**From the downloadable beta:**

1. Open the [beta.15 pre-release](https://github.com/ovidiuvintu/metricbreak/releases/tag/v0.1.0-beta.15) and download `MetricBreak-0.1.0-beta.15-win-x64.zip` and `SHA256SUMS.txt`.
2. Verify the archive checksum against `SHA256SUMS.txt`, then extract the entire ZIP to a local folder.
3. Run `Launch.cmd` inside the extracted folder.
4. Choose **Overview → Try the sample** for the guided pump-trip exercise, or open your own CSV. The newer Mustang Draw loader and Reports workflow described here require a current source build if they are absent from the downloaded beta.

No .NET SDK, Node.js, Docker, or internet access is required at runtime. When launched from a source checkout, the equivalent package is in `artifacts\metricbreak-windows`. Back up important recordings and investigations before upgrading.

#### Startup, port conflicts and upgrades

- Launching the same compatible packaged version on the same port and local data directory reuses the existing backend. It does not restart the active investigation or rebuild a running package.
- An unrelated listener, older/incompatible package, development-only API, or unresponsive service is not reused or automatically terminated. Save your work and stop the appropriate server safely before retrying.
- A pre-existing backend owns its local data directory until shutdown. A different port alone does not allow a second backend to write to that directory. The ownership file `.metricbreak-host.lock` intentionally remains on disk after shutdown; the OS releases its open handle on exit or crash. Do not delete it.
- Close pre-lease versions before upgrading. Independent instances must use separate local data directories **and** separate project trees; there is no cross-catalog lock for shared external projects.

Available source-launcher options include:

| Command | Purpose |
| --- | --- |
| `.\Launch-MetricBreak.cmd -SkipBuild` | Start an existing package without rebuilding |
| `.\Launch-MetricBreak.cmd -SkipBuild -Port 5071` | Use a different available port when no conflicting workspace owner is active |
| `.\Launch-MetricBreak.cmd -BuildOnly` | Build without starting the server |
| `.\Launch-MetricBreak.cmd -ReleaseArchive` | Build a versioned, self-contained ZIP and SHA-256 checksum under `artifacts\releases` |
| `.\Launch-MetricBreak.cmd -SkipBuild -NoBrowser` | Start without automatically opening a browser |

An extracted package also accepts `Launch.cmd -Port 5071` and `Launch.cmd -NoBrowser`. A no-argument packaged launch keeps its error message visible if startup fails. Stop the source-launched server with Ctrl+C or close the packaged server's minimized console **after saving your work**.

### Local launch (Docker)

With Docker and Docker Compose available, run from the repository root on Windows:

```powershell
.\Start-MetricBreak-Docker.cmd
```

The helper reads the product version and Git revision from a Git checkout and starts the API and web containers in detached mode. Alternatively, set the same variables and run Compose directly:

```powershell
$env:METRICBREAK_VERSION = (Get-Content src\MetricBreak.Web\package.json -Raw | ConvertFrom-Json).version
$env:METRICBREAK_BUILD_ID = git rev-parse HEAD
docker compose up --build -d
```

Open <http://127.0.0.1:5069/> after the containers are healthy. The API is exposed on <http://127.0.0.1:5070/> and the web container proxies API requests. Imported data and workspace metadata persist in the `metricbreak-data` volume; the default projects folder is within that volume. Initial image builds may need network access, but the application does not require external services at runtime.

For a source ZIP without Git metadata, use the direct Compose commands with an explicitly supplied build identifier instead of `git rev-parse HEAD`. Stop the containers with `docker compose down` after setting the variables above in the current shell. Do not add `-v` unless you intend to delete the persistent data volume. Stop the packaged Windows server before starting Docker with the same host port.

See [development and deployment](docs/development.md) for more details, including port recovery and package validation.

### Try the 4-well Mustang Draw demo

The flagship **Mustang Draw — Wolfcamp** exercise is a synthetic 48-treatment zipper-frac dataset across four fictional Permian wells. Start with a clean baseline, then investigate delivery interruptions, pressure/rate changes and recording-integrity problems before exporting a review packet.

- 12 treatments per well, each approximately 116–124 minutes at 1 Hz.
- 24 raw measurement channels plus a UTC timestamp, with treatment stages and events. New demo imports request six calculated channels, including chemical concentrations and adjacent-sample pressure derivative.
- Five deliberately abnormal treatments; 43 baseline treatments under the dedicated demonstration rules. These are expected synthetic outcomes, not verified field-detection accuracy.

| Well | Example findings to investigate |
| --- | --- |
| Mustang Draw 1H | 12 baseline treatments |
| Mustang Draw 2H | Treatment 07: dry friction-reducer feeder interruption and high pressure; treatment 10: biocide delivery interruption |
| Mustang Draw 3H | Treatment 09: blender sand surge, lagged bottomhole response and high pressure |
| Mustang Draw 4H | Treatment 04: frozen rows and a timestamp gap; treatment 11: elevated annulus pressure while shut in |

**Try the workflow:**

1. With no replay open, choose **Overview → Load 4-well Permian demo pad → Load 48 treatments**. The demo generates and imports the recordings locally; no separate dataset download or manual channel mapping is required. Initial import duration depends on the computer. You can stop after a treatment and resume without overwriting existing archives.
2. Choose **View wells**, open **MetricBreak Synthetic Mustang Draw 1H**, then **Well Triage → QA/QC rules → Rule library → Demonstration profiles**. Add **Mustang Draw — Demonstration QA/QC** and retain only its eight checks (including the two default integrity rules). Scan the well.
3. Repeat the scan for 2H, 3H and 4H. Open a match — for example, the dry FR feeder interruption in 2H treatment 07 — and inspect the affected channel alongside treating pressure and slurry rate.
4. Bookmark the evidence and save an investigation. Use **Reports** to preview/download the well HTML exception report and the saved investigation's HTML/Excel reports.

For a **single 48-treatment pad scorecard**, generate the companion CSV package and scan all 48 files using **Manual file triage** and the Mustang profile. The current application keeps its normal well-scoped archive and scan model; this is not a separate multi-well workspace or live synchronized pad replay.

See the [complete Mustang Draw walkthrough, expected findings and generator](docs/MUSTANG_DRAW_DEMO.md) for setup, the exact breakpoint exercise and repeatable acceptance checks. The demo does not overwrite user rules or automatically install replay breakpoints.

### Investigate your first recording

1. In Hydraulic fracturing mode, choose **Overview → Open CSV** (or drop a CSV on Overview) to reach the chart immediately when timestamp detection is reliable. **Try the sample** opens the bundled three-minute synthetic frac treatment the same way, with its teaching breakpoint. Both open an unsaved investigation without creating a well or adding treatments to an active well. If a well is active, quick-open closes it only after the new replay is ready. Detected well identity can be reviewed and assigned later from **Unassigned recordings**. Use **Import options** or **Import treatment** for explicit mapping and well-aware imports. General telemetry mode retains the guided setup and sample project behavior.
2. Choose **Debug** (or **Step through** in the sample guide), then select **Find next hit** to jump to the sample where the included slurry-rate condition matches. Use **Step backward** to inspect the preceding pump-count and pressure values.
3. Open the Inspector's **Anomalies** tab and select **Find anomalies** to discover statistical candidates. Or choose **Add breakpoint** if you already know the condition to look for.
4. Select a finding to reveal its channel, jump to the trigger sample, and zoom to its context. For a supported finding, choose **Create breakpoint**, review the proposal, and confirm.
5. Use **Next hit** or **Previous hit** on an individual breakpoint, or **Find next hit** across enabled rules.
6. Bookmark an interesting sample and add your observation. Choose **Save as investigation** for a new draft, or **Save investigation** for a saved investigation. With an active well, drafts are saved in that well. Without one, an investigation can be saved independently or associated with a project.
7. Return to **Stage investigations / Investigations** to reopen the investigation, or choose **Reports** to preview and export its evidence.

The sample and anomaly results are illustrative, not automatic equipment diagnoses. See the [customer tutorials](docs/tutorials/README.md) for more workflows and the [Generated fracturing exercise](samples/fracturing/walkthroughs/GENERATED_DEMO.md) for a larger exercise. The first tutorial still describes the earlier Pressure > 150 sample; use the steps above for the current bundled pump-trip demo.

### Inspect, debug and audit

- **Inspect** is the default for newly opened treatments in hydraulic fracturing mode. It keeps the chart, full-treatment position slider, channel selection, sample values, recorded timeline, anomaly candidates, basic playback and bookmarks available. Charts start stacked by unit; use the existing layout control for overlay.
- **Debug** reveals step-forward/backward, breakpoint controls, occurrence navigation and detailed hit evidence. Switching modes on the same replay does not reload the recording, reset the cursor, or change its chart layout. Opening saved investigations or specific Well Triage findings enters Debug directly. Enabled breakpoints still stop playback in Inspect.
- Fresh direct-open treatments with at most one million sample-channel values start the existing statistical anomaly scan in the background. Larger recordings scan on demand. The chart does not wait for it. Amber timeline markers represent returned candidates, not confirmed operational exceptions; clustered markers navigate to the earliest actual candidate. Select the scan status to see, cancel, or rerun the scan and review individual evidence. Explicit guided imports can scan on demand.
- **Audit** remains in **Well Triage** and **Reports** (including single-treatment audits). Rule evaluation, saved investigations, and report semantics remain unchanged.

### Additional synthetic recordings (manual import)

Overview offers the guided **Try the sample** pump-trip exercise and, in hydraulic fracturing mode, the **Load 4-well Permian demo pad** workflow. For more practice, import additional recordings and their native presets from the source repository or deterministic sample generator.

| Recording pack | Purpose |
| --- | --- |
| [Stage Forensics](samples/fracturing/walkthroughs/STAGE_FORENSICS.md) | Four matched synthetic three-hour recordings for investigation, anomaly detection and batch triage |
| [Advanced Frac Treatment](samples/fracturing/walkthroughs/ADVANCED_FRAC_TREATMENT.md) | One 90-minute treatment with four planted abnormalities, a matched reference and a native preset |
| [Four-Stage Additive Forensics](samples/fracturing/walkthroughs/FOUR_STAGE_ADDITIVE_FORENSICS.md) | Optional eight-hour manual import |

Previously created sample projects and investigations can still be reopened normally. All synthetic events and engineering thresholds remain illustrative, not validated operational limits or automatic diagnoses.

### Share evaluation feedback

Try the Mustang Draw demo or the built-in pump-trip sample, then investigate a recording of your own. Report workflow friction, unexpected results, compatibility or performance problems, and whether the application helps you reach a finding faster than your existing tools. Include the product version and build identifier from **Settings → About**, relevant steps to reproduce, and synthetic or sanitized evidence where possible. Do not post confidential operational recordings to public issue trackers.

## Core concepts

| Software debugging concept | MetricBreak equivalent |
| --- | --- |
| Source code | Recorded telemetry samples |
| Current execution line | Replay cursor |
| Variables / watch window | Values and selected channels |
| Conditional breakpoint | Telemetry condition or event |
| Step forward / backward | Next / previous actual recorded sample |
| Continue | Find the next matching breakpoint |
| Exception / signal to investigate | Suggested statistical anomaly |
| Bookmark | A recorded sample plus its saved chart context |
| Debugging session | Investigation |
| Project | Optional organization and recording archive |

The goal is to answer questions such as: When did a pressure limit first get crossed? What changed before the event? Did the condition persist? Were other signals affected? Did the recording contain gaps?

## Current capabilities

### Wells, treatments and investigations

In Hydraulic fracturing presentation, MetricBreak keeps **one active well at a time**. The **Wells** page lists saved wells in the configured folder and any currently open wells elsewhere. Use **New Well** to create one, **Open well** on a saved well card to activate it, or **Open** to browse for an existing well outside the configured folder.

```text
Wells
├── Eagle Ford A (active)
│   ├── Treatment 01 (CSV recording)
│   ├── Treatment 02 (CSV recording)
│   │   ├── Channels
│   │   ├── Events
│   │   ├── Treatment stages
│   │   └── Investigations
│   │       ├── Pump Trip
│   │       └── Potential Screenout
│   └── Treatment 03 (CSV recording)
└── Eagle Ford B (saved, closed)
```

- **Treatments:** import one CSV with **Import treatment** on the Treatments catalog (the replay toolbar and empty replay view still use **Import CSV**), or choose **Bulk import treatments** to select a folder or several CSVs. Bulk intake is available with or without an active frac well. Confirm the timestamp and channel mapping once from the CSV that shares the most common header signature in the batch, then review a destination separately for every matching file. Files whose ordered headers or declared units differ are skipped. Hidden files and non-CSV entries are omitted. At most 100 CSV files per batch. The review table displays the detected CSV well name, API/UWI, match status and destination. Unique existing matches are proposed (including closed wells); missing identity defaults to unassigned but can be explicitly assigned to an existing well. For a valid unmatched CSV identity, select **Create well**, review the identity and explicitly confirm **Create on import**; compatible selected treatments are grouped into one new well. You can undo the plan, keep individual files unassigned, edit treatment/stage labels for assigned files, or exclude files. Conflicting, ambiguous or unavailable identities stay unassigned. Unmatched files also remain unassigned unless you confirm creation. New wells are created only during import and remain closed; the active well is unchanged. **Review in Well QA/QC** opens the active well matrix if that well received a treatment. Calculated channels still use single-file import. The recording is archived independently of any investigation; creating an investigation is not required. Within replay, **Treatment list** returns to the catalog.
- **Stage investigations:** browse the active well's treatments, including those without saved investigations. Expanding a treatment exposes Channels, Events, Treatment stages, and its saved investigations; expansion alone does not load replay.
- **Well switching:** save, discard or cancel if a draft has unsaved changes. Opening another well closes the previous well and releases the replaced replay session. Returning to a well can restore the last remembered saved investigation. Closing a well does not delete its recordings or saved revisions.
- **Scope:** the treatment catalog and comparison reference selector are restricted to the active well. Use one browser workspace at a time; this is local workspace organization, not per-user or per-tab isolation. General telemetry retains the original multi-project and ad hoc workflow.

**Treatment identity:** set an optional API/UWI when creating a well or through the well identity action. In the single-file treatment wizard, review treatment labels and identity. Filename-based suggestions are not authoritative. Conflicting edited identities in the existing single-file registration workflow require explicit confirmation and a reason; the backend checks the conflict against the destination well. Bulk review uses only the CSV preamble for detected identity and the existing well catalog or explicitly confirmed new wells for destinations. The backend rechecks the archived source match and reviewed destination before creation and assignment; bulk conflict overrides are not permitted. API/UWI validation for a configured well uses 10–14 digits (spaces and hyphens are ignored). The archived metadata retains detected/confirmed identity, source name through the recording index, SHA-256, byte count, review time and override reason. In Well QA/QC, select the identity status to inspect these details. Verified, partially verified, unverified, overridden and conflict labels describe the recorded identity checks, not independent regulatory verification.

**Registration and evidence:** treatment registration copies the source into a temporary archive, checks its size and SHA-256, then publishes the archive and updates the manifest. A caught manifest write failure removes the newly published treatment archive where possible. Same-recording-ID registration retries are idempotent when the archived identity and metadata match. Failed or abandoned imports can still leave unreferenced global catalog entries; arbitrary crash recovery, concurrent-writer guarantees and duplicate-content warnings across distinct recording IDs are not implemented. Backup and review remain necessary.

See [Single-active-well workspace](docs/single-active-well.md).

### Recording and ingestion

#### Historical data input

CSV is the primary supported input format. For historical frac data, import the original one-second treatment files when available, retain their timestamps and channel values, and confirm consistent channel meanings and units before comparing treatments.

| Source | Current support |
| --- | --- |
| Timestamped frac-van CSV | Native CSV ingestion, including typed channels and confirmed mappings |
| CSV exported from another engineering package, historian or WITSML system | Import the resulting compatible CSV; confirm timestamp, units and channel roles |
| Excel workbooks and vendor-specific text files | Export as compatible CSV first. Supported CSV delimiters include comma, semicolon and tab; native .xlsx import is not supported |
| WITSML/XML and direct WITSML/ETP servers | Planned integration; no native WITSML reader or live connection |
| PDF post-treatment reports | Reference documents only; not supported as replay input |
| Parquet, LAS and proprietary binary formats | No native import in this release |

[WITSML](https://energistics.org/witsml-data-standards) is an industry data-exchange standard, not an investigation application. MetricBreak is intended to complement it. Future integration should be an ingestion adapter that leaves replay, breakpoints and the neutral domain model unchanged. An exported CSV does not automatically imply that its native source format is supported.

- Typed CSV ingestion for numeric, Boolean, categorical and missing values. Timestamp-column and format selection are available when needed.
- Optional file-level metadata precedes telemetry, for example `Well_Name,Smith 12H` and `Well_API,01-123-45678` followed by a blank line and the timestamp/channel header. Import and reopen responses, recording catalogs and saved recording snapshots expose CSV metadata as `metadata: [{ field, value, source }]` (e.g., `wellName` or `apiUwi`, source `csvHeader`). API numbers remain strings and conflicting entries remain separate. This is distinct from reviewed `treatmentMetadata`; it does not automatically create or assign wells. Existing catalog or project snapshots that predate metadata persistence return null or omit the field; reopening the archived CSV extracts its metadata again. New recordings without supported metadata return an empty array.
- The CSV timestamp preview returns an advisory `wellMatch` result; `GET /api/recordings/{recordingId}/well-match` recomputes it from saved CSV content metadata. Matching searches the configured projects folder and open/previously known local projects without activating or changing them. Exact normalized API/UWI is preferred over case-insensitive, whitespace-normalized well names. API lengths are not truncated. `Matched` identifies a unique existing candidate; `ReviewRequired` identifies conflicting or invalid identity (including a name-only match with an unverified API), `Ambiguous` identifies duplicate candidates, `NoMatch` means no existing candidate was found, `Unassigned` means no CSV identity, and `Unavailable` means metadata or the well catalog could not be read. A suggested well on a review-required result is not a confirmed assignment. Filename hints are ignored for matching. The single-file frac import uses the advisory result to default to keeping unmatched, conflicting or unidentified recordings unassigned instead of automatically filing them in the active well. Bulk import now applies the same matching policy per file. Unmatched valid source identities can seed a guided well creation; conflicting identities still require separate resolution.
- **Unassigned recordings:** with no active well, the frac Recordings catalog lists global recordings not referenced by any known project manifest. Open and investigate them normally, or select **Assign to well** to archive a recording to a unique existing well without reuploading the CSV. An unidentified recording can be explicitly assigned to an existing well; a recording with detected identity can be assigned only to its unique matching well. Other identity results require review. The original global recording and any standalone investigations remain intact. Closing a well does not make its recordings unassigned. Incomplete or unreadable project catalogs produce an error instead of guessing membership. The general telemetry catalog still lists all global recordings. The existing sample workflow is unchanged. Bulk import uses the same verified assignment path and preserves imported recordings even when assignment cannot be confirmed; the result separates assigned, unassigned and assignment-unconfirmed recordings. Check the catalogs before retrying a saved recording.
- **Create wells while importing treatments:** select **Create well** beside a valid unmatched identity, confirm the name and API/UWI (supply a name if the CSV contains only an API/UWI), and choose **Create on import**. Exact identities and uniquely compatible partial identities are grouped. Competing identities sharing a name or API/UWI cannot be merged. One well is created from the first successfully archived selected treatment in each confirmed group using the existing guided creation API. If creation cannot be confirmed, the recordings remain saved and no automatic creation retry occurs; check Wells and Unassigned recordings rather than reimporting. Excluded/unassigned rows do not seed or join the new well.
- **Create a well from CSV metadata:** in the Unassigned recordings catalog, select **Assign to well** for a recording with a valid `NoMatch` identity. The well name/API read from CSV are read-only; fill in a missing well name (required) or optionally a missing API/UWI, then explicitly confirm and select **Create well from CSV metadata**. Creation uses the configured projects folder and requires a folder-safe well name. The server checks that the source is still unassigned, verifies the saved CSV checksum, recomputes the match, and rejects any existing well with the same normalized name or API/UWI across configured, open and previously known roots. This duplicate guard applies to guided creation, not the generic project API. A new well is closed and initially empty; it does not replace the active workspace. No creation is offered when source identity is missing, conflicting, ambiguous or unavailable.
- **Review related recordings:** after guided creation (or **Find related recordings** on an existing unique match), select among the unassigned recordings that uniquely match that well. Only the seed is preselected. **Assign selected** archives each recording through the existing verified assignment path; no CSV is reimported and the original recording ID, content hash and standalone investigations remain intact. Unselected files remain unassigned. Partial failures are reported per file, allowing review/retry without creating the well again. Incomplete or unreadable recording/well catalogs fail closed. The existing well can be opened separately from Wells.
- Sample sequence is authoritative, including duplicate and backward timestamps. The source CSV is not reordered or rewritten; missing readings are not filled with zero or interpolated values.
- On the Recordings / Treatments catalog, choose **Import recording** (**Import treatment** in Hydraulic fracturing) for the explicit import wizard, including optional calculated channels and breakpoint configuration. The replay toolbar and empty replay view use **Import CSV** for the same wizard. Dashboard / Overview **Open CSV** and drag-and-drop provide quick entry. In Hydraulic fracturing mode they open the chart with up to three numeric channels selected; no well or saved investigation is required. Quick open skips timestamp confirmation only when detection is unambiguous and no saved mapping review is needed; otherwise confirm timestamp and mapping settings before opening the chart. Use **Import options** for guided setup. Opening another recording does not require saving an untouched draft; edits and captured findings prompt for save, discard or cancel.
- **Field CSV compatibility:** comma, semicolon and tab separators are detected automatically, including Excel's optional separator directive. Metadata, declared unit rows and timeline annotations use the same separator. Headers are trimmed and duplicate names receive distinct numbered suffixes. Extra empty trailing fields, missing trailing measurements, blank rows during recording and empty optional channels are recovered with import warnings; nonempty surplus fields are not silently discarded. See [CSV mapping profiles](docs/csv-mapping-profiles.md#field-csv-compatibility). Numeric values still use invariant decimal-point notation.
- **Excel-compatible timestamp formats:** ISO, year-/month-/day-first calendar dates, named months, Excel 1900 and 1904 serial dates, Unix epochs and elapsed seconds. Ambiguous calendar order or Excel date systems require explicit selection with a normalized preview. Unzoned timestamps use UTC, and the confirmed format is used throughout the recording. Separate Date and Time columns are detected or selected explicitly; both clock columns are excluded from telemetry and the mapping is retained when reopening. See [timestamp formats](docs/csv-mapping-profiles.md#timestamp-formats).
- **Reusable CSV mappings:** save timestamp settings, canonical channel names and confirmed unit conversions once, then review the suggested mapping when another file has the same ordered headers and declared units. Source CSV files are unchanged. Review deterministic header-alias suggestions using the bundled frac template or a local JSON template, and manage confirmed mappings in Settings. See [CSV mapping profiles](docs/csv-mapping-profiles.md).
- Imported events and stages (Treatment stages in the frac explorer) appear in the Timeline, alongside the recording's existing channels and values. The repository includes the built-in pump-trip demo, the Stage 14 forensics example, health-style telemetry and a deterministic generator for longer fracturing recordings.
- Local workspace catalog, independent recording archives within the active well, optional project-free investigations, and session management through the ASP.NET Core API.

### Replay and breakpoints

- Deterministic seek, step, forward and backward traversal; playback with adjustable speed and recorded-time or sample-based pacing.
- Numeric threshold and edge operators; Boolean and categorical equality, inequality and change conditions. Pointwise comparisons evaluate actual samples; edges compare adjacent recorded observations.
- Recording-gap and prolonged missing-channel conditions; event and stage breakpoints.
- Composite `AND` and `OR` conditions, including stateful clauses through the API.
- Coverage statistics for supported non-stateful threshold and composite conditions. Duration statistics are elapsed-time estimates; they are not continuous measurements across unobserved gaps.
- Breakpoint navigation is separate from replay speed and chart refresh. The engine evaluates samples even when the displayed chart is throttled.

#### Stateful breakpoints

Choose **Add breakpoint**, select a numeric channel, and set **Condition Mode**:

| Mode | Behavior | Example (illustrative) |
| --- | --- | --- |
| Threshold | Evaluate a comparison; optionally require a minimum number of samples and/or elapsed hold time | Pressure above 9,000 psi for 3 seconds |
| Rate of Change (Δ/s) | Compare the change over a configurable sample lookback divided by observed elapsed time; signed or absolute rate supported | Pressure drop rate below −100 psi/s |
| Flatline (Stuck Sensor) | Require values to remain within a tolerance of the run's anchor; defaults to 10 samples, exact equality and ignoring zero | A gauge repeating the same nonzero value |
| Frozen Row | Separate breakpoint type; require all measured channels to remain unchanged longer than a specified duration | Suspected recording-wide freeze |

For hold, rate and flatline rules, configured time and sample minima must both be satisfied. A single history-based rule emits one hit per qualifying streak. Authoritative recording discontinuities and backward time interrupt history in replay; missing or invalid values also interrupt the relevant streak. Lookback/hold windows are shaded on the chart. Frozen-row replay evaluates measured channels rather than synthetic calculated columns.

For stateful composites, qualified clauses remain true while their qualifying condition continues. AND combines overlapping qualifying periods rather than requiring simultaneous one-shot hits; OR combines overlapping satisfied periods. The combined rule generally fires on entry, with explicit Changed/RisingEdge/FallingEdge events eligible at their matching samples. Stateless-only composites match each qualifying sample. A mixed stateful/pointwise OR can currently rearm at a discontinuity even if its pointwise clause remained true; see [known limitations](#beta-limits-and-release-validation).

Chart selection controls visibility only. All imported channels (including calculated channels) can be used in value, stateful, composite and channel-specific missing-data breakpoints, even when none are plotted. Hiding a channel never disables its breakpoint. When replay hits a rule involving a hidden channel, the hit panel offers **Show channel** or **Show related channels**; replay and hit navigation do not change the chart selection automatically. **Bookmark hit** includes the relevant channel evidence even when it is hidden, without changing the live chart. Saved investigations retain the breakpoint definitions and chart selection separately.

### Calculated channels

Create optional derived numeric channels in the explicit CSV import wizard under **Add calculated channels (optional)**. Bulk import does not configure calculated channels for arbitrary CSVs. Custom calculations use recorded numeric inputs, a scale and an output unit. Supported operations include Add, Subtract, Multiply, Divide and Integrate. The Stage 14 preset also demonstrates a pressure-rate derivative. Calculated channels work with charts, replay, breakpoints, anomaly detection and bookmarks.

Optional hydraulic-fracturing templates include:

| Template | Calculation |
| --- | --- |
| Hydraulic horsepower | Treating pressure (psi) × slurry rate (bbl/min) / 40.8 |
| Slurry-rate deviation | Actual rate − target rate |
| Clean/slurry-rate ratio | Clean rate / slurry rate × 100 |
| Stage clean-fluid volume | Integrate clean rate over valid time intervals |
| Stage slurry volume | Integrate slurry rate over valid time intervals |
| Stage proppant mass | Integrate measured proppant mass rate |

Definitions are stored with the recording catalog and saved investigation, and recalculated on reopening. The original CSV and source checksum remain unchanged. Up to 16 definitions fit inside the overall 100-channel limit; derived-to-derived dependencies and arbitrary formula expressions are not supported. Missing inputs, invalid results and division by zero produce missing values. Integration uses valid timestamp intervals, configurable maximum intervals and optional stage-start reset markers; it does not bridge invalid intervals.

Templates are engineering estimates, not measured signals or operational recommendations. Verify selected channels, compatible units, maximum integration interval and stage markers before use. Existing sessions and manual file triage do not configure new calculations; reimport with new definitions to keep old evidence reproducible. Well-wide archive scanning evaluates the calculated definitions saved with each treatment.

See [Calculated channels](docs/calculated-channels.md) for exact formula semantics, templates, limitations and the API payload.

### Reusable import presets

Choose **Load forensics preset (optional)** in the explicit CSV import wizard to load a compatible JSON preset containing calculated channels and native breakpoint rules. Review the channel mappings and definitions before continuing. Presets are portable across recordings with compatible channel names and units; they do not represent a full investigation or project backup.

The [Stage 14 forensics demo](samples/README_FRAC_DEMO.md) includes an example preset for investigating a synthetic suction-cavitation scenario and a later screenout precursor. Generated fracturing exercises include their own matched presets and answer keys. Rule names, severity labels and optional anomaly-scan recipes are preset metadata; the normal breakpoint expressions are created on import and scan recipes are run separately. This is import preset support, not a general investigation-profile manager.

### Automated anomaly discovery

**Find anomalies** is an optional, on-demand statistical scan of numeric channels for spikes/outliers, flatlines, step changes, channel dropouts and recording timestamp gaps. Sensitivity presets are Conservative, Balanced (default) and Sensitive.

- Filter by type and channel before retention. Optional **Noise filters** stay off until you enter them and apply on the next scan. They can set a **Minimum spike change** and **Minimum sudden-change size** in each channel’s own units, a **Minimum frozen-signal duration (seconds)**, **Hide frozen signals near zero** with an **Idle magnitude around zero**, and an active-state gate of one or two numeric channel comparisons (AND) with an optional **Transition grace (seconds)**. Spike and step floors are not comparable across mixed units; the inspector warns when that happens. Dropouts and recording gaps stay visible as data-quality findings. Default scans without these filters keep algorithm **2.3.2** results. When filters hide findings, **Show hidden findings** rescans without the noise filters. Statistical normalization uses supported robust baseline scales and explicitly reports unavailable scales instead of treating floating-point epsilon as physical noise.
- Detectors form findings from their own episode windows. Temporal grouping retains individual finding identities and evidence; statistical evidence, IDs and scoring remain deterministic for a given recording and algorithm version.
- **Episodes** is the default view. Temporal grouping collects overlapping or nearby findings across channels and types, with anchored time/sample limits to prevent transitive grouping over long periods. Cards summarize the range, affected channels, finding count and highest severity, and label **Single channel** or **Multiple channels**. Expand to inspect, bookmark or promote the original findings, or go to the episode start/end. The inspector shows five episodes or findings until the matching **Show … additional episodes** or **Show … additional findings** control is chosen.
- **Individual findings** provides the representative ranked list without rescanning. Grouping is performed after filtering and before display retention. The grouping pool processes at most 10,000 eligible findings; up to 100 complete ranked episodes or 100 individual findings are displayed by default. Expanded episodes reveal children in batches of 50. Processing and display truncation are reported separately.
- **Create breakpoint** opens an editable proposal for supported findings (directional spike threshold, flatline, sustained step threshold, or suitable missing-data rule). Confirming creates a normal breakpoint; it does not start playback or rescan. Unsupported findings remain inspectable.
- Clicking a finding reveals its channel and moves to its exact trigger sample, including duplicate timestamps. The chart zooms to a surrounding window. **Bookmark anomaly** preserves the sample and context.
- Anomaly scans do not alter telemetry or persist their result lists. Save a bookmark or promoted breakpoint to retain evidence. Proposed conditions approximate detector behavior and may find different occurrences; severity and confidence are bounded statistical heuristics, not failure probabilities. Episode grouping is temporal, not a root-cause inference. No findings does not prove good equipment health.

Existing clients can use `POST /api/sessions/{sessionId}/anomaly-scan`; optional `includeEpisodes: true` requests additive episode metadata. Optional noise-filter fields include `minimumSpikeDelta`, `minimumStepDelta`, `minimumFlatlineDurationNanoseconds`, `suppressIdleFlatlines` with `idleFlatlineMagnitude`, and `activeStateGate`. See [Anomaly detection reference](docs/anomaly-profiling.md), [ranking validation](docs/phase-2.9-anomaly-ranking-validation.md) and [statistical normalization](docs/phase-2.9.2-statistical-normalization.md) for details and measured historical results.

### Charts and debugger inspection

- The chart toolbar groups view/layout, Y-axis controls, and horizontal zoom/navigation; sample tooltips remain a separate toggle. Groups wrap together in narrow chart panes.
- Plot selected numeric channels with independent colors and left/right axis assignments. **By unit** stacks synchronized plots; recognized channel-name suffixes (`_bpm`, `_psi`, `_lbs`, `_gpt`) can infer units when metadata is absent. Inferred units are not verified. Stacked layout is a temporary view.
- **Sequence** is the chart X-axis: adjacent observations stay adjacent, duplicate timestamps remain separate, and no synthetic observations are inserted. Paginated windows, pointer-wheel zoom, drag zoom, Shift+drag pan, and **Fit page** are supported in both **Full treatment** and **Current stage** scopes. Fit page restores the full chart page, not the entire recording; use the toolbar or shortcut `0` without moving the replay cursor.
- **Y-axis zoom:** scroll directly over the left or right Y-axis labels, or hold **Alt** and scroll inside the plot (nearest populated axis in overlay; the hovered group in By unit layout). Scroll up to narrow the value range around the pointer and down to expand it. Each axis scales independently. Zoomed ranges of at least one unit use whole-number bounds and ticks; smaller ranges retain clean decimal precision. Drag directly on the left or right Y-axis labels to pan vertically without changing the value span; Shift+drag inside the plot pans horizontally. Compact label gutters keep the plot and replay cursor steady across ordinary tick digit changes (for example, 9,999 to 10,000). Plot geometry stays fixed during a Y-axis drag; exceptionally long labels may be shortened during the gesture, with full precision and any extra gutter space restored on release. **Fit Y** restores automatic scaling without changing the X-axis viewport or replay cursor. Y ranges are temporary display settings, retained while replaying/paging if the axes stay the same, and cleared on recording, selection, axis-assignment, or layout changes. They are not saved in investigation bookmarks. **Wheel over the plot** zooms X and Y together around the pointer, including both populated overlay Y axes or only the hovered By unit group. **Shift+wheel** zooms only X. **Left-drag inside the plot** selects a rectangle and zooms both X and Y, with the same axis scope as wheel zoom. A nearly horizontal or vertical drag zooms only that dimension. Selections are clipped to the starting subplot and never move the replay cursor. Toolbar X-axis zoom controls and **Fit page** continue to control X alone. Manual viewport changes remain in place while playback advances; the cursor is hidden outside the viewport and shown when it enters. Explicit seek/navigation or fitting can change the view. Use the toolbar to fit the page rather than double-clicking the plot.
- Hover inside a plot for a neutral dashed crosshair and corresponding sequence and Y-axis coordinate labels. Both populated axes show their own value in overlay mode; in **By unit** layout the vertical line follows the shared sequence while the horizontal line appears only in the hovered subplot. Hovering does not seek or move the orange replay cursor, and the crosshair remains available with sample-value tooltips off.
- Numeric traces break at actual recording discontinuities and missing channel values. Consecutive samples where all selected series are missing are shaded as **No Data**.
- Inspect discontinuity markers for exact boundary samples, elapsed interval, representative cadence and estimated excess interval. Confirmed gaps use a stable Balanced cadence policy, independent of anomaly sensitivity or chart viewport. Irregular cadence alone cannot establish missing observations. A recorded 61-second interval at a representative one-second cadence has an estimated 60-second excess, not 61 seconds of known missing measurements.
- Stepping crosses a gap between actual samples; recorded-time playback waits across elapsed intervals. No virtual samples or interpolated values are invented.
- Collapse **Inspector** for more chart space; expand to restore the active view, anomaly results and filters. **Values**, **Channels**, **Breakpoints**, **Timeline** and **Anomalies** provide inspection context.
- The breakpoint-hit panel retains the recorded hit independently of the cursor. Away from the hit, it shows **Last breakpoint hit**; **Go to hit** returns to that sample and **Bookmark hit** bookmarks it without moving the cursor. Playback reduces the panel to a compact notice. Dismiss the panel with **×** without discarding hit evidence; a new hit reopens it. Replay reset, Stop playback and a new recording clear the previous hit (opening a saved investigation can restore its own hit).
- **What changed before this hit?** compares breakpoint channels and selected channel values with the immediately preceding observation. Right-click a chart sample or current-sample label to inspect, bookmark, copy details or create a breakpoint; keyboard context-menu access is available.
- Go to anomaly zooms to its evidence context. Other navigation retains an already-visible target's viewport and reveals an offscreen target without unnecessarily changing zoom width.
- **Analysis** can compare shared channels with a known-good recording, excluding incompatible value types or unit labels. Timestamp alignment uses elapsed time from each recording's first sample and the nearest reference observation, choosing the earlier on a tie. An optional maximum time difference bounds matches. Event alignment uses the selected event anchors and relative sample positions. The frac reference selector is scoped to the active well; comparison still uses the existing recording analysis engine and displays differences for inspection in the current treatment. This is not simultaneous dual-recording playback, physical waveform synchronization or a cumulative-volume overlay.

See [Recording discontinuities](docs/recording-discontinuities.md) for the chart policy and historical test evidence. That document contains the original chart-feature assessment; the current replay-history behavior and remaining continuity limitations are described above and below.

### Investigations, bookmarks and exports

An investigation saves the context needed to resume your analysis; a bookmark points to one exact observation. A project is optional in General telemetry and in project-free use when no well is active. Within the active frac well, a treatment can have zero or more investigations.

- Start an ad hoc investigation when no well is active, or investigate an archived treatment within a well. Use **Save as investigation**; in the frac workspace with an active well the destination is restricted to that well. Otherwise choose **No project / No well**, an existing project or a new project. Later use **Save investigation**. Save failures do not silently replace the active investigation.
- Project manifests and archives are stored locally under `.metricbreak`. A project investigation reopens from its project archive; a project-free investigation reopens from the workspace recording catalog. Do not remove or move the matching source/archive without a backup.
- Saved investigations store recording identity/checksum, channel configuration, calculated definitions, breakpoints, bookmarks, notes, replay position and chart settings. Saved revisions are independent of unsaved draft edits.
- **Quick bookmark**, **Add with note** and **Bookmark anomaly** capture exact sample sequence and timestamp, selected channels, axis pins and the visible evidence window. Edit title and notes, then navigate using **Previous bookmark** or **Next bookmark**.
- The Stage investigations / Investigations explorer exposes **Analysis**, **Bookmarks**, **Breakpoints**, **Charts** and **Source**. Selecting a saved inactive investigation provides a read-only preview, not a new active replay session. **Source** is a paginated, read-only view of the original sample values. Open an investigation explicitly to edit it.
- When switching recordings or opening investigations, unsaved-change prompts allow save, discard or cancel. Closing the active project ends its session and warns of discarded work.

| Export | What it provides |
| --- | --- |
| Excel | **Audit Summary** first tab with recording identity, verdict, measured KPIs and findings ledger; internal links to a detail worksheet per saved breakpoint hit or bookmark, including exact samples and editable charts. Breakpoint-only exports are supported. |
| HTML report | Printable, standalone executive QA/QC scorecard, treatment KPIs (frac presentation), linked findings ledger, saved hit/replay evidence, charts, key samples, bookmarks, notes and source traceability |
| JSON | Selected saved investigation revision in a versioned document |
| ZIP | Self-contained, editable copy of a saved investigation and its original CSV |

**Share an investigation:** save your work, then open **Stage investigations / Investigations** and choose **Export ZIP** for the active saved investigation (or **Export selected ZIP** on a saved preview). The ZIP contains `investigation.json` and the complete, unmodified `recording.csv`. It includes the last saved revision only; it does not include unsaved edits, other project recordings, revision history, or unbookmarked anomaly suggestions.

To receive a ZIP from another engineer, choose **Import investigation ZIP**, select the file and destination (the active well in the frac workspace, or an available project or **No project / No well** when permitted), then open the imported copy in the investigation tree. No access to the sender’s project or recording path is required. Each import creates new investigation and recording identities; existing investigations are not overwritten. The importer validates the document schema, bounded archive contents, sample count, original CSV SHA-256 and restore compatibility. Both upload and expanded CSV are limited to 512 MiB and the JSON document to 16 MiB; ordinary recording sample/channel limits still apply. Older saved chart layouts that lack channel names must be reopened and saved in the current app before sharing. ZIP files contain the full recording and saved notes, not encrypted or redacted data. Share only as authorized. If a storage write fails after validation, an unreferenced recording may remain in the local catalog; existing investigations are not overwritten.

The Excel scorecard uses the same measurement and verdict rules as the HTML report. Missing or inconclusive measurements remain unavailable, and a bookmark alone is an observation, not an operational exception. Detail sheets retain the saved channel selections; hit evidence also includes the saved rule channels, and a viewport that excludes a bookmark falls back to nearby samples so the marker remains visible.

JSON, HTML and Excel remain evidence exports that do not bundle the original CSV. Keep workspace backups in addition to any exports.

The HTML report starts with an **Executive QA/QC scorecard** and a findings summary linked to the saved evidence. It distinguishes a saved breakpoint hit (review required), bookmark-only observations (verify), and no saved exceptions. It does not run a complete QA/QC or anomaly scan, and absence of a saved exception is not a pass. The findings count is a count of saved entries, not distinct incidents. The only measured exception duration is the saved primary hit's bounded matching interval when one can be established.

In the hydraulic fracturing presentation, the scorecard also reports the full treatment's recorded span, observed peak treating pressure and slurry rate, and recorded clean-fluid/slurry and proppant counter changes. A recognized numeric channel must have a unique canonical name and compatible explicit unit; units are never inferred from a suffix for audit KPIs. Peaks disclose valid-sample coverage, and totals are the last reading minus the first reading of complete, nonnegative, nondecreasing counters with no recording discontinuities. Missing, ambiguous, incompatible or reset counters show **Not available**; rate integration and extrapolation are not performed. Declared well/API/pad metadata is labeled as source metadata rather than verified assignment. The executive section prints before the detailed evidence and may span more than one page for many findings.

Open a downloaded HTML report in your browser and choose **Print → Save as PDF** for a shareable document. It is offline and requires no MetricBreak installation to read. The report uses sample sequence and the saved evidence window, or a bounded context around the primary hit when no window is saved. Numeric charts use independent vertical scales with the same horizontal sequence coordinate; they stop across missing values and recording discontinuities. For a simple numeric inequality breakpoint, the matching-run duration is measured only when both the start and the first non-matching sample are established within continuous evidence. For clipped windows, gaps, missing readings, complex/stateful rules or unsupported conditions, the report does not invent a duration. Key sample rows are bounded and any omitted entries are indicated. Anomaly findings can be included via saved bookmarks and promoted breakpoints; the report does not rerun anomaly scans or infer root cause.

See [Bookmark evidence workflow](docs/bookmark-evidence-workflow.md) and [example investigation](docs/MetricBreak-Example-Investigation.md).

### Well-wide treatment triage and QA/QC

With a well active in Hydraulic fracturing presentation, choose **Well Triage → Well QA/QC**. The **Well Treatment Matrix** lists all treatment recordings already registered in the well.

1. Import treatments through **Treatments → Bulk import treatments** or the matrix’s **Import treatments** action (folder or multi-file, one confirmed mapping from the majority header signature) or single-file **Import treatment** / **Import CSV** when a file needs calculated channels. Files with a different header signature are skipped rather than remapped automatically. After bulk import, **Review in Well QA/QC** returns to this matrix.
2. Open the matrix. Expand **QA/QC rules** to review or edit the rules. The initial rules detect missing rows and duplicate timestamps. Choose **Rule library** to add individual rules or an editable built-in profile without overwriting existing rules. Save a named copy of the current rules for reuse, or load a saved profile after confirming replacement. Review mappings and thresholds before scanning. Existing disabled rules stay off; built-in rules can be reset explicitly. A scan can apply at most 20 enabled rules.
3. Select **Scan well** to process the catalog, one treatment at a time. Progress counts processed recordings (including failed scans). Use **Cancel scan** to stop scheduling more work.
4. Review each treatment's recorded sample count, recorded span, matched rule count, individual matches and first evidence sample when available. Recorded span is not pumping time.
5. Choose **Export QA/QC report** to download the full treatment scorecard and exception-only evidence packet. Filters do not limit the report.
6. Select a matched finding in its treatment row to open the archived recording at the precise evidence sample, on the page containing that sample, with the associated channel selected when available (sample zero when no sample-level location exists). Use replay, breakpoints and bookmarks to investigate and save the evidence. Choose **Back to Well Triage** to return to the matrix.

#### Rule library and reusable profiles

| Category | Purpose |
| --- | --- |
| Data quality | Recording integrity checks: missing rows, duplicate timestamps, frozen rows/channels and missing data. Channel-specific templates may be initially disabled. |
| Hydraulic fracturing | Editable pressure and rate screening rules requiring verified channel mappings and compatible units. Thresholds are illustrative, not certified operating limits. |
| User-defined profiles | Save a named snapshot of the current definitions, thresholds and enabled/disabled states. Load after explicit replacement confirmation, or delete the saved copy without changing active rules. |
| Demonstration profiles | Falcon 61H has 12 checks for treatments 061–069; Mustang Draw has eight checks for the four-well exercise. Use these only with their synthetic datasets, not as field alarm limits. |

Built-in profiles append only missing rules; user-defined profiles replace the active rule set only when confirmed. Saved custom profiles are local to the browser/application origin and reusable across wells on that origin, not files stored with a well or part of an investigation ZIP. Confirm channel compatibility for each well and rescan after editing or loading rules. General telemetry manual triage exposes Data quality and User-defined profiles.

| Matrix status | Interpretation |
| --- | --- |
| Review | At least one rule matched; inspect the evidence and any unevaluated rules |
| No findings | At least one rule was configured; all configured rules returned unmatched |
| Not fully evaluated | No configured rules, or some rules could not be evaluated and none matched |
| Scan failed | An error prevented the treatment scan |
| Not scanned | Pending or not processed, including after cancellation |

**Archive fidelity:** the scan uses each treatment's saved timestamp mapping, canonical channel names, unit conversion and calculated channel configuration, validates the archived CSV's size and SHA-256, and rejects missing metadata or unreadable archives rather than silently reporting success. The same deterministic rule evaluator is reused without creating a replay session for every treatment. A match count uses that rule's existing semantics (for example, samples or duplicate groups), not a verified number of equipment failures.

**Capacity and persistence:** there is no manual batch limit on the archived well catalog scan. Bulk intake accepts up to 100 CSV files per batch and reuses the normal per-file import/replay limits. The UI imports and scans sequentially to bound concurrent recording memory. Results are retained in the active workspace in memory, including on returning from replay if the catalog identity/hash data still match; switching wells or reloading discards the matrix results. Changing the rules requires a rescan. The scan persists bounded per-treatment audit receipts locally for HTML report generation, associated with one scan batch. Reports can include incomplete/cancelled scans when at least one receipt exists; treatments without a receipt are explicitly not evaluated. Full well scan history/reopen and consolidated Excel exports remain planned. The opt-in synthetic [commercial workload benchmark](benchmarks/README.md) measures import, scan, replay and memory behavior for batches of 1–100 treatments. It is not a measured field-data throughput or 40-treatment timing guarantee.

See [Well-wide treatment QA/QC](docs/well-treatment-triage.md).

### Multi-file triage (manual file triage)

The original card-based workflow is available in **Well Triage → Manual file triage** when a frac well is active, on **Well Triage** when Hydraulic fracturing is selected but no well is active, or on **Triage** in General telemetry. It previews and evaluates deterministic rules across up to **100** manually selected CSV recordings, then opens a selected recording for detailed investigation.

1. Choose CSV files; charts are created or updated for each selection. A batch supports up to 100 files, subject to the existing 512 MiB aggregate upload budget per scan. All loaded files are evaluated even when their charts are on other pages.
2. Configure rules in the collapsible **Rules** drawer. Completed rules apply automatically; an incomplete rule prevents applying the updated set.
3. Navigate the eight cards per page using **Previous** and **Next**, or use **Result** to filter the entire batch. Matched files appear first, then files not evaluated, then no-match files. The summary always covers the full batch. Use **Rule details** for individual outcomes, counts, first-hit times and not-applicable reasons.
4. Choose **Export QA/QC report** to download the full saved batch (including filtered-out, off-page and removed cards); rescan when rules change.
5. Open a matching file at its reported first match; select **Back to triage / Back to Well Triage** to return.

| Card status | Interpretation |
| --- | --- |
| Red | At least one rule matched |
| Green | All configured rules ran and none matched |
| Gray | No rules, evaluation error or unavailable evaluation |

Both triage workflows support channel threshold/edge conditions, numeric hold, signed rate-of-change and flatline conditions; missing channel values or timestamp gaps; implied missing rows at confirmed cadence; duplicate timestamps; frozen channels/rows; required/absent channels; sample-count and recording-duration bounds. Manual preview traces retain actual gap and missing-channel boundaries even if this exceeds the nominal downsampling point budget.

Manual triage snapshots, rule results and imported copies persist locally across reloads; manual rule and scan references are scoped per well in the frac workspace. Manual file triage does not reuse saved import mappings or calculated definitions; use the Well QA/QC matrix for exact archived import configurations. The matrix's in-memory results are separate from manual scan manifests.

### Reports workspace

Choose **Reports** below Stage investigations (or Investigations in General telemetry) to generate deliverables without opening a replay or changing the source recording.

- **Well QA/QC Exception Report:** with a well active, run Well Triage first. Reports uses the current workspace's saved scan batch, verifies the treatment catalog against the scan snapshot, and includes every treatment, even when some were not fully evaluated. Editing the rules or channel mappings requires a rescan. Switching wells or reloading still requires a new well scan.
- **Treatment / recording investigation reports:** choose a saved investigation from the active well/project or, with none active, from standalone investigations. The HTML report uses the saved investigation; the Excel audit workbook requires a saved bookmark or breakpoint hit. Unsaved draft changes are not included.
- **Manual batch QA/QC Exception Report:** use the saved manual file scan for the current scope, including all files in the scan rather than only the visible results. Changed rules require a new scan. Manual batch membership is not verified well assignment.

Preview HTML in the workspace or download it directly. The preview displays the existing server-generated, self-contained report in a sandboxed frame; downloading from the preview saves those same bytes. Open the downloaded HTML in a browser to Print / Save as PDF. Existing export actions in Well Triage and investigations remain available. Reports does not create a separate scan history, save investigation drafts or certify equipment health.

#### Multi-treatment QA/QC Exception Report

Open the downloaded HTML offline, then use the browser's **Print / Save as PDF**. The scorecard lists every treatment in scan order, with exception/no-findings/not-fully-evaluated status, applied rule coverage, first match, source SHA-256 and numeric min/max at actual matched samples when available. Only flagged treatments have expanded evidence: up to 61 exact samples per first-match window, up to four chosen channels with independent chart scales, a highlighted sample and nearby sample table. Gaps and missing measurements break traces. For stateful rules these are raw channel readings at the evaluator's hit indices, not derived rate extrema or complete-episode severity. Recording-wide rules may have no sample evidence. Evidence uses the scan-time import and rules; export does not read or rescan the CSVs. Well labels are taken from the current verified catalog; the export rejects changed membership, mixed-batch receipts and different source hashes. No findings under applied rules is not a pass certification. A report can span multiple summary pages; pagination depends on the number and length of findings. Existing scans made before audit capture must be rerun.

**Zero-rule, automatic statistical anomaly ranking across treatments is not implemented**; run anomaly discovery on an opened recording or configure triage rules. Never interpret “No findings” or a green card as proof of healthy equipment.

## Planned development

The single-active-well workspace, bulk treatment intake, and Well Treatment Matrix establish the foundation for full-well post-job QA/QC. Folder import with one reviewed mapping, editable treatment identification and an initial frac QA/QC screening profile are implemented.

| Priority area | Planned work (not implemented in this snapshot) |
| --- | --- |
| Bulk well intake | Treatment-attempt metadata, deliberate duplicate-content review, import recovery and calculated-channel configuration during folder import. |
| Frac-specific QA/QC | Validate configurable screening rules on independently labeled field data; evaluate additional pressure, proppant, additive, blender and supply signatures. Keep demonstration thresholds separate from field settings. |
| Multiwell analysis | Synchronized replay and correlation of recorded pressure signals across wells (for example, investigation of possible well interference); not an automated frac-hit detector. |
| Persistent well results and exports | Consolidated HTML exception reporting implemented; full scan history/reopen, design-vs-actual scorecards and consolidated Excel well reports remain planned. |
| Large recordings | Increase validated recording capacity while preserving full-fidelity replay and bounded memory. |
| Reusable investigations | Apply investigation profiles across compatible recordings; verify vendor-specific templates against representative exports. |
| Engineering analysis | Enhance existing recording comparison with well-scoped visual treatment overlays, linked axes and cursors, and cumulative-volume alignment; add wellbore transit time, automated ISIP, net-pressure analysis and offset-well synchronization. |
| Input expansion | Evaluate historian/logger exports and Parquet, then native WITSML historical data if required by actual users. |
| Evidence and validation | Run the existing synthetic workload harness, calibrate against field data, and measure time-to-evidence comparisons against Excel/Python workflows. |

These are proposed increments, not delivery commitments. See [Well-wide treatment triage](#well-wide-treatment-triage-and-qaqc), [manual file triage](#multi-file-triage-manual-file-triage) and [Beta limits and release validation](#beta-limits-and-release-validation) for the implemented scope.

## Local storage, privacy and session lifecycle

- **Local data:** Windows defaults to the user's LocalApplicationData/MetricBreak directory; `METRICBREAK_DATA_DIR` overrides it. The projects folder is managed through **Settings → Projects / Wells** (Windows default: `C:\metricbreak\workspace`). Use `METRICBREAK_WORKSPACE_DIR` for an explicit initial default. Changing the setting does not move existing projects. Docker uses its persistent volume.
- **Projects and recordings:** source data are immutable in normal analysis. Archived recordings within a well exist independently of saved investigations and are retained to reopen treatments and evidence. Back up both the catalog and any project folders; current schema versions are required and older project schemas are not automatically migrated.
- **Session ownership:** successful recording replacement releases the old runtime session; canceled, failed or superseded candidates are released. Normal section navigation and read-only previews preserve active investigation context. Session closure does not delete saved investigations, recordings or revisions.
- **Browser recovery:** managed browser sessions renew their lease every minute and on tab visibility. Page dismissal attempts best-effort cleanup. The backend checks for abandoned sessions every five minutes, using a default grace period of 168 hours (seven days); `SessionLifecycle__AbandonmentHours=0` disables this sweep. Explicit API clients retain their close-session workflow. This is a crash-recovery fallback, not a memory quota or an unsaved-edit recovery journal.
- **Startup ownership:** the backend exclusively owns its local data directory while running. Do not use separate data directories to edit shared external project folders concurrently.
- **Settings → Appearance:** Show tooltips controls explanatory and chart-hover tooltips. The browser retains the preference.
- **Projects / Wells → actions (three dots) → Delete project / well…:** permanently remove an open project after typing `DELETE`. Deletes only its managed `.metricbreak` directory (saved investigations, revisions, bookmarks and archived recording copies); other files in the project folder, including original CSVs outside that directory, are preserved. The root is removed only if empty. Close or save the active investigation first; deleting its project clears the active workspace context. Reopen a closed project to delete it. This action does not delete the shared recording catalog or other projects.
- **Settings → Delete workspace data:** this is a destructive reset. It can delete open/tracked project directories, MetricBreak projects in the configured projects folder, archived recording copies, saved triage scans, and local application state. Files inside a deleted project folder (including original CSV files) are removed; original files outside those folders are not deleted by reset. Confirm only after backing up important files.

See [session lifecycle and memory validation](docs/session-lifecycle.md) and [development and deployment](docs/development.md). Neither session cleanup nor an OS lease provides a guarantee against all memory growth or data loss.

## Sample data

| Example | Use |
| --- | --- |
| Overview → Try the sample | Built-in three-minute synthetic incident; no CSV file needed |
| [Mustang Draw — 4-well demo](docs/MUSTANG_DRAW_DEMO.md) | Generate and import 48 treatments locally; practice well QA/QC, exact evidence navigation and vendor-review reporting |
| [Stage Forensics](samples/fracturing/walkthroughs/STAGE_FORENSICS.md) | Generate four matched recordings for manual import |
| [Advanced Frac Treatment](samples/fracturing/walkthroughs/ADVANCED_FRAC_TREATMENT.md) | Manual import of a 90-minute treatment with four planted abnormalities |
| [Four-Stage Additive Forensics](samples/fracturing/walkthroughs/FOUR_STAGE_ADDITIVE_FORENSICS.md) | Optional eight-hour manual import |
| [Stage 14 forensics demo](samples/README_FRAC_DEMO.md) | Small checked-in recording and native import preset |
| [Generated fracturing exercise](samples/fracturing/walkthroughs/GENERATED_DEMO.md) | Matched clean/fault recordings and reproducible breakpoint evidence |
| [Calculated-channel guide](docs/calculated-channels.md) | Hydraulic horsepower and stage-based engineering calculations |
| [Falcon 61H — treatments 061–069](samples/well/) | Nine synthetic three-hour treatments with well metadata, recorded stages/events, nominal and intentional abnormal scenarios; use the Demonstration profiles tab |
| [Sample catalog](samples/README.md) | Generate domain demos; checked-in samples and walkthroughs |
| [Generated regression fixtures](tests/fixtures/recordings/README.md) | Small deterministic inputs for automated tests |
| [Deterministic sample generator](tools/MetricBreak.SampleGenerator/README.md) | Generate matched clean/fault recordings, native presets and ground truth offline |

The guided pump-trip sample is included in the Windows application and Docker. Additional scenario files and presets are available in the source repository or can be generated separately. To generate the matched demonstration files, run from a source checkout with the .NET 10 SDK:

```powershell
dotnet run --project tools/MetricBreak.SampleGenerator -- --list
dotnet run --project tools/MetricBreak.SampleGenerator -- --scenario frac-multiple-faults
```

By default, generated recordings, presets and answer keys are stored under `samples/<domain>/`. See the [generator guide](tools/MetricBreak.SampleGenerator/README.md) for output options, reproducibility and all scenarios. Regression fixtures are verified independently of the larger demonstrations.

All examples and demo thresholds are educational fixtures. Results on real customer data must be validated against engineering context; they are not a substitute for a qualified technical assessment.

## Beta limits and release validation

| Limit / behavior | Current implementation |
| --- | --- |
| Imported/replayed CSV | Up to 32,400 samples and 100 channels, including calculated channels |
| Calculated definitions | Up to 16, within the total channel limit |
| Standalone anomaly engine | Up to 100,000 samples × 100 channels; the normal CSV import/replay limit is still 32,400 samples |
| Concurrent full anomaly scans | One per backend |
| Manual file triage | Up to 100 files per batch; eight charts per page; 512 MiB aggregate upload budget per scan |
| Bulk treatment intake | Up to 100 CSV files per batch across existing wells and unassigned recordings; sequential import; normal per-file sample/channel limits |
| Well QA/QC | All registered treatments in the active well; sequential archive scans, per-recording import limits, in-memory matrix with persisted audit receipts |
| Rule limit | Up to 20 **enabled** triage rules per scan; disabled drafts are retained |
| UI anomaly retention | Up to 100 individual findings or 100 episodes; episode grouping processes up to 10,000 eligible findings |
| Hosting | Local Windows package or Docker; no required cloud account, production multi-user service or live telemetry ingestion |
| Native input formats | CSV; no native XLSX, WITSML/XML, LAS, Parquet or proprietary binary telemetry import |
| Saved evidence | Local investigations/revisions, Excel/HTML/JSON evidence exports, portable ZIP import/export |

**Known limitations and pending verification:**

- Statistical detection and ranking are heuristics. Independently labeled field recordings and sustained slow ramps still require validation; the documented synthetic incipient-screenout ramp (ANOM-05) was not reliably detected in previous validation. Use an explicit breakpoint when the behavior is known.
- History-based replay resets at authoritative recording discontinuities. Legacy triage frozen-channel/frozen-row duration rules can still span a recording gap, and mixed stateful/pointwise OR can rearm at a discontinuity. Ordinary coverage elapsed-time statistics can include unobserved intervals. Interpret those outputs cautiously on discontinuous recordings until the corresponding semantics are corrected and regression-tested.
- A 100,000-sample anomaly benchmark is a standalone engine workload, not a supported 100,000-row replay import or a guarantee of sub-1.5-second scans. See the documented [benchmark and calibration results](docs/phase-2.8-anomaly-validation.md) and [normalization report](docs/phase-2.9.2-statistical-normalization.md).
- CSV alias templates are suggestions, not certified vendor import formats. Confirm channel meaning and units; mappings do not infer undeclared units. Manual file triage does not apply saved import mappings; Well QA/QC uses the archived treatment's confirmed mappings and calculated definitions. Bulk intake separates timestamp, channel-mapping and well-destination review into visible sections. It confirms one mapping for files with the same ordered headers and declared units; mismatched headers are skipped. Mapped investigations use schema v4; existing unmapped schema-v3 documents remain supported. Do not downgrade a workspace containing mapped recordings to an older version.
- Treatment identity checks depend on the metadata available to the import form and the configured destination well. Review suggestions and overrides; not all parsed metadata fields flow into the UI. Identical source bytes can still be registered under distinct recording IDs. Automatic orphan cleanup after a process crash and complete concurrent-import guarantees remain unverified.
- Custom rule profiles are stored locally in browser storage, not portable across different browsers, application origins or well archives. Back up/export of user-defined rule profiles is not implemented.
- This beta is intended for engineering evaluation, not production monitoring or control. Clean-machine offline installation and broader field validation remain outstanding. Verify frontend warnings, chart lifecycle, backend memory, session replacement, well switching, archive scan accuracy and cancellation, startup ownership, investigation recovery and usability on the exact distributed build.

### Developer setup

The solution uses .NET 10, ASP.NET Core, React, TypeScript, Vite, MUI and ECharts. CI builds and tests the backend, benchmarks the supported recording, runs frontend lint/unit/build checks, and executes Playwright browser tests.

To run API and client separately, use two terminals from a repository checkout:

```powershell
dotnet run --project src/MetricBreak.Api --launch-profile http
```

```powershell
cd src/MetricBreak.Web
npm ci
npm run dev
```

The development API defaults to `http://localhost:5069`. Vite prints its browser URL (normally `http://localhost:5173`) and forwards `/api` to the configured API. To use a different development API address, launch with `--urls` and set `METRICBREAK_API_URL` before starting Vite. Do not run a packaged server, Docker, and the development server on the same host port or writable workspace.

### Release checks

Run from the repository root:

```powershell
dotnet test MetricBreak.slnx -c Release
dotnet run --project benchmarks/MetricBreak.Benchmarks -c Release
dotnet run --project benchmarks/MetricBreak.Benchmarks -c Release -- --anomaly-scan
dotnet run --project benchmarks/MetricBreak.Benchmarks -c Release -- --anomaly-episodes
dotnet run --project benchmarks/MetricBreak.Benchmarks -c Release -- --session-lifecycle
```

From `src/MetricBreak.Web`:

```powershell
npm ci
npm run lint
npm run test:run
npm run build
npm run e2e:install
npm run e2e
npm run e2e:generated
```

From the repository root, verify the deterministic regression fixtures:

```powershell
node tools/generate-regression-fixtures.mjs
node tools/verify-sample-fixtures.mjs
```

Before distributing the Windows beta, return to the repository root, close the running package safely, and validate the actual launcher:

```powershell
.\Launch-MetricBreak.cmd -BuildOnly
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\packaging\windows\Test-MetricBreakStartup.ps1 -PackageDir .\artifacts\metricbreak-windows
```

To create the versioned self-contained release ZIP and SHA-256 checksum, run `.\Launch-MetricBreak.cmd -ReleaseArchive` from the repository root. The archive is written under `artifacts\releases\0.1.0-beta.15`. Keep the committed product version and release-notes heading consistent with the release tag.

Before release, also exercise the single-active-well, bulk import and well-wide triage browser tests from the web directory: `npx playwright test e2e/single-active-well.spec.ts e2e/bulk-treatment-intake.spec.ts e2e/guided-well-creation.spec.ts e2e/well-triage.spec.ts`. These tests require a built API and the usual Playwright setup. The startup test uses isolated temporary data and loopback ports. It exercises repeated and simultaneous launches, preservation of a live replay session, occupied ports (including misleading HTTP responses), same-data-directory ownership, independent workspaces and crash recovery. After passing these checks:

- [ ] Verify the .NET, frontend and browser suite is green on the exact release revision; repeat browser regression runs.
- [ ] Verify anomaly rankings, discontinuity semantics and benchmark results on representative recordings.
- [ ] Exercise repeated recording replacements, long replay/scan sessions and chart lifecycle memory behavior. During playback of a long recording with enabled breakpoints, verify that the hit-status refresh no longer inserts a progress bar or causes the chart to pulse.
- [ ] Save, reopen, revise and export an investigation; verify backup and restore with original recording checksums. Open the guided pump-trip sample in the packaged beta, verify that replay starts at sequence zero and reaches the first breakpoint at sample 92. Verify that additional synthetic CSVs and presets can still be imported manually. Export a saved investigation ZIP, import it into another project, reopen it, and verify that its recording, cursor, chart layout, rules and bookmarks are restored without changing the original.
- [ ] Open two wells in sequence and verify only the selected well remains active; exercise save/discard/cancel while switching, reopen an independently archived treatment, and verify saved investigations remain isolated by recording identity.
- [ ] Exercise all four rule-library categories. Save and load a named profile in another well, cancel replacement, verify disabled rules are preserved, confirm channel mappings and require a rescan after changes. Delete the saved profile without changing active rules.
- [ ] Zoom ahead of and behind the cursor; play, pause/resume, drag either Y-axis, reach a breakpoint outside the viewport and finish playback. Verify the viewport stays fixed until explicitly navigated or fitted.
- [ ] Import at least ten treatments into a well, scan all of them with known rules, confirm counts and status categories, click a matched rule to navigate to the exact sample, cancel an in-progress scan, and return from replay without losing completed results. Exercise a 40-treatment workload with representative real data to measure performance and memory; verify missing archives and unevaluated rules are not treated as clean. Confirm manual triage scans up to 100 small files, with eight cards per page, whole-batch filtering and summaries, and navigation back from replay.
- [ ] Import a CSV with recognized aliases and declared units; review and apply suggestions, save a mapping, then reopen a second file with the same header signature. Verify converted values, unchanged original CSV bytes, and restoration of the same mapping in an exported and reimported investigation ZIP. Verify an ambiguous header and a missing unit are not silently resolved.
- [ ] Check treatment/well identity conflicts and overrides, registration failure/retry behavior, and tampered archives on the exact build. Run the synthetic workload benchmark per [benchmarks/README.md](benchmarks/README.md) (start with one treatment, then 10 and 40). Do not interpret synthetic results as field-data guarantees.
- [ ] Build the release ZIP, verify its SHA-256 checksum, and open the extracted package on a clean Windows machine with networking disabled and without SDK/Node dependencies.
- [ ] Verify Docker build, healthy services, persistent storage after restart, and port-conflict recovery.
- [ ] Have an external engineer complete the first investigation using the tutorial without developer assistance.

Check the actual version/build in **Settings → About** or `/api/about`. The README documents implemented code and reproducible commands; these checkboxes require actual execution, and do not assert historical tests passed on this revision.

### Structured acceptance testing

The beta evaluation should test complete engineering workflows as well as isolated features: import → identity review → mapping → well scan → finding navigation → replay → breakpoint/bookmark → save/reopen → export. Use independently specified synthetic answer keys, clean recordings with normal transitions, missing/ambiguous metadata, mismatched channels and overlapping abnormalities. Record the exact build, test case, expected and observed outcomes, and defect reference. A synthetic screening result validates software behavior, not a physical diagnosis. No acceptance-test pass or field-data performance is implied until measured on the release build.

## Documentation

| Topic | Reference |
| --- | --- |
| First investigation and workflows | [Customer tutorials](docs/tutorials/README.md) |
| Project direction and intended users | [Product boundaries](docs/PRODUCT.md), [product strategy](docs/product-strategy.md) |
| Hydraulic-fracturing and general presentation | [Engineering domain presentation](docs/domain-presentation.md) |
| Wells and treatment organization | [Single-active-well workspace](docs/single-active-well.md) |
| Well QA/QC and drill-down | [Well-wide treatment QA/QC](docs/well-treatment-triage.md) |
| Historical CSV ingestion | [CSV mapping profiles](docs/csv-mapping-profiles.md) |
| Architecture | [Architecture](docs/architecture.md) |
| Installation, startup and deployment | [Development and deployment](docs/development.md) |
| Statistical detectors and evidence | [Anomaly detection reference](docs/anomaly-profiling.md) |
| Performance and calibration | [Anomaly validation](docs/phase-2.8-anomaly-validation.md), [ranking](docs/phase-2.9-anomaly-ranking-validation.md), [normalization](docs/phase-2.9.2-statistical-normalization.md) |
| Calculated/engineering channels | [Calculated channels](docs/calculated-channels.md) |
| Gap visualization and continuity | [Recording discontinuities](docs/recording-discontinuities.md) |
| Bookmarks and evidence | [Bookmark workflow](docs/bookmark-evidence-workflow.md) |
| Runtime sessions and memory | [Session lifecycle](docs/session-lifecycle.md) |
| Hydraulic-fracturing demos | [Stage Forensics project](samples/fracturing/walkthroughs/STAGE_FORENSICS.md), [Advanced Frac Treatment](samples/fracturing/walkthroughs/ADVANCED_FRAC_TREATMENT.md), [optional eight-hour example](samples/fracturing/walkthroughs/FOUR_STAGE_ADDITIVE_FORENSICS.md), [generated fracturing exercise](samples/fracturing/walkthroughs/GENERATED_DEMO.md) |
| Release notes and third-party notices | [Release notes](RELEASE-NOTES.md), [Third-party notices](docs/THIRD_PARTY_NOTICES.md) |

## Contributing

All contributions must follow [docs/ORIGINATION.md](docs/ORIGINATION.md). Keep the core engine deterministic, industry-agnostic, offline-first and source-data immutable in normal analysis. Pull requests should explain the problem solved, tests performed and any impact on replay or breakpoint semantics. See [contributing instructions](CONTRIBUTING.md) and the [pull-request template](.github/pull_request_template.md).

## License

Licensed under the [Apache License, Version 2.0](LICENSE). See [third-party notices](docs/THIRD_PARTY_NOTICES.md) for bundled dependencies.

Copyright © 2026 OPV Software (subject to confirmation of the legal rights holder).

