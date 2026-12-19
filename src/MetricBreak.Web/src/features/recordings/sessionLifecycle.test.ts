import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { ApiError } from "../../shared/api/httpClient";
import { recordingApi } from "./recordingApi";
import { maintainReplaySessionLease, releaseReplaySession, releaseUnadoptedSession } from "./sessionLifecycle";
import { useSessionHandoff } from "./useSessionHandoff";

describe("replay session ownership", () => {
  beforeEach(() => {
    vi.spyOn(recordingApi, "closeSession").mockResolvedValue(undefined);
    vi.spyOn(recordingApi, "renewSessionLease").mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("never closes an adopted candidate", async () => {
    await releaseUnadoptedSession("active", "active");
    expect(recordingApi.closeSession).not.toHaveBeenCalled();
  });

  it("closes an abandoned candidate without closing the active session", async () => {
    await releaseUnadoptedSession("candidate", "active");
    expect(recordingApi.closeSession).toHaveBeenCalledExactlyOnceWith("candidate");
  });

  it("deduplicates simultaneous releases and treats a missing session as already closed", async () => {
    vi.mocked(recordingApi.closeSession).mockRejectedValueOnce(new ApiError(404, "RequestFailed", "Missing"));
    await Promise.all([releaseReplaySession("old"), releaseReplaySession("old")]);
    expect(recordingApi.closeSession).toHaveBeenCalledExactlyOnceWith("old");
  });

  it("abandons an open which finishes after its source view unmounts", async () => {
    const { result, unmount } = renderHook(() => useSessionHandoff());
    const handoff = result.current();
    const accept = vi.fn();
    unmount();
    expect(handoff({ sessionId: "late", recordingId: "r", recordingName: "R", sampleCount: 2, status: "Ready" }, accept)).toBe(false);
    await releaseReplaySession("late");
    expect(accept).not.toHaveBeenCalled();
    expect(recordingApi.closeSession).toHaveBeenCalledExactlyOnceWith("late");
  });

  it("only hands off the latest open when responses arrive out of order", async () => {
    const { result } = renderHook(() => useSessionHandoff());
    const first = result.current();
    const second = result.current();
    const accept = vi.fn();
    const candidate = { recordingId: "r", recordingName: "R", sampleCount: 2, status: "Ready" };
    expect(second({ ...candidate, sessionId: "new" }, accept)).toBe(true);
    expect(first({ ...candidate, sessionId: "old" }, accept)).toBe(false);
    await releaseReplaySession("old");
    expect(accept).toHaveBeenCalledExactlyOnceWith({ ...candidate, sessionId: "new" });
    expect(recordingApi.closeSession).toHaveBeenCalledExactlyOnceWith("old");
  });

  it("keeps back/forward cached pages but attempts keepalive close on actual page dismissal", () => {
    const stop = maintainReplaySessionLease("active");
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    expect(recordingApi.closeSession).not.toHaveBeenCalled();
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false }));
    expect(recordingApi.closeSession).toHaveBeenCalledExactlyOnceWith("active", true);
    stop();
  });

  it("renews the active session without replay activity and stops on cleanup without deleting it", async () => {
    vi.useFakeTimers();
    const stop = maintainReplaySessionLease("active");
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    expect(recordingApi.renewSessionLease).toHaveBeenCalledTimes(3);
    stop();
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    expect(recordingApi.renewSessionLease).toHaveBeenCalledTimes(3);
    expect(recordingApi.closeSession).not.toHaveBeenCalled();
  });
});
