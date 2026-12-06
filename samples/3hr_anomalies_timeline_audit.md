# Anomaly Audit & Timeline Reference: 3-Hour Synthetic Frac Job Log

**Target File:** `synthetic_frac_job_log_3hr_anomalies.csv` (inside `synthetic_frac_job_log_3hr_anomalies.zip`)  
**Time Span:** `2026-11-22T08:00:00Z` to `2026-11-22T10:59:59Z` (3 hours / 10,800 nominal 1-second intervals)  
**Actual Telemetry Rows:** `10,788` rows (Spreadsheet Rows `2` through `10,789`; `12` consecutive rows omitted during Anomaly #6)  
**Stage & Event Footer Location:** Blank row at Row `10,790`; table header at Row `10,791`; `25` milestone rows at Rows `10,792` through `10,816`.

---

## 1. Timeline Summary Table

| ID | Anomaly Name | Category | UTC Timestamp Window | Job Elapsed Time | CSV Row Range (1-Indexed) | Duration / Count | Primary Affected Channels |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Wellhead Pressure Flatline** | Sensor Fault (Stuck Gauge) | `08:42:00Z` – `08:44:29Z` | `00:42:00` – `00:44:29` | Rows `2,522` – `2,671` | `150 s` (150 rows) | `Wellhead_Pressure_psi` |
| **2** | **Multi-Pump Trip** | Equipment / Hydraulic Fault | `09:05:00Z` – `09:09:00Z` | `01:05:00` – `01:09:00` | Rows `3,902` – `4,142` | `241 s` (241 rows) | `Active_Pump_Count`, `Slurry_Rate_bpm`, `Clean_Rate_bpm`, `Treating_Pressure_psi`, `Hydraulic_Horsepower_hhp` |
| **3** | **Surface Sensor Dropout** | Data Ingestion (Null Cells) | `09:32:00Z` – `09:32:29Z` | `01:32:00` – `01:32:29` | Rows `5,522` – `5,551` | `30 s` (30 rows) | `Treating_Pressure_psi`, `Blender_Tub_Level_pct` |
| **4** | **Dry Gel Hopper Bridge** | Chemical / Fluid Rheology Fault | `09:58:00Z` – `09:59:29Z` | `01:58:00` – `01:59:29` | Rows `7,082` – `7,171` | `90 s` (90 rows) | `Dry_Gelling_Agent_Rate_lb_min`, `Dry_Gelling_Agent_Concentration_ppt`, `Apparent_Viscosity_cP` |
| **5** | **Incipient Screenout** | Downhole / Formation Event | `10:22:00Z` – `10:29:00Z` | `02:22:00` – `02:29:00` | Rows `8,522` – `8,942` | `421 s` (421 rows) | `Treating_Pressure_psi`, `Bottomhole_Pressure_psi`, `Surface_Proppant_Concentration_ppg`, `Slurry_Rate_bpm` |
| **6** | **DAQ Buffer Drop** | Data Ingestion (Missing Rows) | `10:36:10Z` – `10:36:21Z` | `02:36:10` – `02:36:21` | Between Rows `9,371` & `9,372` | `12 s` (12 omitted rows) | All columns (`Timestamp` jump of `13 s`) |

---

## 2. Row-Indexing Formula

Because telemetry is sampled at **1 Hz** starting at `2026-11-22T08:00:00Z` on Spreadsheet Row `2` (immediately below the header on Row `1`):

* **Before the DAQ Buffer Drop (`08:00:00Z` – `10:36:09Z`):**
  $$	ext{CSV Row} = (T - 	ext{08:00:00Z})_{	ext{seconds}} + 2$$
* **After the DAQ Buffer Drop (`10:36:22Z` – `10:59:59Z`):**
  $$	ext{CSV Row} = (T - 	ext{08:00:00Z})_{	ext{seconds}} + 2 - 12 = (T - 	ext{08:00:00Z})_{	ext{seconds}} - 10$$

---

## 3. Detailed Anomaly Descriptions & Detection Signatures

### Anomaly 1: Wellhead Pressure Sensor Flatline
* **Timeline Location:** `2026-11-22T08:42:00Z` through `2026-11-22T08:44:29Z` (`00:42:00` to `00:44:29` elapsed; **Rows `2,522`–`2,671`**)
* **Operational Stage Context:** Occurring mid-way through the `0.50 ppg Proppant` stage while main pumping is steady at `85.0 bpm`.
* **Description:** The wellhead pressure transducer freezes at an exact constant reading (`~8,092.45 psi`) for **150 consecutive seconds** due to a stuck transmitter buffer, then resumes normal live tracking at `08:44:30Z`.
* **How to Identify (Observations & Calculations):**
  * **Zero Rolling Variance:** First-order difference $\Delta P_{	ext{wh}}(t) = P_{	ext{wh}}(t) - P_{	ext{wh}}(t-1) = 0.00	ext{ psi}$ across all 150 samples ($\sigma = 0$).
  * **Cross-Channel Divergence:** `Treating_Pressure_psi` and `Bottomhole_Pressure_psi` continue exhibiting normal AR(1) micro-fluctuations (`±1.8 psi`) over the exact same window, confirming the flatline is a sensor artifact rather than true constant pressure.

---

### Anomaly 2: Multi-Pump Trip
* **Timeline Location:** `2026-11-22T09:05:00Z` through `2026-11-22T09:09:00Z` (`01:05:00` to `01:09:00` elapsed; **Rows `3,902`–`4,142`**)
* **Operational Stage Context:** Occurring during the `1.00 ppg Proppant` stage (also logged in the footer table at `09:05:00Z` and `09:09:00Z`).
* **Description:** Three high-pressure frac pumps trip offline simultaneously, dropping `Active_Pump_Count` from `16` to `13`. Total `Slurry_Rate_bpm` falls from `85.0 bpm` down to `66.0 bpm` over 30 seconds, holds at reduced rate while standby units are brought online, and ramps back to `85.0 bpm` by `09:09:00Z`.
* **How to Identify (Observations & Calculations):**
  * **Discrete Equipment Drop:** `Active_Pump_Count` steps down from `16` to `13` (`-18.75%` capacity).
  * **Frictional Pressure Loss:** Reduced pipe friction causes `Treating_Pressure_psi` to drop by `~620 psi` (from `~8,415 psi` down to `~7,795 psi`) while `Bottomhole_Pressure_psi` experiences a smaller drop (`~140 psi`) because hydrostatic head remains intact.
  * **Hydraulic Horsepower Drop:** Calculated $	ext{HHP} = rac{P_{	ext{treating}} 	imes Q_{	ext{slurry}}}{40.8}$ drops from `~17,530 HHP` down to `~12,610 HHP` (`-28.1%`).

---

### Anomaly 3: Surface Sensor Dropout (Missing / Null Cell Values)
* **Timeline Location:** `2026-11-22T09:32:00Z` through `2026-11-22T09:32:29Z` (`01:32:00` to `01:32:29` elapsed; **Rows `5,522`–`5,551`**)
* **Operational Stage Context:** Occurring during the `1.50 ppg Proppant` stage while pumps are running steadily at `85.0 bpm`.
* **Description:** A 30-second serial telemetry drop leaves empty/null cells (`""`) in `Treating_Pressure_psi` and `Blender_Tub_Level_pct` while timestamps and all remaining 36 channels continue recording normally.
* **How to Identify (Observations & Calculations):**
  * **Null Check:** `isna()` / empty-string check flags exactly **30 consecutive rows** in `Treating_Pressure_psi` and `Blender_Tub_Level_pct`.
  * **Continuity Verification:** `Wellhead_Pressure_psi`, `Hydraulic_Horsepower_hhp`, and `Slurry_Rate_bpm` remain continuous and non-null throughout `09:32:00Z`–`09:32:29Z`, proving pumping did not stop.

---

### Anomaly 4: Dry Gel Hopper Bridge
* **Timeline Location:** `2026-11-22T09:58:00Z` through `2026-11-22T09:59:29Z` (`01:58:00` to `01:59:29` elapsed; **Rows `7,082`–`7,171`**)
* **Operational Stage Context:** Occurring during the `2.00 ppg Proppant` stage.
* **Description:** Powder bridging inside the dry gel hopper starves the auger feeder for **90 seconds**, dropping `Dry_Gelling_Agent_Rate_lb_min` and `Dry_Gelling_Agent_Concentration_ppt` to `0.00` before vibration clears the bridge at `09:59:30Z`.
* **How to Identify (Observations & Calculations):**
  * **Zero Chemical Feed While Pumping:** `Dry_Gelling_Agent_Rate_lb_min == 0.00` while `Clean_Rate_bpm > 77 bpm` and cumulative `Dry_Gelling_Agent_Weight_lb` remains completely flat (`ΔWeight = 0.00 lb`) for 90 seconds.
  * **Downstream Rheology Decay:** With gelling agent absent, `Apparent_Viscosity_cP` decays exponentially from `~27.0 cP` down to `~4.8 cP` (near slickwater baseline) before recovering once polymer hydration resumes.

---

### Anomaly 5: Incipient Screenout
* **Timeline Location:** `2026-11-22T10:22:00Z` through `2026-11-22T10:29:00Z` (`02:22:00` to `02:29:00` elapsed; **Rows `8,522`–`8,942`**)
* **Operational Stage Context:** Occurring during the `2.50 ppg Proppant` peak concentration stage (also logged in the footer table at `10:22:00Z` and `10:29:00Z`).
* **Description:** Proppant bridging near the perforations restricts fracture intake, driving a rapid `+1,320 psi` escalation in `Treating_Pressure_psi` (peaking near `~10,010 psi` around `10:25:00Z`). Operators respond by cutting `Surface_Proppant_Concentration_ppg` from `2.50 ppg` down to `0.50 ppg` and slowing `Slurry_Rate_bpm` from `85.0` to `60.0 bpm` until the bridge flushes clear and normal stage parameters resume at `10:29:00Z`.
* **How to Identify (Observations & Calculations):**
  * **Inverse Pressure-Rate Divergence:** Unlike normal hydraulic behavior where pressure falls when rate slows, `Treating_Pressure_psi` and `Bottomhole_Pressure_psi` climb sharply (`+15 to +22 psi/min` net gain) even as `Slurry_Rate_bpm` is cut by `-29.4%`.
  * **Proppant Cut Signature:** `Surface_Proppant_Concentration_ppg` drops by `2.00 ppg` (`2.50` → `0.50 ppg`) and `Surface_Fluid_Density_ppg` decreases accordingly (`~10.56 ppg` → `~8.84 ppg`) during the remediation sweep.

---

### Anomaly 6: DAQ Buffer Drop (Missing Telemetry Rows)
* **Timeline Location:** `2026-11-22T10:36:10Z` through `2026-11-22T10:36:21Z` (`02:36:10` to `02:36:21` elapsed; **between CSV Rows `9,371` and `9,372`**)
* **Operational Stage Context:** Occurring shortly before the end of the `2.50 ppg Proppant` stage (`Flush` begins at `10:38:00Z`).
* **Description:** Twelve consecutive 1-second telemetry records are completely omitted from the CSV file due to a data-acquisition write buffer drop. Row `9,371` records `2026-11-22T10:36:09Z` and Row `9,372` jumps directly to `2026-11-22T10:36:22Z`.
* **How to Identify (Observations & Calculations):**
  * **Timestamp Delta Check:** $\Delta t = t_{9372} - t_{9371} = 13	ext{ seconds}$ instead of the expected $1	ext{ second}$ interval, indicating `13 - 1 = 12` missing records.
  * **Cumulative Totalizer Jump:** `Cumulative_Slurry_Volume_bbl` jumps by `~18.42 bbl` across that single row boundary (`85.0 bpm / 60 s × 13 s = 18.417 bbl`), confirming continuous pumping occurred during the unlogged 12-second gap.
