# Stage 14 — Hydraulic fracturing forensics

**Synthetic 22-sample excerpt (21 seconds elapsed) · 1 Hz · 2026-11-22 · 14:00:00–14:00:21 UTC**

Investigate two distinct disturbances in a compressed training scenario: a blender supply problem, followed later by a pressure-rise/rate-decline signature consistent with a potential screenout. This is not an actual job record, a physically calibrated transport model, proof of root cause, or a recommended operating limit. The timestamps, thresholds, bottomhole concentration estimate and event chronology are planted for the demonstration.

## 1. Import the recording

Create or open a project for the exercise. In **Recordings → Import CSV**, choose [frac_stage_14_screenout_cavitation.csv](frac_stage_14_screenout_cavitation.csv). Use the explicit import wizard (not quick-open). Confirm `Timestamp` as the UTC ISO-8601 timestamp column. The file contains 22 samples and eight numeric recorded channels, with no missing rows, duplicate timestamps or missing sensor values.

## 2. Load the presets

On the timestamp confirmation screen, choose **Load forensics preset (optional)** and select [frac_forensics_presets.json](frac_forensics_presets.json). Verify the mapped channel names and units. The preview lists three calculations and four rules; **Continue** imports the recording and creates the enabled breakpoints as part of the new session.

| Calculated channel | Formula |
|---|---|
| `Hydraulic_Horsepower_HHP` | Treating pressure × slurry rate / 40.8 |
| `Pressure_Rate_of_Change_psi_sec` | Signed adjacent-sample pressure change / actual seconds; first sample and discontinuities are missing |
| `Proppant_Delivery_Rate_lb_min` | Slurry rate × 42 × surface concentration |

HHP is an illustrative hydraulic power estimate, not engine/shaft power or actual fleet capacity. The delivery estimate assumes the supplied concentration and volume basis are compatible; it is not a verified proppant mass balance. `Bottomhole_Proppant_ppg` is a **precomputed synthetic input**, not a real-time downhole sensor or an arrival-time calculation.

Select pressure, slurry rate, tub level, suction pressure, surface and bottomhole concentration, and HHP/pressure derivative as needed. Use separate Y axes or stacked plots for different units. Choose **Configure breakpoints → Continue → Debug** to open paused.

The JSON uses native calculation operations and native comparison/stateful options. Portable channel names are resolved to the imported session's channel IDs. The rule names and severity labels are pack/guide metadata; MetricBreak's existing breakpoint list and saved investigations identify the actual rules by expression. This is an import preset, not a general profile-management system. Previously installed versions without preset loading require the matching code update.

## 3. Investigate and bookmark the events

Use the **Breakpoints** inspector's per-rule **Next hit** control, rather than repeatedly stepping through every matching sample. All times below are UTC; sample indices are zero-based.

| Time / sample | Rule or event | Evidence at the sample |
|---|---|---|
| 14:00:00–04 / 0–4 | Slickwater pad | ~80 bpm, 7,380–7,430 psi, zero concentration |
| 14:00:05–09 / 5–9 | Proppant ramp | Surface 0.50→2.00 ppg; lagged bottomhole 0.00→1.25 ppg |
| **14:00:10 / 10** | **Blender Suction Cavitation (Critical)** | Tub 25.7% < 28%, suction 13.4 psi < 15, rate 71.4 bpm < 75. At sample 11, tub/suction reach 19.5%/6.2 psi |
| 14:00:13–15 / 13–15 | Stabilization | Tub > 50%, suction 31.8–32.4 psi, rate ~79.5 bpm |
| 14:00:17 / 17 | Fleet HHP Utilization Alert (Info) | 15,561.76 HHP > 15,500 |
| **14:00:18 / 18** | **Screenout Precursor (Warning)** | Pressure 8,520 psi; derivative +380 psi/s > 250; rate 75.39 bpm, change −2.61 bpm from previous sample; bottomhole 2.95 ppg ≥ 2.5; HHP peaks at **15,743.21** |
| **14:00:20 / 20** | **Over-Pressure Limit Exceeded (Critical)** | Pressure 9,420 psi ≥ 9,200; rate 62.5 bpm |
| 14:00:21 / 21 | Emergency rate cut (planted scenario) | Rate falls to 32.0 bpm; pressure is 8,650 psi |

At 1 Hz, the signed one-sample rate-of-change of slurry rate in bpm/s is numerically the same as its one-sample delta in bpm. The composite uses the native stateful rate condition, not an absolute slurry-rate threshold. Outside this 1 Hz example those quantities are not interchangeable.

Bookmark samples 10, 18 and 20 using **Bookmark hit** (or the chart context menu). Add factual notes and compare the immediate lead-up using **Step backward**. Note that cavitation remains matched at samples 10–12 and HHP at 17–18; the stateful screenout rule fires once at 18 as its combined condition becomes true. **Find next hit** searches every enabled rule, including the earlier HHP alert. The two disturbances are separated by recovery; chronology alone does not establish causation.

Optional statistical cross-check: open **Anomalies**, choose the sensitivity/channel/finding type and **Find anomalies**. The pack records these scan recipes:

- Slurry rate: **Sensitive** (high), `Slurry_Rate_bpm`, **Spike** then **Dropout**.
- Treating pressure: **Balanced** (medium), `Treating_Pressure_psi`, **Step change**.

Run each recipe separately in the existing panel. These are recommendations, not automatically executed or persisted detector settings. With only 22 samples, baseline evidence is limited, and the file has no actual missing data; a rate decrease is not a sensor dropout. Some or all statistical findings may be absent. The deterministic breakpoints are the reliable teaching checkpoints.

## 4. Export the NPT investigation evidence

Save the investigation as **Stage 14 — Cavitation and screenout review**. In **Investigations**, choose the saved investigation and its details; download **HTML report** for the printable engineering narrative/evidence and **Excel** for the bookmark-context workbook. The workbook requires at least one saved bookmark and is not a duplicate of the full HTML narrative.

Record the two distinct suspected failure signatures, recovery and later shutdown, the exact breakpoint conditions, and the evidence still needed for diagnosis (actual pump health/suction records, independent pressure measurements, treatment design, and transport assumptions). This exercise does not establish actual NPT duration or root cause. The JSON and CSV remain local and original CSV bytes are not rewritten.
