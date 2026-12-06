# Ground-Truth Anomaly Audit: `synthetic_frac_job_log_smooth_controlled_anomalies_8hr.csv`

## 1. Dataset Overview & Indexing Convention
* **Time Span:** `2026-11-22T08:00:00Z` through `2026-11-22T15:59:59Z` (**28,800** 1-second telemetry records, zero missing or out-of-order rows).
* **Spreadsheet Row Formula:** Because Row `1` contains the 54-column header and there are no dropped or duplicate timestamps, every telemetry record maps deterministically to its 1-indexed spreadsheet row:
  $$\text{CSV Row} = (T - \text{2026-11-22T08:00:00Z})_{\text{seconds}} + 2$$
* **Signal Conditioning:** High-frequency white noise has been replaced with low-amplitude AR(1) micro-noise ($\sigma \approx 1.8\text{ psi}$ on pressure channels), and each proppant ramp stage introduces a distinct **+80 to +95 psi** step change (`8,250 psi` Pad $\rightarrow$ `8,690 psi` at `2.50 ppg`) so stage boundaries and anomalies remain visually clear on auto-scaled chart pages.

---

## 2. Master Anomaly Summary Table

| ID | Anomaly Name | Category | Time Window (UTC) | Duration | CSV Rows | Primary Affected Channels |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **ANOM-01** | Wellhead Pressure Sensor Flatline | Sensor Fault | `09:30:00Z` – `09:32:59Z` | 180 s | `5,402` – `5,581` | `Wellhead_Pressure_psi` |
| **ANOM-02** | Multi-Pump Trip | Equipment Fault | `10:42:00Z` – `10:49:00Z` | 421 s | `9,722` – `10,142` | `Active_Pump_Count`, `Slurry_Rate_bpm`, `Treating_Pressure_psi`, `Hydraulic_Horsepower_hhp` |
| **ANOM-03** | Dry Gel Hopper Bridge | Chemical Fault | `12:48:00Z` – `12:49:30Z` | 91 s | `17,282` – `17,372` | `Dry_Gelling_Agent_Concentration_ppt`, `Dry_Gelling_Agent_Rate_lb_min`, `Apparent_Viscosity_cP` |
| **ANOM-04** | Incipient Screenout | Downhole / Transport | `13:55:00Z` – `14:07:00Z` | 721 s | `21,302` – `22,022` | `Treating_Pressure_psi`, `Surface_Proppant_Concentration_ppg`, `Slurry_Rate_bpm` |

---

## 3. Detailed Anomaly Breakdown & Detection Logic

### ANOM-01: Wellhead Pressure Sensor Flatline
* **Window:** `2026-11-22T09:30:00Z` to `2026-11-22T09:32:59Z` (**Rows `5,402` – `5,581`**, 180 samples)
* **What Happens:** During the `0.50 ppg` proppant stage, the wellhead pressure transducer freezes at an exact constant value of **`8191.10 psi`** for 3 minutes before resuming normal tracking.
* **Quantitative Verification:**
  * Rolling sample variance $\sigma^2_w = 0.0000\text{ psi}^2$ across all 180 consecutive rows.
  * Neighboring pressure channels (`Treating_Pressure_psi` $\approx 8,330\text{ psi}$ and `Bottomhole_Pressure_psi` $\approx 10,415\text{ psi}$) continue exhibiting normal AR(1) fluctuations ($\sigma \approx 1.8\text{ psi}$), isolating the fault to the wellhead transducer rather than a physical process lock.

### ANOM-02: Multi-Pump Trip
* **Window:** `2026-11-22T10:42:00Z` to `2026-11-22T10:49:00Z` (**Rows `9,722` – `10,142`**, 421 samples)
* **What Happens:** During the `1.00 ppg` proppant stage, 3 of the 16 active frac pumps trip offline. Standby units are brought online starting at `10:47:00Z` (`Row 10,022`), restoring full rate by `10:49:00Z`.
* **Quantitative Verification:**
  * `Active_Pump_Count` drops from **`16` $\rightarrow$ `13`** (`-18.75%`).
  * `Slurry_Rate_bpm` decreases smoothly from **`85.0 bpm` $\rightarrow$ `65.0 bpm`** (`-20.0 bpm`).
  * Reduced wellbore friction lowers `Treating_Pressure_psi` from **`~8,415 psi` $\rightarrow$ `~7,735 psi`** (`-680 psi`).
  * `Hydraulic_Horsepower_hhp` drops proportionally from **`~17,530 hhp` $\rightarrow$ `~12,320 hhp`** via $\text{HHP} = (P \times Q) / 40.8$.

### ANOM-03: Dry Gel Hopper Bridge
* **Window:** `2026-11-22T12:48:00Z` to `2026-11-22T12:49:30Z` (**Rows `17,282` – `17,372`**, 91 samples)
* **What Happens:** During the `2.00 ppg` proppant stage, dry gelling agent bridges in the hopper auger, halting dry polymer delivery for 91 seconds while clean water and proppant pumping continue uninterrupted.
* **Quantitative Verification:**
  * `Dry_Gelling_Agent_Concentration_ppt` and `Dry_Gelling_Agent_Rate_lb_min` drop from **`15.00 ppt` (`~50.8 lb/min`)** to **`0.00 ppt` (`0.00 lb/min`)**, freezing cumulative `Dry_Gelling_Agent_Weight_lb`.
  * Downstream `Apparent_Viscosity_cP` decays exponentially from **`~26.2 cP`** down to **`~4.6 cP`** (base slickwater viscosity) before recovering once hopper flow resumes at `12:49:31Z` (`Row 17,373`).

### ANOM-04: Incipient Near-Wellbore Screenout
* **Window:** `2026-11-22T13:55:00Z` to `2026-11-22T14:07:00Z` (**Rows `21,302` – `22,022`**, 721 samples)
* **What Happens:** Fifteen minutes into the `2.50 ppg` proppant stage, proppant begins bridging in the near-wellbore fracture network, causing rapid treating pressure escalation. At `13:57:30Z` (`Row 21,452`), the frac crew cuts proppant concentration and slows pump rate to flush the bridge, restoring normal pressure by `14:07:00Z`.
* **Quantitative Verification:**
  * `Treating_Pressure_psi` climbs **`+1,380 psi`** above the `2.50 ppg` stage baseline (`~8,690 psi` $\rightarrow$ **`~10,070 psi`** peak).
  * Unlike normal friction-driven pressure increases where $\Delta P$ and $\Delta Q$ move in the same direction, pressure continues rising even as `Slurry_Rate_bpm` is cut from **`85.0 bpm` $\rightarrow$ `58.0 bpm`** and `Surface_Proppant_Concentration_ppg` is reduced from **`2.50 ppg` $\rightarrow$ `0.50 ppg`**—the classic diagnostic signature of an incipient screenout.
