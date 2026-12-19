# MetricBreak — Synthetic HPLC investigation exercise

## For the tester

These files represent two simulated 15-minute gradient runs (two injections) with illustrative UV absorbance peaks, pressure and pump-flow telemetry. The first run of the challenge recording is unaffected by injected faults; the second contains several unexpected behaviors. The clean reference uses the same programmed phases and underlying signals, but without injected abnormalities. The data are entirely synthetic and are not a validated analytical method or a physical instrument model.

1. Open the [challenge recording](metricbreak_hplc_instrument_faults.csv) in MetricBreak using **Open CSV**. Select `Timestamp` as the UTC timestamp column if requested. The numeric telemetry is followed by a blank line and a timeline section (`Timestamp,Type,Name,Description`); the timeline includes injections and programmed gradient phases but not the answers.
2. Select UV absorbance at 254 and 280 nm, column pressure, recorded pump flow, and its setpoint. Display channels on separate axes or use the layout grouped by unit.
3. Use the timeline to compare the two injections. Investigate how pressure and flow behave during the gradient, and compare the two UV traces.
4. In the Inspector's **Anomalies** tab, choose **Find anomalies**. Inspect candidate episodes and use the cursor to look at earlier and later samples. You may observe expected chromatographic peaks or gradient changes as statistical anomalies; those are not necessarily faults.
5. Create useful breakpoints to find repeated behavior. Consider thresholds, flatline detection, and missing data/recording gap conditions. Use **Find next hit** and **Step backward** to investigate the lead-up.
6. Bookmark interesting evidence, add notes, save the investigation, and export the engineering HTML report. Print to PDF if desired.
7. Optional: load the [clean reference](metricbreak_hplc_reference.csv) for comparison, or use Triage with the two files and a missing-data or recording-gap rule.

### Questions
- Which recorded behaviors are unexpected relative to the method phase?
- Does the measured pump flow agree with its programmed setpoint?
- Does a disturbance in one detector appear on the other wavelength?
- Is an apparent flat sensor reading the same as proof of a stable physical quantity?
- Can you distinguish a missing channel from missing entire samples?
- What observations support an equipment fault hypothesis, and what would require independent verification?

## File characteristics

| Property | Value |
|---|---|
| Recording span | 30 minutes (two consecutive 15-minute runs) |
| UTC start | 2026-12-18 10:00:00.000 |
| Nominal cadence | 5 Hz (200 ms) |
| Numeric channels | 9 |
| Challenge sample count | 8,980 |
| Clean reference sample count | 9,000 |
| Timeline entries | 16 per file, including two injections |
| Programmed flow | 1.0 mL/min |
| Programmed column temperature | 35 °C |
| Gradient | B 10% to 75%, wash, return, re-equilibration |

A [separate answer key](answer-keys/metricbreak_hplc_answer_key.csv) records the six injected abnormal behaviors, their UTC windows, observed values and possible breakpoint configurations. Keep it private until the tester has completed the exercise. Injection windows are start-inclusive/end-exclusive; a smoothed fault can begin at zero amplitude and its correlated effects may outlast the window. Recorded sequence positions are zero-based and refer to the challenge file, not the nominal 5 Hz grid. Omitted samples have no recorded sequence.

All numeric fields, timestamps, timeline timestamp mappings, composition sums and injected missing samples were checked programmatically after writing the CSV files. MetricBreak's source-format convention was inspected; this exercise has not been executed through the live MetricBreak application. Suggested breakpoint settings are illustrative and are not instrument operating limits. Fault hypotheses are not diagnoses.
