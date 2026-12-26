# Commercial workload validation (Windows)

Opt-in benchmark, separate from the regular Playwright suite. No production changes.
Install web dependencies (`npm ci` in `src/MetricBreak.Web`) and Chromium (`npx playwright install chromium`) first. From the repository root:

```powershell
powershell -ExecutionPolicy Bypass -File benchmarks/Invoke-CommercialBenchmark.ps1 -Treatments 1
powershell -ExecutionPolicy Bypass -File benchmarks/Invoke-CommercialBenchmark.ps1 -Treatments 10
powershell -ExecutionPolicy Bypass -File benchmarks/Invoke-CommercialBenchmark.ps1 -Treatments 40
powershell -ExecutionPolicy Bypass -File benchmarks/Invoke-CommercialBenchmark.ps1 -Treatments 60
powershell -ExecutionPolicy Bypass -File benchmarks/Invoke-CommercialBenchmark.ps1 -Treatments 100
```

Run smoke first. Uses the existing isolated Playwright API/Vite servers (ports 5169/5273), Debug API and development UI; never point it at a real well. Each treatment has 7,200 rows and 30 numeric channels. Every fifth treatment starting with the first has a duplicate at sequence 2. Other synthetic signals are recorded in the answer key but are **not** validated by the default duplicate/missing-row rules. These are artificial signals, not validated field simulations.

Reports under `artifacts/benchmarks/<run-id>` include source CSVs, answer key, timings in milliseconds, machine details, browser JS heap snapshots and sampled backend working set/private bytes. Sampling is approximate and may miss peaks; browser heap is not total browser RAM. Compare first and repeated scans, not guaranteed cold OS cache. Cancellation measures UI acknowledgement, not server cancellation completion. Replay measures single steps, not breakpoint search latency. Source hashes are checked after successful workflow. Temporary API data roots are retained by the existing test configuration; remove only benchmark-owned folders after reviewing results. Reports can contain large CSVs; keep them out of Git.

No timing threshold is enforced until a baseline is measured. Any failed assertion is a correctness or harness issue to investigate before interpreting performance. Run production/Release and Docker benchmarks separately before publishing hardware requirements. Manual archive corruption and process termination tests remain separate.
