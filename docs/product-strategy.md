# Product strategy

## MVP status

The CSV investigation workflow is implemented and usable. The public beta release checklist still includes clean Windows launch validation, a fully passing frontend regression baseline, final anomaly-ranking validation, and release packaging verification.

Current coverage includes deterministic replay and breakpoints, project-based CSV investigations, investigation persistence and Excel exports, multi-file triage, browser/end-to-end coverage for the main CSV workflow, bounded recording dimensions, and Windows and Docker launch packages.

## Intended first users

MetricBreak is domain-neutral in its architecture, but its initial audience is:

- Test and validation engineers
- Industrial automation and controls engineers
- Instrumentation and laboratory engineers
- Robotics and vehicle telemetry teams
- SRE and observability engineers investigating recorded incidents

The strongest initial use case is a long, multichannel recording where the failure is known but its beginning and preceding cause are not.

## Positioning

> **MetricBreak helps engineers find what happened immediately before a failure in recorded telemetry. Set a breakpoint, replay forward or backward, inspect related channels, and save the evidence.**

MetricBreak is not intended to replace Grafana, Datadog, MATLAB, or full measurement suites. Its focus is breakpoint-driven replay of recorded data: a visual, no-code investigation workflow with deterministic sample-level navigation and reproducible evidence.

## Roadmap

The CSV MVP includes typed ingestion, forward and reverse replay, breakpoints, chart and sample inspection, project-based investigations, bookmarks, exports, triage, validation, and local Windows/Docker launch.

Next priorities are completing project-free workflows, strengthening end-to-end and ranking validation, making investigations easier to share, and expanding beyond the initial CSV workflow.
