import type { ComponentProps } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RecordingChartToolbar } from "./RecordingChartToolbar";

function createProps(): ComponentProps<typeof RecordingChartToolbar> {
  return {
    sampleCount: 2,
    currentSequence: 0,
    currentTimestampNanoseconds: "1798632000000000000",
    timestampOrigin: "Unix",
    onCursorContextMenu: vi.fn(),
    selectedChannelIds: ["pressure", "rate"],
    hasRightAxis: true,
    axisPins: { pressure: "right" },
    onClearAxisPins: vi.fn(),
    onAxisPinChange: vi.fn(),
    channels: [
      { channelId: "pressure", name: "Pressure", unit: "psi" },
      { channelId: "rate", name: "Rate", unit: "bpm" },
    ],
    samples: [
      { sequence: 0, timestampNanoseconds: "0", channels: { pressure: 1000, rate: 10 } },
      { sequence: 1, timestampNanoseconds: "1", channels: { pressure: 1100, rate: 11 } },
    ],
    rightAxisSet: new Set(["pressure"]),
    loading: false,
    handleZoomOut: vi.fn(),
    handleZoomIn: vi.fn(),
    handleZoomToReplay: vi.fn(),
    handleResetZoom: vi.fn(),
    handleResetYZoom: vi.fn(),
    yZoomAvailable: true,
    yZoomActive: false,
    chartTooltipsEnabled: true,
    chartTooltipsAvailable: true,
    onToggleChartTooltips: vi.fn(),
    stageView: false,
    onStageViewChange: vi.fn(),
    stackedByUnit: false,
    onStackedByUnitChange: vi.fn(),
  };
}

describe("recording chart toolbar", () => {
  it("groups related controls, shortens visible labels and keeps the original accessible names and actions", async () => {
    const user = userEvent.setup();
    const props = createProps();
    render(<RecordingChartToolbar {...props} />);
    const toolbar = within(screen.getByRole("group", { name: "Recording chart toolbar" }));
    const view = within(toolbar.getByRole("group", { name: "Chart view" }));
    const yAxis = within(toolbar.getByRole("group", { name: "Y-axis controls" }));
    const xAxis = within(toolbar.getByRole("group", { name: "X-axis navigation" }));
    const scope = view.getByRole("button", { name: "View: Full treatment" });
    const layout = view.getByRole("button", { name: "Layout: Overlay" });
    expect(scope).toHaveTextContent(/^Full treatment$/);
    expect(layout).toHaveTextContent(/^Overlay$/);
    expect(yAxis.getByRole("button", { name: "Configure Y axes" })).toHaveTextContent("Y Axes: 2");
    expect(toolbar.getByText(/Current sample: 0 · /)).toBeVisible();

    await user.click(scope);
    expect(props.onStageViewChange).toHaveBeenCalledWith(true);
    await user.click(layout);
    expect(props.onStackedByUnitChange).toHaveBeenCalledWith(true);
    await user.click(yAxis.getByRole("button", { name: "Fit Y" }));
    expect(props.handleResetYZoom).toHaveBeenCalledOnce();
    await user.click(xAxis.getByRole("button", { name: "Zoom out" }));
    await user.click(xAxis.getByRole("button", { name: "Zoom in" }));
    await user.click(xAxis.getByRole("button", { name: "Zoom to replay cursor" }));
    await user.click(xAxis.getByRole("button", { name: "Fit page" }));
    expect(props.handleZoomOut).toHaveBeenCalledOnce();
    expect(props.handleZoomIn).toHaveBeenCalledOnce();
    expect(props.handleZoomToReplay).toHaveBeenCalledOnce();
    expect(props.handleResetZoom).toHaveBeenCalledOnce();
    expect(xAxis.queryByRole("button", { name: "Chart tooltips" })).not.toBeInTheDocument();
    const tooltip = toolbar.getByRole("button", { name: "Chart tooltips" });
    expect(tooltip).toHaveAttribute("aria-pressed", "true");
    await user.click(tooltip);
    expect(props.onToggleChartTooltips).toHaveBeenCalledOnce();
  });

  it("preserves axis assignment menu, selected modes and disabled controls", async () => {
    const user = userEvent.setup();
    const props = createProps();
    const { rerender } = render(<RecordingChartToolbar {...props} />);
    await user.click(screen.getByRole("button", { name: "Configure Y axes" }));
    const menu = await screen.findByRole("menu", { name: "Channels plotted on right Y axis" });
    await user.click(within(menu).getByRole("menuitem", { name: /Pressure/ }));
    expect(props.onAxisPinChange).toHaveBeenCalledWith("pressure", "left");
    await user.click(within(menu).getByRole("menuitem", { name: "Reset all axes to auto" }));
    expect(props.onClearAxisPins).toHaveBeenCalledOnce();

    rerender(<RecordingChartToolbar {...props} stageView stackedByUnit loading
      chartTooltipsEnabled={false} chartTooltipsAvailable={false} />);
    expect(screen.getByRole("button", { name: "View: Current stage" })).toHaveTextContent(/^Current stage$/);
    expect(screen.getByRole("button", { name: "View: Current stage" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Layout: By unit" })).toHaveTextContent(/^By unit$/);
    expect(screen.getByRole("button", { name: "Layout: By unit" })).toHaveAttribute("aria-pressed", "true");
    for (const name of ["Configure Y axes", "Fit Y", "Zoom out", "Zoom in", "Zoom to replay cursor", "Fit page", "Chart tooltips"]) {
      expect(screen.getByRole("button", { name })).toBeDisabled();
    }
  });
});
