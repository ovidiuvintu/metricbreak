# HPLC — matched-reference investigation

This dataset is mathematical training data, not measured chromatograms or a validated instrument model.

1. Generate `hplc-reference` and `hplc-instrument-faults` using the [sample generator](../../../tools/MetricBreak.SampleGenerator/README.md). The CSVs are in this domain's `recordings/` directory; the matching JSON is in `presets/`.
2. Import the faulty recording with the matching forensics preset in the CSV wizard. Select both UV detector traces, column pressure, measured/target flow, solvent B and temperature. Review the two injections and programmed gradient phases in the Timeline inspector.
3. Navigate through the high-pressure, low-flow, temperature and composition breakpoints. Run channel-specific anomaly scans for potential missing values or detector flatlines. Treat normal elution peaks and solvent-gradient transitions as expected signal structures, not automatic faults. Bookmark supporting evidence.
4. Compare against the reference recording from the same programmed schedule, save the investigation and export the HTML report or Excel bookmark-context workbook. For a reproducibility exercise also generate `hplc-repeated-injections` and compare peak timing relative to each injection.

The separate answer keys describe planted faults and expected threshold hits. Withhold them during a blind demonstration.
