import { act, renderHook, waitFor } from "@testing-library/react";
import { useRef, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordingApi } from "./recordingApi";
import type { SampleRangeItem, SampleRangeResponse } from "./sampleTypes";
import { useChartSampleLoading } from "./useChartSampleLoading";

vi.mock("./recordingApi", () => ({ recordingApi: { getSamples: vi.fn() } }));
function response(sessionId: string, start: number, count: number): SampleRangeResponse {
  return {
    sessionId, start, count, totalSamples: 10001,
    samples: Array.from({ length: count }, (_, i) => ({
      sequence: start + i, timestampNanoseconds: String(start + i), channels: { pressure: start + i },
    })),
  };
}
type Props = { sessionId: string; pageStart: number; selectedChannelCount: number; sampleCount: number; pageEnd?: number; stageKey?: string | null };
function useTestLoader(props: Props) {
  const [samples, setSamples] = useState<SampleRangeItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const samplesRef = useRef(samples);
  const samplesWindowRef = useRef<{ start: number; end: number } | null>(null);
  samplesRef.current = samples;
  const context = useChartSampleLoading({ ...props, pageEnd: props.pageEnd ?? Math.min(props.sampleCount, props.pageStart + 5000), stageKey: props.stageKey ?? null, playbackState: "paused", samplesRef, samplesWindowRef, setSamples, setLoading, setError, onWindowChange: () => {} });
  return { samples, loading, error, samplesWindowRef, context };
}
const initial: Props = { sessionId: "one", pageStart: 0, selectedChannelCount: 1, sampleCount: 10001 };

beforeEach(() => vi.resetAllMocks());

describe("useChartSampleLoading", () => {
  it("prefetches adjacent pages and stitches a sliding window without duplicate requests", async () => {
    vi.mocked(recordingApi.getSamples).mockImplementation(async (id, start, count) => response(id, start, count));
    const { result, rerender } = renderHook(useTestLoader, { initialProps: initial });
    await waitFor(() => expect(result.current.samples).toHaveLength(5000));
    await waitFor(() => expect(recordingApi.getSamples).toHaveBeenCalledWith("one", 5000, 5000));
    expect(result.current.context?.discontinuities).toEqual([]);
    rerender({ ...initial, pageStart: 1 });
    await waitFor(() => expect(result.current.samples[0]?.sequence).toBe(1));
    expect(result.current.context?.key).toBe("one:10001:1:5001");
    expect(result.current.samples.at(-1)?.sequence).toBe(5000);
    expect(vi.mocked(recordingApi.getSamples).mock.calls.filter((call) => call[1] === 5000)).toHaveLength(1);
    expect(result.current.error).toBe("");
  });

  it("clips the loaded samples to a stage boundary and updates the published window", async () => {
    vi.mocked(recordingApi.getSamples).mockImplementation(async (id, start, count) => response(id, start, count));
    const { result, rerender } = renderHook(useTestLoader, { initialProps: { ...initial, pageStart: 100, pageEnd: 120, stageKey: "stage" } });
    await waitFor(() => expect(result.current.samples).toHaveLength(20));
    expect(result.current.samples[0].sequence).toBe(100);
    expect(result.current.samples.at(-1)?.sequence).toBe(119);
    expect(result.current.samplesWindowRef.current).toEqual({ start: 100, end: 120 });
    rerender({ ...initial, pageStart: 100, pageEnd: 110, stageKey: "stage" });
    await waitFor(() => expect(result.current.samples).toHaveLength(10));
    expect(result.current.samples.at(-1)?.sequence).toBe(109);
    expect(result.current.samplesWindowRef.current).toEqual({ start: 100, end: 110 });
  });

  it("does not publish an older session's late response", async () => {
    let resolveOld!: (value: SampleRangeResponse) => void;
    vi.mocked(recordingApi.getSamples).mockImplementation((id, start, count) =>
      id === "old" ? new Promise((resolve) => { resolveOld = resolve; }) : Promise.resolve(response(id, start, count)));
    const { result, rerender } = renderHook(useTestLoader, { initialProps: { ...initial, sessionId: "old", sampleCount: 1 } });
    rerender({ ...initial, sessionId: "new", sampleCount: 1 });
    await waitFor(() => expect(result.current.samples).toHaveLength(1));
    const newSample = result.current.samples[0];
    await act(async () => { resolveOld({ ...response("old", 0, 1),
      discontinuities: [{ classification: "BackwardTimestamp", previousSequence: 0, nextSequence: 1,
        previousTimestampNanoseconds: "1", nextTimestampNanoseconds: "0", observedIntervalNanoseconds: "-1",
        expectedIntervalNanoseconds: null, estimatedExcessIntervalNanoseconds: null }],
      samples: [{ sequence: 0, timestampNanoseconds: "0", channels: { pressure: 99 } }],
    }); });
    expect(result.current.samples[0]).toEqual(newSample);
    expect(result.current.context?.key).toBe("new:1:0:1");
    expect(result.current.context?.discontinuities).toEqual([]);
  });

  it("ignores a late response from a page that is no longer visible", async () => {
    let resolveFirst!: (value: SampleRangeResponse) => void;
    vi.mocked(recordingApi.getSamples).mockImplementation((id, start, count) =>
      start === 0 ? new Promise((resolve) => { resolveFirst = resolve; }) : Promise.resolve(response(id, start, count)));
    const { result, rerender } = renderHook(useTestLoader, { initialProps: initial });
    rerender({ ...initial, pageStart: 5000 });
    await waitFor(() => expect(result.current.samples[0]?.sequence).toBe(5000));
    await act(async () => { resolveFirst(response("one", 0, 5000)); });
    expect(result.current.samples[0]?.sequence).toBe(5000);
  });

  it("stitches and deduplicates authoritative boundaries, retaining either touching edge", async () => {
    const gap = { classification: "RecordingGap" as const, previousSequence: 4999, nextSequence: 5000,
      previousTimestampNanoseconds: "4999000000000", nextTimestampNanoseconds: "5060000000000",
      observedIntervalNanoseconds: "61000000000", expectedIntervalNanoseconds: "1000000000", estimatedExcessIntervalNanoseconds: "60000000000" };
    vi.mocked(recordingApi.getSamples).mockImplementation(async (id, start, count) => ({
      ...response(id, start, count), discontinuities: [gap],
    }));
    const { result, rerender } = renderHook(useTestLoader, { initialProps: initial });
    await waitFor(() => expect(result.current.context?.discontinuities).toEqual([gap]));
    rerender({ ...initial, pageStart: 1 });
    await waitFor(() => expect(result.current.samples[0]?.sequence).toBe(1));
    expect(result.current.context?.discontinuities).toEqual([gap]);
    rerender({ ...initial, pageStart: 5000 });
    await waitFor(() => expect(result.current.samples[0]?.sequence).toBe(5000));
    expect(result.current.context?.discontinuities).toEqual([gap]);
    rerender({ ...initial, pageStart: 5001 });
    await waitFor(() => expect(result.current.samples[0]?.sequence).toBe(5001));
    expect(result.current.context?.discontinuities).toEqual([]);
  });

  it("reports load errors and clears the chart when no channels are selected", async () => {
    vi.mocked(recordingApi.getSamples).mockRejectedValue(new Error("network error"));
    const { result, rerender } = renderHook(useTestLoader, { initialProps: { ...initial, sampleCount: 1 } });
    await waitFor(() => expect(result.current.error).toBe("network error"));
    expect(result.current.loading).toBe(false);
    rerender({ ...initial, sampleCount: 1, selectedChannelCount: 0 });
    expect(result.current.samples).toEqual([]);
    expect(result.current.error).toBe("");
  });
});
