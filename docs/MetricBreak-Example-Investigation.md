# Example investigation — hydraulic fracturing

Use the current deterministic [fracturing demo walkthrough](../samples/fracturing/walkthroughs/GENERATED_DEMO.md) to create an investigation.

1. Generate the `frac-multiple-faults` recording from the repository root:
   ```powershell
   dotnet run --project tools/MetricBreak.SampleGenerator -- --scenario frac-multiple-faults
   ```
2. Create a project, choose **Import CSV**, and select `samples/fracturing/recordings/frac-multiple-faults.csv`. Use the matching preset from `samples/fracturing/presets/`. Select pressure, rate, pump count and blender/suction channels. Open the debugger.
3. In **Breakpoints**, find the first hits for each of the planted conditions, stepping backward before each event to inspect the lead-up.

| Observation | First sample | UTC (2026-11-22) |
| --- | ---: | --- |
| Blender suction cavitation signature | 2400 | 14:40:00 |
| Simulated pump trip | 3600 | 15:00:00 |
| Screenout-like signature | 7200 | 16:00:00 |
| Illustrative over-pressure threshold | 7240 | 16:00:40 |

4. Bookmark each hit from the replay cursor or hit action. Add an annotation describing the recorded values and the question you want to investigate. Use the **Values** inspector to distinguish measured channels from calculated ones.
5. Save the investigation in the project, reopen it in **Investigations**, and verify the breakpoints, replay location and bookmarks. Generate the engineering investigation report.

These are synthetic recorded patterns, not confirmed equipment diagnoses. The timestamps and rule windows are defined independently in the generated answer key. The [bookmark evidence workflow](bookmark-evidence-workflow.md) explains changing, navigating and preserving annotations.
