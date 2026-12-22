# Stage 18 — synthetic treatment answer key

The Stage 18 recording starts at 2026-12-20T11:00:00Z. Stage 17 starts at
2026-12-20T08:00:00Z and has no planted faults. Both contain 5,400 observed
samples and the same operational milestones. The exercise timeline does not
label the faults.

| Fault | Planted interval (sequence, end exclusive) | First rule hit | Elapsed | UTC |
| --- | --- | ---: | --- | --- |
| Friction reducer underdelivery | 1140–1200 | 1150 | 00:19:10 | 11:19:10Z |
| Pump trip | 1650–1725 | 1650 | 00:27:30 | 11:27:30Z |
| Wellhead sensor freeze | 2700–2820 | 2729 | 00:45:29 | 11:45:29Z |
| Screenout-like signature | 3480–3570 | 3480 | 00:58:00 | 11:58:00Z |

The hold requires ten elapsed seconds (eleven 1 Hz samples including the start).
The freeze requires thirty consecutive identical readings, including its first
sample. The pump rule compares the signed one-sample rate of change in active
pump count to zero with a high programmed rate and actual pumping rate. The
screenout-like rule combines positive pressure derivative, declining rate,
elevated estimated bottomhole concentration and reduced rate. Rule thresholds
and planted signatures are illustrative and are not field diagnostic conclusions.
