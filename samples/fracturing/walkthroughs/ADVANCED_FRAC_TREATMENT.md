# Advanced Frac Treatment

**Synthetic training examples; not operating limits, diagnoses, or a hydraulic simulator.**

Import the [Stage 18 recording](../../../src/MetricBreak.Web/public/samples/frac_stage_18_treatment.csv) and apply its [native preset](../../../src/MetricBreak.Web/public/samples/frac_treatment_presets.json) using the regular CSV import wizard. A matched Stage 17 reference is available for manual import and comparison. Previously created Advanced Frac Treatment projects still reopen normally, but the dashboard no longer creates this exercise or its completed example automatically.

Each recording has 5,400 samples at 1 Hz, 19 recorded numeric channels, four
calculated channels, three liquid additives (friction reducer, biocide, scale
inhibitor) and one dry additive (gel). Timestamps are not interpolated;
each row has its own UTC timestamp. Reference and treatment begin at different
UTC times but use the same elapsed-time schedule.

## Operational timeline

| Elapsed | Type | Milestone |
| --- | --- | --- |
| 00:00 | Event | Rig Up & Pre-Job Safety Meeting |
| 00:02 | Event | Prime Pumps |
| 00:04–00:07 | Stage | Surface Line Pressure Test |
| 00:07 | Event | Bleed Off Test Pressure |
| 00:08 | Event | Equalize & Open Well |
| 00:10 | Event | Treatment Start (Pumps Online) |
| 00:10–00:14 | Stage | Spearhead / Acid |
| 00:12 | Event | Acid at Perfs / Formation Breakdown |
| 00:16 | Event | Rate Established |
| 00:14–00:22 | Stage | Pad |
| 00:22 | Event | Proppant Start / Sand On |
| 00:22–00:34 | Stage | 100 Mesh Proppant Ramp |
| 00:34 | Event | Mid-Stage Diverter Drop |
| 00:34–01:05 | Stage | 40/70 Mesh Main Proppant |
| 01:05 | Event | Sand Off / Start Flush |
| 01:05–01:13 | Stage | Flush |
| 01:13 | Event | Treatment End / Pumps Off |
| 01:13:01 | Event | ISIP (Instantaneous Shut-In Pressure) |
| 01:13–01:28 | Stage | Shut-In & Pressure Fall-Off |
| 01:18, 01:23, 01:28 | Events | 5-, 10-, and 15-min shut-in readings |
| 01:29 | Event | Wellhead Closed / Handover |

The CSV includes units and a trailing native `Timestamp,Type,Name,Description`
annotation section. Stages are represented by consecutive start markers,
including preparation, bleed-off, and post-shut-in intervals. The ISIP event
identifies an illustrative sample rather than an automatically calculated ISIP.

## Investigate

1. Open the imported Stage 18 recording (or the previously saved exercise) and inspect Timeline. Use **Find next hit** and
   step backward to investigate the onset. The rules are preconfigured for the
   four planted abnormalities; the UI displays their native conditions.
2. Open Channels to reveal actual vs target friction reducer, active pump count,
   wellhead pressure, and calculated pressure rate of change as needed.
   Run anomaly detection separately; ordinary planned transitions may also be
   suggested, and automated suggestions do not determine root cause.
3. Bookmark relevant evidence, save your investigation, and export its HTML
   report or Excel bookmark workbook. Compare your findings to the answer key, or to the completed
   example if you previously created that sample project.
4. Optionally import the Stage 17 reference CSV and its preset for the
   recording comparison workflow. If your build includes synchronized replay,
   use **Compare recordings** and select a shared numeric channel, then play or
   scrub the two recordings by elapsed time. Otherwise use the available
   Analysis comparison by elapsed time or compare the saved investigations.

The reference should have no matches for the four illustrative rules. The
[answer key](../answer-keys/frac_treatment_answer_key.md) contains the planted
fault locations; consult it after the exercise.

## Manual import and reproducibility

The [Stage 18 CSV](../../../src/MetricBreak.Web/public/samples/frac_stage_18_treatment.csv),
[Stage 17 CSV](../../../src/MetricBreak.Web/public/samples/frac_stage_17_reference.csv)
and [native import preset](../../../src/MetricBreak.Web/public/samples/frac_treatment_presets.json)
are bundled once in the web public assets. Import either CSV and apply the preset
to configure the calculated channels and four breakpoints. To verify the checked-in
recordings from the repository root, run `node tools/generate-frac-treatment.mjs`;
add `--write` only to regenerate them deliberately.
