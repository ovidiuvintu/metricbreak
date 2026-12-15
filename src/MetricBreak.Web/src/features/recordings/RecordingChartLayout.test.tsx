import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { RecordingChart } from "./RecordingChart";
import { recordingApi } from "./recordingApi";

vi.mock("echarts-for-react", () => ({
  default: ({ option }: { option: unknown }) => <pre data-testid="chart-option">{JSON.stringify(option)}</pre>,
}));
vi.mock("./BreakpointHitTimeline", () => ({ BreakpointHitTimeline: () => null }));
vi.mock("./useChartCursorSync", () => ({ CURSOR_LABEL_PAGE_HOLD: 128, useChartCursorSync: () => {} }));
vi.mock("./recordingApi", () => ({ recordingApi: { getSamples: vi.fn() } }));

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});

describe("recording chart layout", () => {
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
