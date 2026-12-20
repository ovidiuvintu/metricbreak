# Calculated channels

Calculated channels are optional numeric channels, evaluated locally from recorded measurements when a CSV session is created. The original recording, source checksum, timestamps, sample sequence, event markers and stage markers are unchanged. Formula definitions are stored in the local recording catalog and investigation snapshot. They are replayed on reopening; only formula definitions and original recording bytes are persisted, not a rewritten CSV.

## Create a hydraulic-fracturing investigation

1. Generate the `frac-clean` recording from the repository root: `dotnet run --project tools/MetricBreak.SampleGenerator -- --scenario frac-clean`. Select **Import CSV** (or **Import recording**) and choose `samples/fracturing/recordings/frac-clean.csv`. For this manual exercise, do not load the preset; it already defines calculated channels.
2. Confirm its timestamp column and format. Expand **Add calculated channels (optional)**.
3. Choose **Frac: Hydraulic horsepower**. Map `Treating_Pressure_psi` to pressure and `Slurry_Rate_bpm` to rate. Verify the values actually use psi and barrels/minute (bpm).
4. Confirm units and click **Add calculation**. Optionally add rate deviation (actual versus setpoint) or clean/slurry ratio. Each formula is explicit and independently removable before import.
5. Continue. Select the calculated numeric channel in the channel list. It is marked **Calculated**, with its formula in the tooltip.
6. Configure a numeric breakpoint or open the investigation directly. Use the existing replay, reverse navigation, charts, anomaly scan and bookmark tools.
7. Save the investigation. Reopen the saved investigation or catalog recording to reproduce the calculations.

Explicit CSV import is the configuration path. Quick-open/drag-and-drop that skips timestamp confirmation, existing sessions and multi-file triage do not configure new calculations. To change a formula, import the original CSV again with a new definition; this creates a separate catalog recording and never alters past evidence.

## Optional templates

| Template | Explicitly map | Calculation/output |
|---|---|---|
| Hydraulic horsepower | Treating pressure (psi), slurry rate (bbl/min) | Pressure × rate / 40.8, hp |
| Slurry rate deviation | Actual and target rate in bbl/min | Actual − target, bbl/min |
| Clean/slurry rate ratio | Clean and slurry rate in bbl/min | Clean / slurry × 100, % |
| Stage clean fluid volume | Clean rate in bbl/min | Trapezoidal rate integral / 60, bbl |
| Stage slurry volume | Slurry rate in bbl/min | Trapezoidal rate integral / 60, bbl |
| Stage proppant mass | Measured proppant mass rate in lb/min | Trapezoidal mass-rate integral / 60, lb |

These are optional engineering estimates, not measured channels or operational control recommendations. Templates do not infer downhole pressure, ISIP, arrival delay, formation response, design targets, or proppant mass from concentration. Only use explicitly validated inputs. Stage totals need actual stage-start markers; each marker starts a new total, with no estimate before the first marker. Do not substitute cumulative counters for instantaneous rates.

## Formula contract and data quality

- Version 1 supports `Add`, `Subtract`, `Multiply`, `Divide`, `Integrate`, `RateOfChange`. Custom calculations use recorded numeric channel names, with a finite nonzero scale and an explicitly entered output unit. No arbitrary code or expression evaluation.
- Add/subtract/multiply/divide use values at the same recorded sequence. Missing or nonfinite input, zero denominator or nonfinite result yields a missing derived value, never an invented zero.
- Integration uses the actual timestamp difference in seconds and trapezoidal interpolation over a valid interval. A duplicate timestamp adds zero area. A backward timestamp, invalid input, or interval larger than the configured maximum invalidates the cumulative total until the next reset (or end of recording for recording-wide totals). Defaults in the stage templates are five seconds; adjust for the verified cadence. No gap bridging. At stage boundaries integration starts from zero when the first mapped value is valid.
- Rate of change uses the signed difference between adjacent recorded values divided by actual elapsed seconds, times the scale. The first sample, a missing/nonfinite input, nonpositive interval, detected discontinuity or interval beyond the configured maximum yields a missing value. It resumes on the next valid pair; no stage reset or interpolation.
- Up to 16 formulas, within the existing 100-channel and 32,400-sample total limits; no derived-to-derived dependencies. Only new numeric columns are precomputed. The reader overlays them on immutable recorded samples in original order. IDs are stable for the same recording ID and formula. Frozen-row detection uses measured channels only.
- Anomalies on derived channels are mathematical observations; multiple related findings do not independently confirm a physical cause.

## API

The existing multipart `POST /api/sessions` optionally accepts a `calculatedChannels` JSON array. Existing clients omit it. For example:

```json
[{"version":1,"name":"Hydraulic horsepower","unit":"hp","operation":"Multiply","leftChannel":"Treating_Pressure_psi","rightChannel":"Slurry_Rate_bpm","scale":0.024509803921568627}]
```

For `Integrate` and `RateOfChange`, omit `rightChannel`; supply a positive `maximumIntervalSeconds`. Only integration accepts `resetAtStage:true`. Invalid definitions fail the import before archive/catalog registration. `GET /api/sessions/{id}/channels` returns optional `calculation` metadata on derived channels. The existing investigation schema accepts an optional `recording.calculatedChannels` field; older documents without it continue to use recorded channels. For derived investigation evidence exports, the catalog must contain the matching recording and formulas: unrelated copies with the same raw bytes must not silently substitute different calculations.

## Import preset example

The [Stage 14 forensics walkthrough](../samples/README_FRAC_DEMO.md) includes a versioned JSON preset that can be loaded during explicit CSV import. It maps portable channel names to the imported session and creates the specified numeric and composite breakpoints using the existing API. Preset rule labels and anomaly scan recipes are informational; the saved investigation retains the native calculated-channel and breakpoint definitions.
