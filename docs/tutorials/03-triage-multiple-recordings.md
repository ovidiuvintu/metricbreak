# Tutorial 3: Triage multiple recordings and investigate a match

**Scenario:** A test team has several CSV recordings from similar runs. You want to identify files that meet a pressure condition, investigate one match in detail, and return to the remaining files.

**You need:** A running MetricBreak instance and two or more CSV files (up to 100 per batch, within the 512 MiB upload budget). For the example rule, the files should contain a numeric channel with the same pressure-channel name. Choose a threshold that makes sense for the data and its units.

**Question:** Which recordings contain pressure above the chosen threshold, and what happened around the first match in one of them?

## 1. Scan the files

1. Open **Triage** from the sidebar.
2. Select **Choose CSV files**, choose your files, and wait for the scans and mini charts. The Rules controls appear when CSV files are loaded. You can add files with another selection, up to 100 CSV files in the batch. Only eight charts are displayed at a time. Use **Previous** and **Next** to page through the batch, or **Result** to filter all scanned files. Matches appear first; the summary covers every loaded file. Removing the last chart hides the controls again without deleting the saved rules or changing their switches.
3. With no rules configured, a scan lists metadata; do not interpret a gray outline as a successful test.

## 2. Add a rule

1. Select **Add rule**. In the rules drawer, set **Type** to **Channel condition**.
2. Choose the pressure channel, set the operator to **>**, and enter your threshold. Leave the field to apply the typed value. Use the same channel name and compatible units across recordings.
3. Wait for the completed rule to be applied. An unfinished enabled rule prevents applying the updated rule set. Use the On/Off switch beside any rule to temporarily exclude it without losing its settings; turning it on reapplies it. If the original CSVs are no longer available in the current session, select them again to rescan. With all rules off, the scan is metadata-only.
4. Review the counts and cards:
   - **Red / Matched:** at least one rule matched. Inspect **Rule details** for the relevant rule and first hit.
   - **Green / No match:** all rules were evaluated and none matched. This is not a general health or data-quality certification.
   - **Gray / Not evaluated:** a file or rule could not be evaluated, the file failed, or no rules were configured. Review the reason instead of treating gray as no match.

A missing pressure channel, incompatible data, or other scan problem can prevent evaluation. Resolve the cause and rescan where appropriate. A changed or stale file should be rescanned before relying on its old match; opening a changed file can start without the previous match position.

## 3. Investigate one matched recording

1. Select a red chart. For an unchanged file, the recording opens at its earliest matching sample. Inspect the rule details first if you need to know which rule produced the match.
2. Inspect the relevant channels and the **Values** tab. Step backward to see what happened before the match. The match marks a condition, not a confirmed root cause.
3. Right-click a relevant chart sample or **Current sample** and choose **Bookmark this sample**. On **Investigations**, edit the bookmark or use **Add with note…** to record what you observed.
4. If you want replay navigation for the condition within this recording, add a corresponding breakpoint using **Add breakpoint**. A triage rule and a recording breakpoint are separate controls; verify the breakpoint before using **Find next hit**.
5. If no project is open, create one when prompted before opening the recording. Use **Save investigation** to retain your bookmarks, notes, and changes.

## 4. Return to the other files

1. Use **Back to triage**. If prompted about unsaved investigation work, save it before leaving if you want to keep it.
2. Review the remaining cards and their rule details. Open another recording to investigate it; MetricBreak opens one recording at a time rather than replaying all the files together.
3. Save a separate investigation when another file needs its own evidence. Reopen investigations from their project in **Investigations**.

**You have finished when:** You have distinguished matched, nonmatching, and unevaluated files, and can reopen at least one saved investigation with its bookmark and notes.

**Important:** Triage snapshots can become stale when source files change. Verify the file and rescan before making decisions based on an earlier result.

[Back to tutorials](README.md) | [Project-based investigation](02-project-incident-investigation.md)
