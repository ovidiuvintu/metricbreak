# Fracturing — matched-reference investigation

This is an illustrative training scenario, not real operating data or a validated diagnosis.

1. Generate `frac-clean` and `frac-multiple-faults` using the [sample generator](../../../tools/MetricBreak.SampleGenerator/README.md). The CSVs are in this domain's `recordings/` directory, with matching JSON files in `presets/`.
2. Import the faulty CSV using **Import CSV**. At timestamp confirmation choose **Load forensics preset (optional)** and select its JSON. Select treating pressure, slurry rate, active pump count, bottomhole concentration, tub level, suction pressure and HHP. Use stacked charts or separate axes for incompatible units.
3. Open Debug with the four process rules and extreme-reading rule enabled. Use **Find next hit** or a specific rule's next-hit control. Investigate the lead-up and recovery for each distinct disturbance. Bookmark the first meaningful hit for each episode. Statistical scans are optional; normal transitions may also be suggested.
4. Compare the corresponding clean recording, which shares the same planned schedule and baseline noise outside each injected episode. Save the investigation and export its HTML report or bookmark-context Excel workbook. Describe observations and further evidence needed; do not infer actual failure mechanism from this synthetic record.

Presenter: keep the answer key in `answer-keys/frac-multiple-faults.truth.json` separate when giving independent exercises. The planned scenario begins at 14:00 UTC. Use the answer key after the investigation to review expected first matches and distinguish matching runs from individual hits.
