# Development and deployment

## Local launch on Windows

`Launch-MetricBreak.cmd` builds a self-contained package and starts the API and web UI at <http://127.0.0.1:5069>. The first run requires the .NET SDK and Node.js. The generated package can subsequently be started without the SDK, Node, or network access.

Launching either Windows launcher again on the same port reuses a verified compatible packaged MetricBreak instance for the same local data directory. It does not restart the API, rebuild an active package, or discard live investigations. The launcher verifies the product, version, startup protocol, workspace identity, bundled UI, and listening process via the additive `/api/about` metadata. An older package that lacks this metadata, a development-only API, or an unrelated listener is not reused. The packaged launcher keeps its error message visible on a no-argument launch; scripted launches can pass `-NoBrowser` for a noninteractive exit.

If the port is occupied, save work in the other instance and stop it safely, or launch on a different port:

```powershell
.\Launch-MetricBreak.cmd -SkipBuild -Port 5071
.\artifacts\metricbreak-windows\Launch.cmd -Port 5071
```

A different port does not create a different workspace. The API holds an exclusive operating-system file lease at `<local data directory>/.metricbreak-host.lock` until shutdown. Do not remove that file; its presence after shutdown or a crash is expected and does not prevent restart. The lock covers the local catalog, investigation state, and workspace metadata (default LocalApplicationData/MetricBreak, or `METRICBREAK_DATA_DIR`). Independent instances must use separate data directories **and** separate project trees; do not use distinct catalogs to edit the same external project. Earlier binaries that do not implement the lease must be closed before upgrading. Network filesystems and concurrent writers from different applications are not supported.

For development, stop the original Visual Studio/API process or override the API URL (for example, `dotnet run --project src/MetricBreak.Api -- --urls http://localhost:5071`), and set `$env:METRICBREAK_API_URL = "http://localhost:5071"` before starting Vite. A packaged launcher does not reuse a standalone development API because it has no bundled UI.

To validate the release on Windows, build the package and run the real-process smoke test:

```powershell
.\Launch-MetricBreak.cmd -BuildOnly
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\packaging\windows\Test-MetricBreakStartup.ps1 -PackageDir .\artifacts\metricbreak-windows
```

The smoke test uses isolated temporary data, exercises duplicate launch with a live replay session, alternate-port workspace rejection, non-HTTP and misleading HTTP port owners, independent workspaces, simultaneous launches and crash recovery. Also manually verify ordinary console shutdown and offline launch on a clean Windows machine before publishing the beta.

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
