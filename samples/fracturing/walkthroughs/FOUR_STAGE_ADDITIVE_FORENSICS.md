# Four-Stage Additive Forensics

**Advanced — synthetic educational exercise, not operational data.**

Open **Dashboard → Explore Four-Stage Additive Forensics** to create an independent
project. No external download, generator or cloud account is needed in a build
containing the bundled sample. A numbered project is created if the name already
exists. The existing Pump Trip and Stage Forensics samples are unchanged.

The recording contains 28,800 samples at 1 Hz (08:00–15:59:59 UTC), four two-hour
stages, 25 recorded numeric channels and ten calculated channels. The liquids are
friction reducer, biocide and scale inhibitor; the dry additive is gel polymer,
separate from proppant. Twelve deliberately planted anomalies are annotated on
the timeline.

## Investigation exercise

1. **Find the first hit.** The exercise opens at sample zero with treating and
   wellhead pressure, actual slurry rate and rate target visible. Use **Find next
   hit** (expected first hit: sample 1,560 / 08:26 UTC), then step backward.
2. **Compare chemical delivery.** Show the measured and target additive channels
   as needed in Channels. The installed composite liquid rule and separate dry
   rule evaluate even while their signals are hidden. Review the four stages in
   Timeline, and use individual breakpoint navigation to skip repeated samples.
3. **Check sensor integrity.** Compare independent pressures, inspect the
   temperature flatline and missing suction readings, and run an anomaly scan.
   Statistical suggestions can also flag planned transitions and may miss planted
   faults. The timeline contains explicit event labels for guided learning.
4. **Preserve evidence.** Bookmark significant samples with focused charts and
   notes, save your changes, and export an engineering investigation report
   (HTML) or bookmark-context workbook (Excel).

The ten installed rules include the eight native preset definitions plus the
30-sample exact temperature flatline and a ten-second missing suction-data rule.
The preset's anomaly scan recipes remain guidance, not automatically executed
settings. The calculated clean-volume channel resets at the explicit stage
markers. All engineering formulas and thresholds are demonstration inputs only.

## Completed example

In **Investigations**, open **Completed additive forensics example** to compare
your work with twelve saved bookmarks. Each contains contextual channel choices
and a note describing recorded evidence rather than asserting root cause. The
saved cursor is at the planted wellhead pressure-disagreement event (sample
26,700). The original exercise remains separate.

For a detailed list of planted intervals, rule thresholds and expected first
hits, consult the [answer key](../answer-keys/frac_four_stages_8hr_additives_answer_key.md).
For manual imports, use the [CSV](../../../src/MetricBreak.Web/public/samples/frac_four_stages_8hr_additives.csv)
and [preset](../../../src/MetricBreak.Web/public/samples/frac_four_stages_8hr_additives_presets.json).
The two additional sensor rules must be set manually when importing the CSV
outside the built-in project workflow.
