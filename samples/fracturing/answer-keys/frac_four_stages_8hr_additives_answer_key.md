# Four-stage synthetic fracturing investigation — answer key

**Training data only.** Artificial telemetry and demonstration thresholds are not equipment operating limits, a real job record, or a validated hydraulic/chemical model. No inference of actual failure mechanism is warranted.

## Recording

- 28,800 samples at 1 Hz; 25 recorded numeric channels and 10 derived channels in the optional preset.
- UTC grid: 2026-12-20T08:00:00.000Z through 2026-12-20T15:59:59.000Z inclusive. Eight hours of nominal sampling; 28,799 seconds between first and last sample.
- Four synthetic stages (13, 14, 15, 16), exactly two hours each including planned transition time.
- A bracketed units row follows the header. One blank row separates telemetry from annotations using the native Timestamp,Type,Name,Description layout.
- Four Stage markers and 57 Event markers. Programmed phases are events, so stage-integrated volume resets only at stage starts.
- No missing timestamp rows, duplicates or gaps. The 45 blank suction-pressure cells are the only missing sensor values.
- Three liquids: friction reducer, biocide and scale inhibitor (measured vs target gpt plus estimated gal/min). One dry additive: dry gel polymer (measured vs target lb/min), distinct from proppant.
- The dose schedules, fixed 180-second proppant lag and hydraulic relationships are fictional training inputs, not design guidance.
- CSV SHA-256: da07b15a8e078f2192ddec0240a02dd0096ac3fef0233a4bf61e1f7897fb8645

## Twelve planted anomalies

Times are UTC on December 20, 2026. Windows use inclusive start and exclusive end. Sample indices are zero-based. CSV timeline labels explicitly identify the episodes for guided investigations.

| ID | Stage | Start UTC | End UTC (exclusive) | Samples | Planted anomaly | First preset hit UTC / index |
|---|---:|---|---|---:|---|---|
| ANOM-01 | 13 | 08:26:00 | 08:27:15 | 75 | Pump trip | 08:26:00 / 1,560 |
| ANOM-02 | 13 | 08:45:00 | 08:46:30 | 90 | Friction reducer loss of prime | 08:45:00 / 2,700 |
| ANOM-03 | 13 | 09:20:00 | 09:20:03 | 3 | Treating pressure signal spike | 09:20:00 / 4,800 |
| ANOM-04 | 14 | 10:22:00 | 10:23:15 | 75 | Biocide delivery interruption | 10:22:00 / 8,520 |
| ANOM-05 | 14 | 10:48:00 | 10:49:00 | 60 | Blender suction cavitation signature | 10:48:00 / 10,080 |
| ANOM-06 | 14 | 11:22:00 | 11:24:30 | 150 | Temperature transducer freeze | Manual flatline / auto-scan |
| ANOM-07 | 15 | 12:28:00 | 12:30:00 | 120 | Scale inhibitor overfeed | 12:28:00 / 16,080 |
| ANOM-08 | 15 | 12:54:00 | 12:55:45 | 105 | Dry additive feeder underdelivery | 12:54:00 / 17,640 |
| ANOM-09 | 15 | 13:30:00 | 13:33:00 | 180 | Screenout-like pressure ramp and rate decline | 13:30:43 / 19,843 |
| ANOM-10 | 16 | 14:25:00 | 14:25:45 | 45 | Suction pressure sensor dropout | Manual missing-data / auto-scan |
| ANOM-11 | 16 | 14:50:00 | 14:51:10 | 70 | Proppant overfeed | 14:50:00 / 24,600 |
| ANOM-12 | 16 | 15:25:00 | 15:28:20 | 200 | Wellhead pressure sensor bias step | 15:25:00 / 26,700 |

## Import and investigation

In the original beta.9 built-in Four-Stage Additive Forensics project, the eight preset rules and the two native sensor-integrity rules below are already installed. The following instructions are for manual imports.

1. Create/open a project, choose **Recordings → Import CSV**, and select the supplied CSV. Confirm Timestamp (UTC).
2. At timestamp confirmation, choose **Load forensics preset (optional)** and select the matching JSON. Preview ten calculations and eight breakpoints.
3. Select appropriate channels, use stacked charts or separate Y axes, and open Debug. Hidden-channel rules still evaluate. Use **Find next hit** or individual rule navigation. Bookmark the first meaningful hit for each episode.
4. For ANOM-06 and ANOM-10 use **Anomalies → Find anomalies** (channel-specific Flatline and Dropout scans), or create manual flatline/missing-data rules. Those condition kinds are not supported by the current portable preset schema. Scan recipes are guidance, not automatically executed settings. Use the following two manual rules to cover the remaining episodes.
5. Compare actual vs target additive measurements and independent gauges; review lead-up and recovery. Save the investigation, then export the HTML report or bookmark-context Excel workbook.

## Optional manual breakpoints

| Episode | Settings | Expected first trigger |
|---|---|---|
| ANOM-06 | Value comparison → Wellhead_Temp_F → Frozen signal; Tolerance = 0; Min Window Samples = 30; no extra hold | 11:22:29 UTC / sample 12,149 |
| ANOM-10 | Missing data → Suction_Pressure_psi empty; Longer than (seconds) = 10 | 14:25:10 UTC / sample 23,110 |

These expected trigger times follow the supplied source code’s window length and strict elapsed-gap comparison; they were not executed in the application.

## Expected deterministic breakpoint matching intervals

The following results were computed from the serialized CSV values using the preset pointwise conditions. Ranges are inclusive. Statistical anomaly detector results are not asserted; normal stage transitions can produce suggestions and planted anomalies may be missed. MetricBreak’s native TypeScript preset parser and channel binder were executed successfully. The .NET application itself was not run in this environment. All eight preset rules matched only the ten intended episodes in the independent full-recording evaluation.

### Pump trip (Critical)

Active_Pump_Count < 12 AND Slurry_Rate_Target_bpm >= 70 AND Slurry_Rate_bpm < 72

- 08:26:00–08:26:57 UTC (samples 1,560–1,617; 58 matching samples).

### Liquid additive delivery deviation (Warning)

Friction_Reducer_Delivery_Ratio < 0.5 OR Biocide_Delivery_Ratio < 0.5 OR Scale_Inhibitor_Delivery_Ratio > 1.5

- 08:45:00–08:46:29 UTC (samples 2,700–2,789; 90 matching samples).
- 10:22:00–10:23:14 UTC (samples 8,520–8,594; 75 matching samples).
- 12:28:00–12:29:59 UTC (samples 16,080–16,199; 120 matching samples).

### Extreme treating pressure reading (Warning)

Treating_Pressure_psi > 10200

- 09:20:00–09:20:02 UTC (samples 4,800–4,802; 3 matching samples).

### Blender suction cavitation (Critical)

Blender_Tub_Level_pct < 28 AND Suction_Pressure_psi < 15 AND Slurry_Rate_bpm < 75

- 10:48:00–10:48:59 UTC (samples 10,080–10,139; 60 matching samples).

### Dry additive underfeed (Warning)

Dry_Additive_Delivery_Ratio < 0.5

- 12:54:00–12:55:44 UTC (samples 17,640–17,744; 105 matching samples).

### Screenout-like pressure and rate (Critical)

Treating_Pressure_psi >= 8800 AND Slurry_Rate_bpm < 72 AND Bottomhole_Proppant_ppg >= 2.5

- 13:30:43–13:32:26 UTC (samples 19,843–19,946; 104 matching samples).

### Proppant overfeed (Warning)

Proppant_Deviation_ppg > 0.8

- 14:50:00–14:51:09 UTC (samples 24,600–24,669; 70 matching samples).

### Wellhead pressure disagreement (Warning)

Wellhead_minus_Treating_psi > 250

- 15:25:00–15:28:19 UTC (samples 26,700–26,899; 200 matching samples).

## Reading the evidence

- The pressure spike changes treating pressure only; independent gauges provide a cross-check.
- The screenout-like episode is synthetic rather than a verified diagnosis. Its breakpoint matches once the pressure and rate thresholds overlap, not necessarily at onset.
- Liquid delivery ratios compare reported dose with the programmed target. At zero target, the ratio is undefined rather than a delivery failure.
- Stage clean volume integrates the fictional clean-rate channel by trapezoids; HHP and proppant delivery are illustrative estimates.
- The temperature and suction faults isolate one sensor while preserving the time grid. Normal ramps and shutdowns are not planted anomalies.
