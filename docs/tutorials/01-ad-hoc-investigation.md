# Tutorial 1: Investigate a sample without a project

**Scenario:** You want to examine a one-off recording without first creating a project. You will find a pressure change, bookmark the hit, and save your work so you can return to it later.

**You need:** A running MetricBreak instance. The built-in sample is included, so you do not need your own CSV or a project.

**Question:** At what sample does pressure first exceed 150, and what was the pressure immediately before it?

## 1. Open the sample

1. On **Dashboard**, select **Try the sample**. The sample opens in **Recordings**, with an on-screen guide.
2. In the **Channels** tab, check that **Pressure** and **Rate** are selected for the chart.
3. In the **Breakpoints** tab, check for **Pressure > 150**. The sample normally creates this breakpoint for you. If it is absent, choose **Add**, select **Value comparison**, choose **Pressure**, set the operator to **>** and the threshold to **150**, then select **Create Breakpoint**.
4. Select **Find next hit**. With the breakpoint enabled, replay jumps to the first match.

**Expected result:** The run stops at sample sequence **15**. Pressure changes from 100 at sequence 14 to 200 at sequence 15; Rate remains 10. Sequences are zero-based. This is sample data, so 150 is a tutorial threshold, not an operating limit.

## 2. Capture the hit and inspect the lead-up

1. On the breakpoint-hit notice, select **Bookmark hit**. You can bookmark before you name or save an investigation.
2. Select **Step backward** in the replay controls. In the **Values** tab, inspect Pressure and Rate at sequence 14.
3. Return to the hit using the breakpoint's **Next hit** control in the **Breakpoints** tab, or step forward one sample. Check that the cursor is back at sequence 15.
4. To mark another point, move the cursor to it and right-click the chart or the **Current sample** label, then choose **Bookmark this sample**. You can also use **Quick bookmark** on the **Investigations** page.
5. In **Investigations**, use the bookmark's edit control to add a useful title or annotation. For a new annotated bookmark at the current cursor, choose **Add with note…**, enter a title and annotation, and select **Save**.

For example, annotate the hit: `Pressure changed from 100 to 200; Rate remained at 10.` This states what you observed without assuming a cause. Zoom and channel choices at the time you bookmark help preserve the context for later review and Excel export.

## 3. Save without a project

1. Choose **Save as investigation** on the recording toolbar.
2. In the save dialog, leave **Project** set to **No project**.
3. Enter an **Investigation name**, such as `First pressure investigation`, and optionally add a description.
4. Select **Save as investigation** and wait for confirmation.

The project-free investigation is stored in the local workspace. It is not automatically a project, but it can still be reopened and shared. If you change bookmarks, notes, breakpoints, the cursor, or the chart afterward, use **Save investigation** to retain the updated work.

## 4. Reopen and verify

1. Open **Investigations** from the sidebar and select the saved investigation under **Workspace — no project**.
2. Review the saved preview, then select **Open investigation**. If prompted about unsaved work in the current recording, choose the appropriate save, discard, or cancel option.
3. Return to **Investigations**, select **Current investigation / draft**, and select the saved bookmark to verify the replay cursor returns to the marked sample. Check the breakpoint and annotation too.

**You have finished when:** You can reopen the investigation and use the bookmark to return to the pressure change.

**If there is no hit:** Check that the Pressure breakpoint is enabled and uses `> 150`. A general recording may never meet your threshold; a lack of a hit does not by itself mean the recording is healthy.

[Back to tutorials](README.md) | [Next: project-based investigation](02-project-incident-investigation.md)
