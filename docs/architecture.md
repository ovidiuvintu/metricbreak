# Architecture

MetricBreak is an offline-first application with a modular domain, ingestion, replay, API, and web UI design.

## Design principles

1. **Deterministic by default.** Identical recordings, rules, and sample positions produce identical evaluations regardless of navigation direction.
2. **Immutable source telemetry.** Debugging operations do not alter the original recording.
3. **Typed data remains typed.** Numeric, Boolean, categorical, and missing values retain their semantics.
4. **Breakpoint correctness over rendering speed.** UI batching must not skip breakpoint evaluation.
5. **Offline-first.** Core workflows do not require cloud services or external inference APIs.
6. **Optional projects.** Recordings can be investigated without a project; projects organize saved work when needed.
7. **Industry-neutral core, focused initial market.** The architecture is general, while the initial audience is specific.
8. **No LLM in the product.** Replay, breakpoints, and investigations are deterministic.

## Technology

- C# / .NET 10
- ASP.NET Core API
- React / TypeScript with Material UI and ECharts
- Local filesystem persistence
- CSV as the initial import format
- Modular domain, ingestion, replay, API, and UI components
