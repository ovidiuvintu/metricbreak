import { act, renderHook } from "@testing-library/react";
import { init, setPlatformAPI, type EChartsType } from "echarts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChartTheme } from "../../theme/chartTheme";
import { buildRecordingChartOption } from "./recordingChartOptions";
import { useChartCursorSync } from "./useChartCursorSync";


const samples = [{ sequence: 0, timestampNanoseconds: "0", channels: { pressure: 10 } }];
const option = buildRecordingChartOption({
  channels: [{ channelId: "pressure", name: "Pressure", unit: "psi" }], plotSamples: samples,
  selectedChannelIds: ["pressure"], rightAxisSet: new Set(), hasRightAxis: false,
  chartTheme: createChartTheme("light"), currentSequence: 0, showCursor: true,
  cursorHovered: false, previewSequence: null, plotPageStart: 0, plotPageEnd: 10,
  paletteMode: "light", investigationBookmarks: [], timelineEvents: [],
}).option;

setPlatformAPI({ measureText: text => ({ width: text.length * 7 }) });

const instances: EChartsType[] = [];
function fixture() {
  const chart = init(document.createElement("div"), null, { renderer: "svg", width: 300, height: 200 });
  chart.setOption(option);
  instances.push(chart);
  vi.spyOn(chart, "on");
  vi.spyOn(chart, "off");
  vi.spyOn(chart, "setOption").mockImplementation(() => {});
  vi.spyOn(chart, "convertToPixel").mockImplementation((_finder, sequence) => Number(sequence) * 10);
  const input: Parameters<typeof useChartCursorSync>[0] = {
    chart, sessionId: "session", pageStart: 0, pageEnd: 10, sampleCount: 10,
    samples, option, currentSequence: 0, previewSequence: null, playbackState: "paused",
    showCursor: true, cursorHovered: false, paletteMode: "light", investigationBookmarks: [],
    pageWindowRef: { current: { pageStart: 0, pageEnd: 10 } }, latestViewportRef: { current: null },
    pendingChartViewportRef: { current: null }, dragRef: { current: null }, cursorHandleRef: { current: null },
    setCursorLabelX: vi.fn(), setPlotFrame: vi.fn(),
  };
  return { chart, input, dispose: () => chart.dispose(), uninstall: () => {
    const installed = chart.getOption();
    return vi.spyOn(chart, "getOption").mockReturnValue({ ...installed, series: [] });
  } };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});
afterEach(() => {
  for (const chart of instances.splice(0)) if (!chart.isDisposed()) chart.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("chart cursor lifecycle", () => {
  it("waits for a ready instance and does not create a missing series", () => {
    const state = fixture();
    const installedOption = state.uninstall();
    const initialProps: typeof state.input = { ...state.input, chart: null };
    const { rerender } = renderHook(input => useChartCursorSync(input), { initialProps });
    expect(state.chart.on).not.toHaveBeenCalled();
    rerender(state.input);
    expect(state.chart.on).toHaveBeenCalledTimes(2);
    act(() => { state.chart.trigger("finished"); vi.advanceTimersByTime(20); });
    expect(state.chart.setOption).not.toHaveBeenCalled();
    installedOption.mockRestore();
    act(() => { state.chart.trigger("finished"); vi.advanceTimersByTime(20); });
    expect(state.chart.setOption).toHaveBeenCalledOnce();
  });

  it("keeps the cursor and badge synchronized after removing the first plotted series", () => {
    const state = fixture();
    const channels = [
      { channelId: "pressure", name: "Pressure", unit: "psi" },
      { channelId: "rate", name: "Rate", unit: "bpm" },
      { channelId: "temperature", name: "Temperature", unit: "C" },
    ];
    const data = Array.from({ length: 10 }, (_, sequence) => ({
      sequence, timestampNanoseconds: String(sequence),
      channels: { pressure: 10 + sequence, rate: 20 + sequence, temperature: 30 + sequence },
    }));
    const makeOption = (selectedChannelIds: string[], currentSequence: number) =>
      buildRecordingChartOption({
        channels, plotSamples: data, selectedChannelIds,
        rightAxisSet: new Set<string>(), hasRightAxis: false,
        chartTheme: createChartTheme("light"), currentSequence, showCursor: true,
        cursorHovered: false, previewSequence: null, plotPageStart: 0, plotPageEnd: 10,
        paletteMode: "light", investigationBookmarks: [], timelineEvents: [],
      }).option;

    vi.mocked(state.chart.setOption).mockRestore();
    const initial = makeOption(["pressure", "rate", "temperature"], 3);
    state.chart.setOption(initial, { replaceMerge: ["series", "yAxis", "xAxis", "grid"] });
    const initialProps = { ...state.input, samples: data, option: initial,
      playbackState: "playing", currentSequence: 3 };
    const { rerender } = renderHook(input => useChartCursorSync(input), { initialProps });
    expect(state.input.setCursorLabelX).toHaveBeenLastCalledWith(30);

    // replaceMerge retains existing series indices; a removed channel can
    // leave a null slot before the new first (cursor-hosting) series.
    const selected = makeOption(["rate", "temperature"], 3);
    state.chart.setOption(selected, { replaceMerge: ["series", "yAxis", "xAxis", "grid"] });
    const series = () => state.chart.getOption().series as Array<{
      id: string; markLine?: { data: Array<{ xAxis: number }> };
    } | null>;
    expect(series()[0]).toBeNull();
    rerender({ ...initialProps, option: selected, currentSequence: 4 });
    expect(state.input.setCursorLabelX).toHaveBeenLastCalledWith(40);
    expect(series().find(item => item?.id === "rate")?.markLine?.data).toEqual([
      expect.objectContaining({ xAxis: 4 }),
    ]);

    // Advance without rebuilding the full chart option; the line and badge
    // must still follow playback after the series was removed.
    rerender({ ...initialProps, option: selected, currentSequence: 5 });
    expect(state.input.setCursorLabelX).toHaveBeenLastCalledWith(50);
    expect(series().find(item => item?.id === "rate")?.markLine?.data).toEqual([
      expect.objectContaining({ xAxis: 5 }),
    ]);
  });

  it("does not hide a valid badge when a marker update temporarily fails", () => {
    const state = fixture();
    vi.mocked(state.chart.setOption).mockImplementationOnce(() => {
      throw new Error("Series replacement in progress");
    });
    renderHook(() => useChartCursorSync({ ...state.input, currentSequence: 4 }));
    expect(state.input.setCursorLabelX).toHaveBeenLastCalledWith(40);
    act(() => { state.chart.trigger("finished"); vi.advanceTimersByTime(20); });
    expect(state.chart.setOption).toHaveBeenCalledTimes(2);
    expect(state.input.setCursorLabelX).toHaveBeenLastCalledWith(40);
  });

  it("does not feed unchanged cursor updates back into finished events", () => {
    const state = fixture();
    renderHook(() => useChartCursorSync(state.input));
    expect(state.chart.setOption).toHaveBeenCalledOnce();
    for (let index = 0; index < 10; index++) {
      act(() => { state.chart.trigger("finished"); vi.advanceTimersByTime(20); });
    }
    expect(state.chart.setOption).toHaveBeenCalledOnce();
    expect(state.input.setCursorLabelX).toHaveBeenCalledWith(0);
  });

  it("positions the cursor at its sample without following outside the viewport", () => {
    const state = fixture();
    const timeSamples = [0, 1000, 62_000].map((time, sequence) => ({
      sequence, timestampNanoseconds: String(BigInt(time) * 1_000_000n), channels: { pressure: 10 + sequence },
    }));
    vi.mocked(state.chart.setOption).mockRestore();
    state.chart.setOption({ xAxis: { type: "value", min: 0, max: 2 }, dataZoom: [{ start: 0, end: 50 }] });
    const timeOption = state.chart.getOption();
    vi.spyOn(state.chart, "getOption").mockReturnValue(timeOption);
    const setOption = vi.spyOn(state.chart, "setOption").mockImplementation(() => {});
    const dispatch = vi.spyOn(state.chart, "dispatchAction").mockImplementation(() => {});
    const input = { ...state.input, samples: timeSamples, pageEnd: 3, sampleCount: 3,
      pageWindowRef: { current: { pageStart: 0, pageEnd: 3 } }, currentSequence: 1 };
    const { rerender } = renderHook(props => useChartCursorSync(props), { initialProps: input });
    expect(state.chart.convertToPixel).toHaveBeenCalledWith({ xAxisIndex: 0 }, 1);
    expect(setOption).toHaveBeenCalledWith(expect.objectContaining({ series: [expect.objectContaining({
      markLine: expect.objectContaining({ data: [expect.objectContaining({ xAxis: 1 })] }),
    })] }), expect.anything());
    rerender({ ...input, currentSequence: 2 });
    expect(dispatch).not.toHaveBeenCalled();
    expect(input.setCursorLabelX).toHaveBeenLastCalledWith(null);
    rerender({ ...input, currentSequence: 1, playbackState: "paused" });
    expect(dispatch).not.toHaveBeenCalled();
    expect(input.setCursorLabelX).toHaveBeenLastCalledWith(expect.any(Number));
  });

  it("keeps the viewport stationary when Play advances beyond it", () => {
    const state = fixture();
    vi.mocked(state.chart.setOption).mockRestore();
    state.chart.setOption({ dataZoom: [{ start: 0, end: 40 }] });
    vi.spyOn(state.chart, "setOption").mockImplementation(() => {});
    const dispatch = vi.spyOn(state.chart, "dispatchAction").mockImplementation(() => {});
    const input = { ...state.input, currentSequence: 3, playbackState: "playing" };
    const { rerender } = renderHook(props => useChartCursorSync(props), { initialProps: input });
    expect(dispatch).not.toHaveBeenCalled();
    rerender({ ...input, currentSequence: 5 });
    expect(dispatch).not.toHaveBeenCalled();
    expect(input.setCursorLabelX).toHaveBeenLastCalledWith(null);
    rerender({ ...input, currentSequence: 1, playbackState: "paused" });
    expect(dispatch).not.toHaveBeenCalled();
    expect(input.setCursorLabelX).toHaveBeenLastCalledWith(expect.any(Number));
  });

  it("resets zoom percentages when a pending aligned page is ready", () => {
    const state = fixture();
    vi.mocked(state.chart.setOption).mockRestore();
    state.chart.setOption({ dataZoom: [{ start: 25, end: 75 }] });
    const dispatch = vi.spyOn(state.chart, "dispatchAction");
    vi.spyOn(state.chart, "setOption").mockImplementation(() => {});
    state.input.pendingChartViewportRef.current = { kind: "reset" };
    renderHook(() => useChartCursorSync(state.input));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "dataZoom", dataZoomIndex: 0, start: 0, end: 100 }));
    expect(state.input.pendingChartViewportRef.current).toBeNull();
    const zoom = (state.chart.getOption().dataZoom as Array<{ start: number; end: number }>)[0];
    expect(zoom.start).toBe(0);
    expect(zoom.end).toBe(100);
  });

  it("cancels pending work without calling event APIs on a disposed instance", () => {
    const state = fixture();
    const { unmount } = renderHook(() => useChartCursorSync(state.input));
    act(() => state.chart.trigger("finished"));
    state.dispose();
    unmount();
    act(() => vi.runAllTimers());
    expect(state.chart.off).not.toHaveBeenCalled();
    expect(state.chart.setOption).toHaveBeenCalledOnce();
  });

  it("detaches listeners from the previous live instance on replacement", () => {
    const first = fixture();
    const second = fixture();
    const { rerender, unmount } = renderHook(input => useChartCursorSync(input), { initialProps: first.input });
    rerender(second.input);
    expect(vi.mocked(first.chart.off).mock.calls.map(([event]) => event)).toEqual(["finished", "datazoom"]);
    expect(second.chart.on).toHaveBeenCalledTimes(2);
    unmount();
    expect(second.chart.off).toHaveBeenCalledTimes(2);
  });
});
