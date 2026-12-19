# MetricBreak v0.1.0-beta.1

Initial beta of the offline-first telemetry debugger.

- Import CSV telemetry with typed channels and replay in either direction.
- Investigate breakpoint hits, annotate bookmarks, and save/reopen investigations.
- Delete an individual open project from the Projects page with typed confirmation, preserving files outside its managed project storage.
- Review multiple recordings with triage rules.
- Release replaced and rejected replay sessions without deleting saved investigations; browser leases provide a conservative abandonment fallback.
- Reuse an already-running compatible Windows package and protect the local data directory against concurrent backends.
- Run the self-contained Windows package or separate Docker API/client images.
- Find the product version and build identifier in Settings > About or `/api/about`.

## Beta limitations

- A clean-Windows, offline first-launch validation remains outstanding.
- The web build still reports existing React hook dependency and bundle-size warnings.
- Back up important recordings and investigations before trying a new beta.

The release packaging command appends the exact build identifier and runtime to the copy included with each downloadable archive.
