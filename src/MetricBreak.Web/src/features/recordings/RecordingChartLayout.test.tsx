import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { EChartsType } from "echarts/core";
import { RecordingChart } from "./RecordingChart";
import { recordingApi } from "./recordingApi";
import { TooltipPreferenceProvider } from "../../theme/TooltipPreference";

const chartReady = vi.hoisted(() => ({
  callback: undefined as ((chart: EChartsType) => void) | undefined,
}));
vi.mock("echarts-for-react", () => ({
  default: ({ option, onChartReady }: { option: unknown; onChartReady: (chart: EChartsType) => void }) => {
    chartReady.callback = onChartReady;
    return <pre data-testid="chart-option">{JSON.stringify(option)}</pre>;
  },
}));
vi.mock("./BreakpointHitTimeline", () => ({
  BreakpointHitTimeline: ({ tooltipsEnabled }: { tooltipsEnabled: boolean }) =>
    <div data-testid="breakpoint-hit-timeline" data-tooltips={tooltipsEnabled} />,
}));
vi.mock("./useChartCursorSync", () => ({ CURSOR_LABEL_PAGE_HOLD: 128, useChartCursorSync: () => {} }));
vi.mock("./recordingApi", () => ({ recordingApi: { getSamples: vi.fn() } }));

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});

describe("recording chart layout", () => {
  it("zooms X and Y together or independently, preserves the choice on replay, and resets without seeking", async () => {
    vi.mocked(recordingApi.getSamples).mockResolvedValue({
      sessionId: "recording", start: 0, count: 3, totalSamples: 3,
      samples: Array.from({ length: 3 }, (_, sequence) => ({
        sequence, timestampNanoseconds: String(sequence),
        channels: { pressure: 10000 + sequence / 100, rate: 10 + sequence },
      })),
    });
    const props = {
      sessionId: "recording", sampleCount: 3, showCursor: true,
      channels: [
        { channelId: "pressure", name: "Pressure", unit: "psi" },
        { channelId: "rate", name: "Rate", unit: "bpm" },
      ],
      selectedChannelIds: ["pressure", "rate"], axisPins: { pressure: "left" as const, rate: "right" as const },
      onAxisPinChange: vi.fn(), onSeek: vi.fn(), onScrubStart: vi.fn(), onScrubEnd: vi.fn(),
    };
    const chartView = (sequence: number, selectedChannelIds = props.selectedChannelIds) =>
      <RecordingChart {...props} selectedChannelIds={selectedChannelIds} currentSequence={sequence} />;
    const { rerender } = render(chartView(0));
    const user = userEvent.setup();
    await screen.findByTestId("chart-option");
    // Click seeks rather than fitting the viewport. Fit page remains explicit.
    expect(screen.getByText(/Click seek · Box zoom X\+Y/)).toHaveTextContent("Alt+wheel Y");
    expect(screen.queryByText(/Dbl-click fit page/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fit page", exact: true })).toBeEnabled();
    const readOption = () => JSON.parse(screen.getByTestId("chart-option").textContent ?? "{}");
    const dom = document.createElement("div");
    const dispatchAction = vi.fn();
    const chart = {
      isDisposed: () => false,
      getDom: () => dom,
      getWidth: () => 800,
      getOption: readOption,
      getModel: () => ({
        getComponent: () => ({ coordinateSystem: { getRect: () => ({ x: 80, y: 40, width: 640, height: 200 }) } }),
      }),
      containPixel: (_finder: unknown, [x, y]: [number, number]) => x > 80 && x < 720 && y >= 40 && y <= 240,
      convertFromPixel: ({ yAxisIndex }: { yAxisIndex?: number }, pixel: number | number[]) =>
        Array.isArray(pixel) ? [1, 12] : yAxisIndex === 0
          ? 10000.04 - (pixel - 40) / 5000 : 15 - (pixel - 40) / 20,
      setOption: vi.fn(), convertToPixel: () => 100,
      dispatchAction,
      on: vi.fn(), off: vi.fn(),
      getZr: () => ({ on: vi.fn(), off: vi.fn() }),
    } as unknown as EChartsType;
    act(() => chartReady.callback?.(chart));
    const wheel = (clientX: number, altKey = false) =>
      fireEvent.wheel(dom, { clientX, clientY: 140, deltaY: -120, altKey });
    await waitFor(() => expect(screen.getByRole("button", { name: "Fit Y" })).toBeEnabled());
    const autoRight = readOption().yAxis[1].max;
    wheel(40);
    await waitFor(() => expect(readOption().yAxis[0].min).toBeDefined());
    const zoomed = readOption().yAxis[0];
    expect(zoomed.min).toBeGreaterThan(10000);
    expect(zoomed.max).toBeLessThan(10000.04);
    expect(readOption().yAxis[1].max).toBe(autoRight);
    expect(dispatchAction).not.toHaveBeenCalled();
    rerender(chartView(1));
    expect(readOption().yAxis[0].min).toBe(zoomed.min);
    wheel(600, true);
    await waitFor(() => expect(readOption().yAxis[1].min).toBeDefined());
    expect(readOption().yAxis[0].min).toBe(zoomed.min);
    await user.click(screen.getByRole("button", { name: "Fit Y" }));
    expect(readOption().yAxis[0].min).toBeUndefined();
    expect(readOption().yAxis[1].max).toBe(autoRight);
    expect(dispatchAction).not.toHaveBeenCalled();
    wheel(400);
    await waitFor(() => {
      expect(readOption().yAxis[0].min).toBeGreaterThan(10000);
      expect(readOption().yAxis[1].min).toBeGreaterThan(5);
    });
    expect(dispatchAction).toHaveBeenCalledWith(expect.objectContaining({ type: "dataZoom", start: expect.any(Number), end: expect.any(Number) }));
    const combinedAxes = readOption().yAxis;
    dispatchAction.mockClear();
    // Chromium may express Shift+wheel as a horizontal wheel delta.
    fireEvent.wheel(dom, { clientX: 400, clientY: 140, deltaX: -120, shiftKey: true });
    expect(dispatchAction).toHaveBeenCalledWith(expect.objectContaining({ type: "dataZoom" }));
    expect(readOption().yAxis).toEqual(combinedAxes);
    dispatchAction.mockClear();
    fireEvent.wheel(dom, { clientX: 400, clientY: 140, deltaY: 120 });
    await waitFor(() => expect(readOption().yAxis[0].max - readOption().yAxis[0].min)
      .toBeGreaterThan(combinedAxes[0].max - combinedAxes[0].min));
    expect(dispatchAction).toHaveBeenCalledWith(expect.objectContaining({ type: "dataZoom" }));
    rerender(chartView(1, ["pressure"]));
    await waitFor(() => expect(Array.isArray(readOption().yAxis)).toBe(false));
    expect(readOption().yAxis.min).toBeUndefined();
    expect(props.onSeek).not.toHaveBeenCalled();
    expect(props.onScrubStart).not.toHaveBeenCalled();
  });

  it("defaults sample tooltips on, preserves cursor and other hints, and respects the master preference", async () => {
    vi.mocked(recordingApi.getSamples).mockResolvedValue({
      sessionId: "recording", start: 0, count: 2, totalSamples: 2,
      samples: [
        { sequence: 0, timestampNanoseconds: "0", channels: { pressure: 1000, rate: 10 } },
        { sequence: 1, timestampNanoseconds: "1", channels: { pressure: 1100, rate: 11 } },
      ],
    });
    const onSeek = vi.fn();
    const props = {
      sessionId: "recording", sampleCount: 2, currentSequence: 0,
      channels: [
        { channelId: "pressure", name: "Pressure", unit: "psi" },
        { channelId: "rate", name: "Rate", unit: "bpm" },
      ],
      selectedChannelIds: ["pressure", "rate"], axisPins: { pressure: "right" as const },
      onAxisPinChange: vi.fn(), onSeek, onScrubStart: vi.fn(), onScrubEnd: vi.fn(),
    };
    const chart = (enabled: boolean) => <TooltipPreferenceProvider enabled={enabled}>
      <RecordingChart {...props} />
    </TooltipPreferenceProvider>;
    const { rerender } = render(chart(true));
    const user = userEvent.setup();
    await screen.findByTestId("chart-option");
    const toggle = screen.getByRole("button", { name: "Chart tooltips" });
    const readOption = () => JSON.parse(screen.getByTestId("chart-option").textContent ?? "{}");
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(readOption().legend.tooltip.show).toBe(true);
    expect(readOption().xAxis.axisPointer.show).toBe(true);

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(readOption().legend.tooltip.show).toBe(true);
    expect(readOption().xAxis.axisPointer.show).toBe(true);
    expect(screen.getByTestId("breakpoint-hit-timeline")).toHaveAttribute("data-tooltips", "true");
    expect(screen.getByText("Current sample: 0")).toBeInTheDocument();

    // Explicit sample inspection is an action, not a hover tooltip.
    fireEvent.contextMenu(screen.getByText("Current sample: 0"), { clientX: 100, clientY: 50 });
    await user.click(await screen.findByRole("menuitem", { name: "Inspect sample values" }));
    expect(screen.getByRole("region", { name: "Inspect sample values" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Close sample inspection" }));

    await user.click(screen.getByRole("button", { name: "Layout: Overlay" }));
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(readOption().xAxis.every((axis: { axisPointer: { show: boolean } }) => axis.axisPointer.show)).toBe(true);
    await user.click(screen.getByRole("button", { name: "Layout: By unit" }));
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(readOption().legend.tooltip.show).toBe(true);
    rerender(chart(false));
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(readOption().legend.tooltip.show).toBe(false);
    expect(readOption().xAxis.axisPointer.show).toBe(true);
    expect(screen.getByTestId("breakpoint-hit-timeline")).toHaveAttribute("data-tooltips", "false");
    rerender(chart(true));
    expect(toggle).toBeEnabled();
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(onSeek).not.toHaveBeenCalled();
  });

  it("hides only sample-value hover details and keeps event hover available while disabled", async () => {
    vi.mocked(recordingApi.getSamples).mockResolvedValue({
      sessionId: "recording", start: 0, count: 3, totalSamples: 3,
      samples: Array.from({ length: 3 }, (_, sequence) => ({
        sequence, timestampNanoseconds: String(sequence), channels: { pressure: 1000 + sequence },
      })),
    });
    const props = {
      sessionId: "recording", sampleCount: 3, currentSequence: 0, showCursor: true,
      channels: [{ channelId: "pressure", name: "Pressure", unit: "psi" }],
      selectedChannelIds: ["pressure"], axisPins: {},
      onAxisPinChange: vi.fn(), onSeek: vi.fn(), onScrubStart: vi.fn(), onScrubEnd: vi.fn(),
      timelineEvents: [
        { sampleSequence: 1, name: "Pump trip", description: "Pump shutdown" },
        { sampleSequence: 2, name: "Pump restart", description: "Pump recovered" },
      ],
    };
    const renderChart = (enabled: boolean) => <TooltipPreferenceProvider enabled={enabled}>
      <RecordingChart {...props} />
    </TooltipPreferenceProvider>;
    const { rerender } = render(renderChart(true));
    const user = userEvent.setup();
    await screen.findByTestId("chart-option");

    // Exercise the actual handlers registered with ZRender. Two event markers
    // are only 5 pixels apart; a regular hover is outside both hit radii.
    const handlers = new Map<string, (event: { offsetX: number; offsetY: number }) => void>();
    const dom = document.createElement("div");
    const dispatchAction = vi.fn();
    const chart = {
      dispatchAction,
      on: vi.fn(), off: vi.fn(),
      isDisposed: () => false,
      getDom: () => dom,
      getOption: () => ({ grid: [{}] }),
      containPixel: () => true,
      convertToPixel: (_finder: unknown, value: number[]) => [95 + value[0] * 5, 100],
      convertFromPixel: () => [0, 1000],
      getZr: () => ({
        on: (event: string, handler: (event: { offsetX: number; offsetY: number }) => void) =>
          handlers.set(event, handler),
        off: (event: string) => handlers.delete(event),
      }),
    } as unknown as EChartsType;
    act(() => chartReady.callback?.(chart));
    const hoverAt = (offsetX: number, offsetY: number) =>
      act(() => handlers.get("mousemove")?.({ offsetX, offsetY }));

    hoverAt(200, 200);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Sequence 0");
    const toggle = screen.getByRole("button", { name: "Chart tooltips" });
    await user.click(toggle);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    hoverAt(200, 200);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    expect(dispatchAction).toHaveBeenLastCalledWith({ type: "updateAxisPointer", currTrigger: "mousemove", x: 200, y: 200 });
    hoverAt(100, 100);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Pump trip");
    expect(screen.getByRole("tooltip")).toHaveTextContent("Pump shutdown");
    expect(screen.getByRole("tooltip")).not.toHaveTextContent("Sequence 0");

    hoverAt(105, 100);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Pump restart");
    expect(screen.getByRole("tooltip")).toHaveTextContent("Pump recovered");
    expect(screen.getByRole("tooltip")).not.toHaveTextContent("Pump trip");

    // Changing the sample-tooltip setting should not clear a latched event.
    await user.click(toggle);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Pump restart");
    hoverAt(100, 100);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Pump trip");
    hoverAt(200, 200);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Sequence 0");

    rerender(renderChart(false));
    hoverAt(100, 100);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    expect(dispatchAction).toHaveBeenLastCalledWith({ type: "updateAxisPointer", currTrigger: "mousemove", x: 100, y: 100 });
    act(() => handlers.get("globalout")?.({ offsetX: 100, offsetY: 100 }));
    expect(dispatchAction).toHaveBeenLastCalledWith({ type: "updateAxisPointer", currTrigger: "leave" });
    expect(props.onSeek).not.toHaveBeenCalled();
  });

  it("preserves sample context-menu access and axis pins when switching layouts", async () => {
    vi.mocked(recordingApi.getSamples).mockResolvedValue({
      sessionId: "recording", start: 0, count: 2, totalSamples: 2,
      samples: [
        { sequence: 0, timestampNanoseconds: "0", channels: { pressure: 1000, rate: 10, other: 12 } },
        { sequence: 1, timestampNanoseconds: "1", channels: { pressure: 1100, rate: 11, other: 14 } },
      ],
    });
    const onAxisPinChange = vi.fn();
    const onSeek = vi.fn();
    const onQuickBookmarkSample = vi.fn();
    const user = userEvent.setup();
    render(<RecordingChart
      sessionId="recording"
      sampleCount={2}
      channels={[
        { channelId: "pressure", name: "Pressure", unit: "psi" },
        { channelId: "rate", name: "Rate", unit: "bpm" },
        { channelId: "other", name: "Other rate", unit: "bpm" },
      ]}
      selectedChannelIds={["pressure", "rate", "other"]}
      axisPins={{ pressure: "right" }}
      onAxisPinChange={onAxisPinChange}
      currentSequence={0}
      onSeek={onSeek}
      onQuickBookmarkSample={onQuickBookmarkSample}
      onScrubStart={vi.fn()}
      onScrubEnd={vi.fn()}
    />);

    await screen.findByTestId("chart-option");
    expect(screen.queryByRole("button", { name: "Sample actions" })).not.toBeInTheDocument();
    const sampleLabel = screen.getByText("Current sample: 0", { exact: true });
    expect(sampleLabel).toHaveAttribute("tabindex", "0");
    sampleLabel.focus();
    await user.keyboard("{F10}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    await user.keyboard("{Shift>}{F10}{/Shift}");
    expect(await screen.findByRole("menuitem", { name: "Bookmark this sample" })).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    sampleLabel.focus();
    fireEvent.keyDown(sampleLabel, { key: "ContextMenu" });
    expect(await screen.findByRole("menuitem", { name: "Bookmark this sample" })).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    fireEvent.contextMenu(sampleLabel, { clientX: 100, clientY: 50 });
    await user.click(await screen.findByRole("menuitem", { name: "Bookmark this sample" }));
    expect(onQuickBookmarkSample).toHaveBeenCalledWith(expect.objectContaining({ sequence: 0, timestampNanoseconds: "0" }));
    expect(onSeek).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    const readOption = () => JSON.parse(screen.getByTestId("chart-option").textContent ?? "{}");
    expect(screen.getByRole("button", { name: "Layout: Overlay" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Configure Y axes" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Layout: Overlay" }));
    expect(screen.getByRole("button", { name: "Layout: By unit" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Configure Y axes" })).toBeDisabled();
    await waitFor(() => expect(readOption().grid).toHaveLength(2));
    expect(readOption().dataZoom[0].xAxisIndex).toEqual([0, 1]);
    await user.click(screen.getByRole("button", { name: "Layout: By unit" }));
    expect(screen.getByRole("button", { name: "Configure Y axes" })).toBeEnabled();
    expect(readOption().series.find((series: { id: string }) => series.id === "pressure").yAxisIndex).toBe(1);
    expect(onAxisPinChange).not.toHaveBeenCalled();
  });
});
