# Development and deployment

## Local launch on Windows

`Launch-MetricBreak.cmd` builds a self-contained package and starts the API and web UI at <http://127.0.0.1:5069>. The first run requires the .NET SDK and Node.js. The generated package can subsequently be started without the SDK, Node, or network access.

For a release archive:

```powershell
.\Launch-MetricBreak.cmd -ReleaseArchive
```

The current product version is defined in `src/MetricBreak.Web/package.json`. See the release notes and launcher scripts for packaging details.

## Local launch with Docker

```powershell
$env:METRICBREAK_VERSION = (Get-Content src\MetricBreak.Web\package.json -Raw | ConvertFrom-Json).version
$env:METRICBREAK_BUILD_ID = git rev-parse HEAD
docker compose up --build
```

The web client is served at <http://127.0.0.1:5069> and the API at <http://127.0.0.1:5070>. Runtime services do not call external hosts. Imported recordings, investigations, and triage manifests are stored in the `metricbreak-data` volume.

## Development

The API project is `src/MetricBreak.Api`. The web application is `src/MetricBreak.Web`:

```text
cd src/MetricBreak.Web
npm install
npm run dev
```

The .NET projects under `tests/` cover ingestion, replay, breakpoints, investigations, projects, and API workflows. The web app has Vitest coverage, and Playwright covers the main CSV investigation workflow.

For product examples, see the [customer tutorials](tutorials/README.md). For anomaly profiling details, see [anomaly detection](anomaly-profiling.md).
