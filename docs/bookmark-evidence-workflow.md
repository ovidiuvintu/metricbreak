# Bookmark workflow and requirement assessment

A bookmark belongs to one investigation and refers to a recording and sample sequence. The enclosing investigation supplies recording identity. Timestamps describe samples, and two samples that share a timestamp can be bookmarked independently. Chart gaps do not create recorded samples. Anomaly discovery finds observations, while breakpoints find occurrences of reusable conditions. Bookmarking preserves a specific observation for later review.

Use the sample context menu, the inspector’s **Quick bookmark** or **Add with note…**, or **Bookmark anomaly** on a finding. The anomaly action reads its exact trigger sample without seeking or rescanning. The breakpoint hit’s bookmark action captures that occurrence. The inspector shows bookmarks in sequence order with a stable secondary key. Previous and next use strict sequence comparisons and stop at the ends. Use the inspector to access individual bookmarks when a sample has several.

An identical sequence, title, and note are treated as the same observation by the debugger and direct create endpoint. Use different titles or notes for distinct observations at the same sample. Repeated investigation saves retain bookmark IDs. The API uses the recording’s timestamp when creating a bookmark. Title and note limits are 200 and 10,000 characters after trimming. Saving publishes the working bookmarks through the existing investigation revision flow. Excel and HTML exports use the saved evidence.

The HTML report includes the primary hit or replay position, a saved rule, independently scaled sequence-aligned charts, a bounded key-sample table with source timeline annotations, bookmark evidence, notes and source identity. It reports a matching-run duration only for a supported simple numeric inequality with a continuous observed start and first non-matching sample; it does not treat a gap or missing reading as recovery. Open the downloaded report in any browser and use Print → Save as PDF. Anomaly bookmarks and promoted rules appear as saved evidence; no anomaly rescan or automatic diagnosis is performed.

## Existing implementation assessment

| Requirements | Baseline | Current implementation and limits |
| --- | --- | --- |
| FR-001–003, FR-005 | Implemented | Recording and sequence identify samples, IDs survive edits, and sample values stay in the recording. |
| FR-004, FR-023, FR-046 | Partial | Saved chart context retains channel selections. Independently addressable anomaly, breakpoint, and channel references are outside the current bookmark schema. |
| FR-006, FR-009, FR-011, FR-013–015, FR-018–020 | Implemented, some actions difficult to discover | Existing contextual actions, list, editor, feedback and deletion are reused. |
| FR-007–008, FR-010, FR-012 | Partial or missing | The note editor captures its sample when opened. The anomaly action opens the shared editor with a contextual title. Identical observations are suppressed. |
| FR-016–017, FR-025 | Partial or missing | The list sorts by sequence and stable ID, shows selection separately from the cursor, and offers previous and next navigation. |
| FR-021–022, FR-024, FR-026–029, FR-031, FR-033–035 | Implemented | Existing seek, viewport reveal, chart lifecycle, and sequence-based markers are reused. |
| FR-030 | Partial | Marker emphasis shows the title or combined count. The inspector shows timestamp, sequence and notes. |
| FR-032 | Partial | Implemented by grouping markers by sequence and keeping each bookmark accessible in the inspector. |
| FR-036–045, FR-047–049 | Implemented | Working changes and existing revisions use the investigation store. Saving can keep an investigation without a project or place it in a project later. |
| FR-050–053 | Implemented in existing exports | Workbook and HTML evidence keep saved notes and sample references. Channel context is represented by the saved chart selection. |
| FR-054–055 | Partial | The server derives timestamps during direct creation and investigation export, validates sequence and enforces text bounds. |
| FR-056–059 | Partial | Source-session checks guard delayed contextual reads. Existing errors and source checks remain in use. Independent multi-client duplicate prevention is limited to the existing persistence model. |

The anomaly action makes one sample-window request. Markers group by visible bookmark sequences. No timing or memory benchmark is claimed for this change.
