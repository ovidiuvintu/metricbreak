# Replay session ownership and memory validation

## Ownership

A runtime replay session is not a saved investigation. It owns the imported
reader, controller, breakpoint collection, and session-specific cached
evaluation state. Removing a session disconnects the manager's reference;
ordinary managed objects remain eligible for collection once any legitimate
in-flight readers finish. No forced garbage collection occurs in the API.

The recording workspace adopts a candidate only after session state, channel
metadata, breakpoint metadata, and any initial seek have loaded. It then
releases the old owned session. Failed or superseded candidates, cancelled
navigation prompts (including cancel after choosing Save and continue),
and late catalog/triage/wizard responses release unadopted sessions.
Normal section navigation and read-only investigation previews do not close
the current investigation. The project context's existing discard behavior
releases a dropped session; keeping the session when assigning a project
does not close it. This change does not add new project-switch prompts.

Saved investigations, revisions, recording catalog entries, original CSVs,
bookmarks, and calculated-channel definitions are not deleted by session
closure. The investigation open endpoint also releases its candidate on
metadata-save failure and honors the old optional closeSessionId parameter
only after backend initialization succeeds. The web client no longer uses
that parameter: client-side preparation must also succeed before replacement.
The archived triage open route validates the requested sequence before creating
a session.

## Browser abandonment

Browser creation requests send X-MetricBreak-Browser-Session: 1. The session
creation endpoint filter registers the browser lease before writing the
response, even if the client never receives the session ID. Older API clients
without this header retain their explicit-close behavior. The browser renews
an adopted session using POST /api/sessions/{id}/lease every minute and on
return to a visible tab, independently of replay activity. Refresh or actual
page dismissal attempts a best-effort keepalive DELETE; back/forward cached
pages preserve ownership. A restored sessionStorage ID alone is not considered
active ownership (a duplicated tab may inherit that ID).

The server checks every five minutes for browser sessions whose last activity
is at least seven days old. The setting SessionLifecycle:AbandonmentHours
defaults to 168, accepts 0 to disable the sweep, and can be changed through
standard ASP.NET Core configuration (SessionLifecycle__AbandonmentHours for
an environment variable). This is intentionally a long crash-recovery grace
period, not a short inactivity timeout or a hard memory quota. A suspended or
offline browser exceeding the grace period can lose runtime replay state.
Saved investigations remain available; unsaved frontend edits are not a
crash-recovery journal. A failed DELETE is not treated as a failed import.
Clients can explicitly close programmatically created sessions as before.

All requests under /api/sessions/{id} hold a request reference, including
anomaly scans using immutable reader snapshots outside the session lock.
The reaper skips busy entries without holding a global lock. Explicit deletion
prevents new operations and permits a previously captured immutable reader to
finish; existing per-session locking and frontend generation checks protect
replacement. Explicit DELETE retains the existing 204/404 contract; repeated
client cleanup treats 404 as already released.

## Cache boundaries and diagnostics

RecordingSampleWindowService retains its existing three-recording cache.
Its entries are deliberately independent of runtime replay session ownership
and validated against catalog source identity. No changes to recording cache
keys, storage formats, or source checksums are made. Manager counters expose
active, created, removed and abandoned session counts to local tests and
benchmarks. Cleanup logs aggregate counts only. There is no new customer-facing
memory dashboard or external collection.

## Validation

From the repository root:

    dotnet test MetricBreak.slnx -c Release
    dotnet run --project benchmarks/MetricBreak.Benchmarks -c Release
    dotnet run --project benchmarks/MetricBreak.Benchmarks -c Release -- --session-lifecycle

The last command runs 50 replacement cycles on a single manager for each of
120 x 4, 10,800 x 20, and 32,400 x 100 recorded values. The smaller workloads
also have a calculated channel. Each cycle reads a real chart page, compiles
a stateful breakpoint, and runs an anomaly scan. It checks that one session
remains after replacement and zero after final closure, printing managed heap,
allocated bytes and process working-set deltas. Collection is performed
only inside the benchmark. The standard five-cycle workload also reuses a
single manager instead of creating one manager per iteration.

From src/MetricBreak.Web:

    npm ci
    npm run lint
    npm run test:run
    npm run build
    npm run e2e

Focused regression coverage: 50 HTTP replacements; legacy/managed session
expiry and renewal with a fake clock; reaper protections for an in-flight
request and captured reader; failed investigation metadata save; cancelled
and failed catalog candidates; stale handoff, lease renewal, BFCache, and
idempotent cleanup.

Validation during implementation: git diff --check passed. A Node 24
smoke harness executed the real TypeScript API/lifecycle helpers with
mocked HTTP and browser APIs (adopted candidate preservation, duplicate
close coalescing, 404 cleanup, lease renewal, BFCache protection and
keepalive dismissal). The environment has no .NET SDK, and npm ci --offline
failed because required zrender dependencies were not cached. The xUnit,
Vitest, Playwright, production build and .NET benchmarks have not been
executed here. No measured runtime memory or regression guarantee is claimed.
Run these commands on a supported development machine before release.
