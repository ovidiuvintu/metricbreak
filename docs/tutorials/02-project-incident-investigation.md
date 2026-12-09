# Tutorial 2: Investigate an incident in a project

**Scenario:** A test engineer has a CSV from a pump run and wants to save a repeatable investigation with the team’s project work. The example uses a high-pressure condition and two related channels. Replace the illustrative names and threshold with values appropriate to your recording.

**You need:** A running MetricBreak instance and a CSV with a timestamp column and numeric pressure and flow-rate channels. You also need a writable project directory on the machine running the MetricBreak API.

**Question:** What did flow rate do immediately before pressure exceeded the selected limit?

## 1. Create a project

1. Select the project name in the toolbar and choose **New project…**.
2. Enter a **Project Name**, for example `Pump acceptance tests`.
3. Select **Create Project** and confirm the project appears in **Investigations**. The project is created in the projects folder configured under **Settings → Projects**. The path is on the API machine; for Docker, it is inside the API container.

The project is an organizational container; an investigation is the saved work for a recording. You can create several investigations for different questions. Creating a project does not modify the source CSV.

## 2. Import and set up the recording

1. Open **Dashboard**, choose **Open CSV**, and select your recording.
2. Check the **Timestamp column**, **Timestamp format**, and normalized preview if prompted. Select **Continue**.
3. In **Channels**, select the pressure and flow-rate signals. Select **Configure breakpoints**. Alternatively, select **Open investigation** to go directly to the project tree and add breakpoints later.
4. In **Breakpoints**, choose **Add**. Use **Value comparison**, select your pressure channel, choose **>**, and enter a meaningful threshold in the channel's units. For illustration, use `9000` only if that value is appropriate to your data. Select **Create Breakpoint**, then **Continue**.
5. Choose **Run** to go to the first hit, or choose **Debug** to open paused and use **Find next hit** when ready.

**Expected result:** If the recording contains an enabled rule match after the starting position, the hit notice identifies the sample. If it does not, review the channel, units, threshold, and recording range; do not assume there was a fault or that the equipment is safe.

## 3. Compare the hit with earlier samples

1. At the hit, check the pressure and flow-rate traces and the **Values** tab. Select **Bookmark hit**.
2. Choose **Step backward** to inspect the preceding sample. Continue stepping back or use the chart to examine more of the lead-up.
3. At a useful earlier point, right-click the chart or **Current sample**, then choose **Bookmark this sample**. For an explanatory title and annotation, use **Investigations → Add with note…** at the cursor, or edit the bookmark afterward.
4. Give the bookmarks distinct names, such as `Pressure threshold hit` and `Before pressure rise`. Record the observed values and their units, and note any data gaps or uncertainty. Do not write a suspected cause as a confirmed fact.
5. In the **Breakpoints** tab, use the rule's **Previous hit** or **Next hit** controls to compare other matches. A simple `>` rule can match multiple consecutive samples; use an edge condition when your question is specifically about crossing a threshold.

Choose the channels and zoom window you want before bookmarking: the bookmark keeps that chart context. Click a bookmark in the list to return to its sample.

## 4. Save the investigation in the project

1. Choose **Save as investigation** on the recording toolbar.
2. Select `Pump acceptance tests` in **Project**.
3. Enter an **Investigation name**, such as `High-pressure review`, and a description describing the question and what remains uncertain.
4. Select **Save as investigation**. Wait for confirmation.
5. After making further changes, select **Save investigation** again. If you navigate away with unsaved changes, review the save/discard prompt rather than assuming the draft was saved.

You can also select **New project…** in the save dialog if you began investigating before creating the project. Provide a name; the configured projects folder is used automatically.

## 5. Reopen and share

1. Open **Investigations**, expand the project, select the investigation, and choose **Open investigation**. If the project is not open, choose **Open project…** from the toolbar project menu and select it from the projects folder. To find projects in another folder, change the projects folder in Settings.
2. Verify that the recording, breakpoint, bookmarks, and notes are available. Select each bookmark and check the corresponding sample.
3. On **Investigations**, select **HTML report** to download a standalone report with the saved evidence, charts, and notes. Select **Excel** for a workbook charting bookmark windows. Export can prompt you to save a draft or changes first.
4. Review the report before sharing. Send the original recording or other source material separately when the recipient needs independent verification; the report is not a replacement for the source CSV.

**You have finished when:** You can reopen the project investigation and explain the observations using the two bookmarked samples, while distinguishing observed sequence from unproven cause.

[Back to tutorials](README.md) | [Next: triage multiple recordings](03-triage-multiple-recordings.md)
