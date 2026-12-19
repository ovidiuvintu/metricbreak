# MetricBreak v0.1.0-beta.2

Second beta release of the offline-first telemetry debugger.
What's new
- Printable engineering investigation reports with synchronized charts, breakpoint evidence, event chronology, bookmarks, and source traceability.
- Matching-interval duration calculations that respect recording discontinuities.
- Automated README screenshot gallery generated from the running application.
- Improved documentation and investigation examples.
Core capabilities
- Import CSV telemetry with typed channels and replay in either direction.
- Discover statistical anomalies and investigate recorded events.
- Define conditional, composite, and stateful breakpoints.
- Annotate bookmarks and save or reopen investigations.
- Review multiple recordings with triage rules.
- Create and delete projects while protecting files outside managed project storage.
- Reuse compatible running Windows instances and protect local data against concurrent backends.
- Run the self-contained Windows package or Docker containers.
- Find the product version and build identifier in Settings > About or /api/about.
Beta limitations
- A clean-Windows, offline first-launch validation remains outstanding.
- Validation against real-world industrial recordings is ongoing.
- The web build still reports existing React hook dependency and bundle-size warnings.
- Statistical anomaly suggestions are not automatic equipment diagnoses.
- Back up important recordings and investigations before upgrading.
Installation
Extract the Windows ZIP archive and run Launch.cmd. No .NET SDK or Node.js installation is required.

The release packaging command appends the exact build identifier and runtime to the copy included with each downloadable archive.</WritingBlock>

This is more informative for customers because it differentiates what changed in beta.2 from the existing functionality.
