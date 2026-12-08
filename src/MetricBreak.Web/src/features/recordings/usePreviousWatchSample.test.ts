import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordingApi } from "./recordingApi";
import { usePreviousWatchSample } from "./usePreviousWatchSample";
import type { CurrentSample } from "./sessionTypes";
import type { SampleRangeResponse } from "./sampleTypes";

vi.mock("./recordingApi", () => ({ recordingApi: { getSamples: vi.fn() } }));
const current = (sequence: number): CurrentSample => ({ sequence, timestampNanoseconds: sequence, channels: { pressure: sequence } });
const response = (sessionId: string, sequence: number): SampleRangeResponse => ({
  sessionId, start: sequence, count: 1, totalSamples: 100,
  samples: [{ sequence, timestampNanoseconds: String(sequence), channels: { pressure: sequence } }],
});

beforeEach(() => vi.resetAllMocks());

describe("usePreviousWatchSample", () => {
  it("reuses the sample seen immediately before stepping without fetching", () => {
    const { result, rerender } = renderHook(
      ({ sequence }) => usePreviousWatchSample("session", current(sequence), true),
      { initialProps: { sequence: 0 } },
    );
    expect(result.current).toBeNull();
    rerender({ sequence: 1 });
    expect(result.current).toEqual(current(0));
    expect(recordingApi.getSamples).not.toHaveBeenCalled();
  });

  it("fetches only for the Values tab and uses the preceding recorded sample", async () => {
    vi.mocked(recordingApi.getSamples).mockResolvedValue(response("session", 4));
    const { result, rerender } = renderHook(
      ({ enabled }) => usePreviousWatchSample("session", current(5), enabled),
      { initialProps: { enabled: false } },
    );
    expect(recordingApi.getSamples).not.toHaveBeenCalled();
    rerender({ enabled: true });
    await waitFor(() => expect(result.current?.sequence).toBe(4));
    expect(recordingApi.getSamples).toHaveBeenCalledWith("session", 4, 1);
  });

  it("discards a late response after changing sessions", async () => {
    let resolveOld!: (value: SampleRangeResponse) => void;
    vi.mocked(recordingApi.getSamples)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockResolvedValueOnce(response("new", 4));
    const { result, rerender } = renderHook(
      ({ sessionId }) => usePreviousWatchSample(sessionId, current(5), true),
      { initialProps: { sessionId: "old" } },
    );
    rerender({ sessionId: "new" });
    await waitFor(() => expect(result.current).toEqual(response("new", 4).samples[0]));
    await act(async () => { resolveOld(response("old", 4)); });
    expect(result.current).toEqual(response("new", 4).samples[0]);
  });

  it("logs a failed lookup and does not invent a previous sample", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(recordingApi.getSamples).mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => usePreviousWatchSample("session", current(5), true));
    await waitFor(() => expect(warn).toHaveBeenCalledWith("Unable to load previous watch sample:", expect.any(Error)));
    expect(result.current).toBeNull();
    warn.mockRestore();
  });
});
