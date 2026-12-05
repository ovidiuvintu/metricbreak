# Contributing to MetricBreak

Thank you for helping improve MetricBreak. Please read this before opening a pull request.

## Code origination

All contributions must follow **[docs/ORIGINATION.md](docs/ORIGINATION.md)**. In short:

- Write code for MetricBreak; do not paste third-party source without vendoring and notice.
- Match existing project patterns and tests.
- Review AI-generated changes before submitting.

## Development setup

- **API:** `src/MetricBreak.Api` (.NET)
- **Web:** `src/MetricBreak.Web` (React + TypeScript + Vite)
- **Tests:** `tests/MetricBreak.Domain.Tests`, `tests/MetricBreak.Api.Tests`

Validate before a pull request:

```bash
dotnet test MetricBreak.slnx
npm --prefix src/MetricBreak.Web run check
```

`check` runs the web lint and Vitest suite. `dotnet test tests/MetricBreak.Api.Tests/MetricBreak.Api.Tests.csproj` runs the API tests on their own.

Run the web app:

```bash
cd src/MetricBreak.Web
npm install
npm run dev
```

On Windows, `Launch-MetricBreak.cmd` builds a self-contained package and starts the API and web UI together at <http://127.0.0.1:5069>. Once built, `artifacts\metricbreak-windows\Launch.cmd` starts that package without network access.

`docker compose up --build` starts the API at <http://127.0.0.1:5070> and the web client at <http://127.0.0.1:5069>. The client forwards `/api` to the API.

Stop a running `MetricBreak.Api` process before rebuilding if Windows file locks block the build.

## Pull requests

Use the [pull request template](.github/pull_request_template.md). Include:

- What problem the change solves
- How you tested it
- Confirmation of the **origination checklist**

Keep PRs focused; prefer incremental changes that do not disrupt replay and breakpoint behavior.

## License

By contributing, you agree that your contributions are licensed under the same terms as the project ([Apache License 2.0](LICENSE)), unless you explicitly state otherwise and the maintainers accept it.