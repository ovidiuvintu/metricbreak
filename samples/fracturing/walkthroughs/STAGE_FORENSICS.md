# Stage Forensics — advanced sample project

**About 20–30 minutes · synthetic data · no downloads or external services required.**

Start with **Dashboard → Try the sample** if you are new to MetricBreak. For a larger exercise, choose **Dashboard → Explore Stage Forensics**. This creates a fresh project (with a numeric suffix if necessary) and opens the Stage 14 exercise at sample zero. Existing projects and investigations are not replaced. Wait for all four recordings to be prepared. The project can be reopened normally from Projects and Investigations.

All four recordings share the same three-hour reference schedule, twelve measured channels, UTC timestamps beginning at 14:00 on 2026-11-22, and one-second nominal cadence. The project imports four calculated channels:

- Hydraulic horsepower (illustrative HHP formula).
- Treating-pressure rate of change (psi/s).
- Proppant delivery rate (lb/min).
- Stage slurry volume (bbl, integrated with stage resets and recording continuity).

They are calculations on synthetic signals, not validated equipment models.

## 1. Triage the recordings

In the Stage Forensics project, open **Triage → Add Stage Forensics recordings**. The four generated CSVs are added using the ordinary triage upload flow and existing rules; this does not replace your rule set. If the batch is full, remove unneeded files first; existing file names are skipped rather than replaced. With default missing-row and duplicate-timestamp rules, Stage 16 matches, while Stage 13 does not.

Add a condition rule for `Treating_Pressure_psi >= 9200` to contrast the sustained process event in Stage 14 with the isolated bad pressure reading in Stage 15. Use a missing-data rule on `Suction_Pressure_psi` to find missing readings. Inspect preview charts and open matched files as needed.

| Recording | Recorded samples | Investigation question |
| --- | ---: | --- |
| Stage 13 — Reference treatment | 10,800 | What does normal operation look like? |
| Stage 14 — Process disturbances | 10,800 | Which events are present and what preceded them? |
| Stage 15 — Sensor integrity | 10,800 | Which apparent disturbances might be measurement faults? |
| Stage 16 — Recording integrity | 10,785 | Where are samples missing or timestamps duplicated? |

## 2. Debug the process disturbances

Open **Investigations**, choose **Stage 14 — Investigate process disturbances**, and open it for replay. The initial chart shows treating pressure, slurry rate and bottomhole concentration. Suction pressure and blender level are intentionally not visible.

1. Choose **Find next hit**. At sample 2400, the low blender level, low suction pressure and low slurry rate satisfy a composite rule, despite two of its channels being hidden.
2. Step backward and forward across the hit; inspect the conditions and add the suction and blender channels to the plot. Use **What changed before this hit?** for context. Bookmark the evidence.
3. Use the next-hit control on individual rules to investigate the pump count reduction and subsequent screenout-like signature. A simple pressure-limit rule and a five-second hold rule illustrate an instantaneous versus sustained condition. A disabled absolute pressure-rate rule can be enabled separately to inspect rapid changes.
4. Select calculated channels to inspect horsepower, pressure derivative, proppant delivery and stage volume. Open Timeline to navigate planned proppant phases.
5. Open the Stage 13 reference investigation and compare the same sample positions and timestamps against Stage 14. Use the Triage preview charts for a side-by-side overview. In the reference investigation, optionally enable its disabled timeline-stage rule to navigate a normal planned concentration step.

## 3. Distinguish signal faults from process disturbances

Open **Stage 15 — Investigate sensor integrity**. In Anomalies, run **Find anomalies**. Explore the results by channel and type, inspect their context, and promote one supported suggestion to a breakpoint after reviewing its definition.

A deliberately bad pressure reading can satisfy a generic pressure-limit rule without representing an actual pressure excursion. Compare treating pressure and pump-discharge pressure. The stuck temperature and missing suction readings have dedicated stateful/missing-data rules.

Open **Stage 16 — Investigate recording integrity**. Use the recording-wide missing-data breakpoint and inspect the timestamps at adjacent sequence positions. A gap represents absent samples, not synthetic interpolated measurements. The duplicate row is retained.

Statistical anomaly results can vary with sensitivity and detector behavior: clean planned transitions may be suggested, and not every planted event must appear. Use deterministic rules and the recorded evidence to confirm the events.

## 4. Preserve and report evidence

Bookmark one or more events with your own observations. Save the exercise (or use **Save as investigation** to preserve a separate draft). Open **Stage 14 — Completed example** in Investigations to review five prefilled bookmarks, saved chart context, the recorded pressure-limit breakpoint hit, notes and the HTML engineering investigation report. Use the existing export actions for HTML and other available evidence formats. The completed example is separate from the exercise; modifying either does not overwrite the other.

## Checkpoints (answer key — read after exploring)

| Recording | Sequence | UTC time | Planted evidence |
| --- | ---: | --- | --- |
| Stage 14 | 2400 | 14:40:00 | Low blender level, low suction, oscillating rate |
| Stage 14 | 3600 | 15:00:00 | Pump count drops from 16 to 12 |
| Stage 14 | 7200 | 16:00:00 | High-proppant pressure rise and rate decline |
| Stage 14 | 7240 | 16:00:40 | 9200 psi illustrative limit reached |
| Stage 14 | 7245 | 16:00:45 | Five seconds continuously at/above the illustrative limit |
| Stage 14 | 7320 | 16:02:00 | Rate cut and pressure decrease |
| Stage 15 | 1800 | 14:30:00 | Single corrupt pressure reading |
| Stage 15 | 3000–3119 | 14:50:00–14:51:59 | Stuck wellhead-temperature sensor |
| Stage 15 | 4000–4029 | 15:06:40–15:07:09 | Suction readings missing |
| Stage 16 | 4860 | 15:21:15 | First recorded sample after 15 missing rows; previous sample is 15:20:59 |
| Stage 16 | 6644–6645 | 15:50:59 | Two consecutive recorded rows share a timestamp |

These are deliberately planted mathematical patterns, not field incident evidence, verified root causes, validated operating limits, or actual NPT calculations.

## Implementation and repeatability

The application creates the recordings offline from the same deterministic generator as the CLI. The scenarios are `frac-clean`, `frac-multiple-faults`, `frac-sensor-faults`, and `frac-recording-gaps`. Run the CLI with `--scenario <id>` to produce the equivalent CSV and its ground-truth answer key. The application saves native breakpoint definitions, calculations and investigations through the ordinary APIs, releases temporary replay sessions, and opens the Stage 14 exercise. No large new CSVs are committed. If creation fails partway through, already saved investigations remain available; delete only the partial sample project if you want to retry from scratch.
