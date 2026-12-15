# Synthetic sample recordings

## `synchronized_freeze_demo.csv`

This compact, synthetic telemetry sample is designed to demonstrate anomaly grouping. It contains four numeric channels and 120 one-second observations. Sample numbers are zero-based, with the first data row at sample 0.

- Samples 40–59: all four channels hold steady over the same interval. Anomaly results should group these into one **Possible recording-wide freeze** finding. A real steady process can produce a similar pattern, so this is not proof of a sensor or recording fault.
- Samples 70–74: only `Pressure_psi` is missing; this should remain a channel-specific missing-data finding.
- Samples 85–104: only `Rate_bpm` holds steady; this should remain a channel-specific frozen-signal finding.

The values and timestamps are fabricated for demonstration and are not operational data.
