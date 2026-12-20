# Frac Forensic Demo Pack

A repeatable MetricBreak demo for locating three completion-operation signals in seconds.

> This pack uses the repository's synthetic frac job log. It is suitable for a product demo and regression walkthrough, not for operational decisions or equipment diagnosis.

## Recording

- Source: `tests/fixtures/recordings/fracturing/synthetic_frac_job_log_3hr_anomalies.csv`
- Duration: 3 hours
- Samples: 10,788 telemetry rows
- Nominal cadence: 1 second
- Key channels:
  - `Treating_Pressure_psi`
  - `Surface_Proppant_Concentration_ppg`
  - `Slurry_Rate_bpm`
  - `Active_Pump_Count`
- Primary demo window: `2026-11-22T10:22:00Z`–`2026-11-22T10:29:00Z` (incipient screenout)

## Pre-configured breakpoints

The definitions are in `breakpoints.json`. Create them after opening the CSV, or use them as the acceptance checklist for a future import preset.

| Name | Channel | Operator | Threshold | Expected signal |
| --- | --- | --- | ---: | --- |
| Pressure spike / screenout | `Treating_Pressure_psi` | `GreaterThan` | `9500` psi | Finds the high-pressure escalation during the 2.50 ppg stage. |
| Proppant concentration cut | `Surface_Proppant_Concentration_ppg` | `LessThan` | `1.0` ppg | Finds the operator response from 2.50 to 0.50 ppg. |
| Slurry-rate reduction | `Slurry_Rate_bpm` | `LessThan` | `70` bpm | Finds the rate cut from approximately 85 to 60 bpm. |

These are intentionally simple threshold breakpoints so the demo is deterministic and easy to understand. They identify recorded observations; they do not diagnose a screenout.

## Five-minute setup

1. Start MetricBreak and open **Recordings**.
2. Import `tests/fixtures/recordings/fracturing/synthetic_frac_job_log_3hr_anomalies.csv`.
3. Select the three breakpoint channels and open the investigation.
4. Add the three rules from `breakpoints.json` under **Add breakpoint**.
5. Open **Breakpoints**, enable all three rules, and select **Find next hit**.
6. Use **Previous hit** / **Next hit** on each rule to show that the events are exact recorded samples.
7. Bookmark the first pressure hit and save the investigation as `Frac forensic demo`.

For a clean visual, show `Treating_Pressure_psi`, `Surface_Proppant_Concentration_ppg`, and `Slurry_Rate_bpm` together, then zoom the chart around the first hit. Use **Values** to show the exact sample and timestamp.

## 60-second Loom script

| Time | Screen/action | Voiceover |
| --- | --- | --- |
| 0:00–0:07 | Show the imported recording and three channels. | “This is a three-hour frac job. Instead of scanning thousands of spreadsheet rows, I’m looking for three completion signals.” |
| 0:07–0:17 | Open **Breakpoints** and show the three enabled rules. | “The demo is pre-configured with a treating-pressure spike, a proppant concentration cut, and a slurry-rate reduction.” |
| 0:17–0:30 | Select **Find next hit** for pressure; show the cursor and Values. | “MetricBreak jumps directly to the first pressure sample above 9,500 psi, preserving the exact sequence and timestamp.” |
| 0:30–0:42 | Select the proppant and rate rules; use **Next hit** and show the chart cursor. | “The related responses are one click away: proppant drops below 1.0 ppg and slurry rate falls below 70 barrels per minute.” |
| 0:42–0:52 | Show the chart and Values around the same window; add a bookmark. | “The chart ties the signals together, and the bookmark preserves the evidence window for review.” |
| 0:52–1:00 | Show the saved investigation or HTML report action. | “What takes manual filtering and row correlation in Excel is now an exact, repeatable investigation that can be saved and shared.” |

Do not claim a measured Excel benchmark unless one has been recorded separately. The comparison in this script is a workflow demonstration, not a performance study.

## Expected evidence window

The three rules should land in or around the documented screenout window:

- `2026-11-22T10:22:00Z`–`10:29:00Z`
- Sequences approximately `8520`–`8940`
- Pressure rises by approximately 1,320 psi while rate and proppant concentration are reduced.

If a threshold lands outside that window because the sample or breakpoint semantics changed, treat the pack as needing re-validation rather than changing the narration.

## Loom limitation

This repository can provide the data, breakpoint definitions, setup instructions, and narration. It cannot capture or upload a Loom recording. Record the script locally in Loom after starting the application, then attach the resulting URL to the demo or release notes.
