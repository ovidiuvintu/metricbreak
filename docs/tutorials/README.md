# MetricBreak customer tutorials

These tutorials show different ways to investigate recorded CSV telemetry, including optional statistical anomaly scans that help surface samples for inspection. Treat scan results as candidates, not diagnoses. Start with the first tutorial if you are new to MetricBreak.

1. [Investigate a sample](01-ad-hoc-investigation.md) - create a project, find a pressure change, and bookmark it.
2. [Investigate an incident in a project](02-project-incident-investigation.md) - organize a real recording, compare a hit with earlier samples, and share the evidence.
3. [Triage multiple recordings](03-triage-multiple-recordings.md) - apply a rule across several files, investigate a match, and return to the remaining results.

## Before you begin

Start MetricBreak and open the address shown by the launcher. These tutorials assume the app is running and accessible in a browser. The [local launch instructions](../../README.md#local-launch-windows) describe the Windows launcher; Docker users can follow the [Docker instructions](../../README.md#local-launch-docker).

A **recording** contains the imported samples. A **breakpoint** is a rule that identifies a sample of interest. A **bookmark** marks a sample and its chart context. An **investigation** saves the recording context, rules, bookmarks, notes, replay position, and chart layout. A **project** is a folder for organizing investigations.

These examples support technical investigation, not automatic diagnosis. A breakpoint match shows that a condition was met; it does not prove what caused it. Thresholds for your own recordings must be chosen for your equipment, units, and question.

## Keeping your work

A CSV can be opened without creating a project first. Bookmarks and other edits can start as a draft. Use **Save as investigation** to keep a new investigation, then **Save investigation** after later edits. Leave **Project** as **No project**, or choose a project when the work should live with that project's recordings. If prompted about unsaved changes while navigating, choose whether to save, discard, or stay. Verify important work by reopening it.

Investigations are stored with the project on the machine running the MetricBreak API. Keep the original CSV as well; the app does not change it. Workspace cleanup can delete locally stored investigations and imported copies, so do not treat them as your only backup.
