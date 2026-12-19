import { ApiError } from "../../shared/api/httpClient";
import { recordingApi } from "./recordingApi";

// Cleanup is best effort when the local API is unavailable. Browser sessions
// also have a long server-side abandonment grace period. Never retry a DELETE
// against a different session ID or fail a successful recording replacement.
const closing = new Map<string, Promise<void>>();

export function releaseReplaySession(sessionId: string): Promise<void> {
  const pending = closing.get(sessionId);
  if (pending) return pending;
  const close = Promise.resolve()
    .then(() => recordingApi.closeSession(sessionId))
    .catch((error: unknown) => {
      if (!(error instanceof ApiError && error.status === 404))
        console.warn("Unable to release replay session; abandonment cleanup remains available.");
    })
    .finally(() => closing.delete(sessionId));
  closing.set(sessionId, close);
  return close;
}

export function releaseUnadoptedSession(sessionId: string, activeSessionId: string | null): Promise<void> {
  return sessionId === activeSessionId ? Promise.resolve() : releaseReplaySession(sessionId);
}

/** Lease renewal is independent of replay, chart activity, and section visibility. */
export function maintainReplaySessionLease(sessionId: string): () => void {
  let stopped = false;
  let pending = false;
  const renew = async () => {
    if (stopped || pending) return;
    pending = true;
    try {
      await recordingApi.renewSessionLease(sessionId);
    } catch (error) {
      // Do not discard unsaved frontend evidence or clear the active session.
      // Existing debugger API error handling reports a missing session on use.
      if (error instanceof ApiError && error.status === 404) stopped = true;
    } finally {
      pending = false;
    }
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") void renew();
  };
  const onPageHide = (event: PageTransitionEvent) => {
    // A page kept in the back/forward cache still owns its investigation.
    // Actual page dismissal can attempt a keepalive DELETE; the long lease
    // grace period covers crashes and undelivered requests.
    if (!event.persisted)
      void recordingApi.closeSession(sessionId, true).catch(() => undefined);
  };
  void renew();
  window.addEventListener("pagehide", onPageHide);
  const timer = window.setInterval(() => void renew(), 60_000);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    stopped = true;
    window.clearInterval(timer);
    window.removeEventListener("pagehide", onPageHide);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
