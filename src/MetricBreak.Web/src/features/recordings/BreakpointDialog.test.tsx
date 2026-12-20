import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BreakpointDialog } from "./BreakpointDialog";

function props() {
  return { open: true, busy: false, channels: [{ channelId: "a", name: "Pressure", unit: null }],
    onClose: vi.fn(), onCreate: vi.fn().mockResolvedValue(undefined), onCreateFrozenRow: vi.fn(),
    onCreateMissingData: vi.fn().mockResolvedValue(undefined), onCreateTimeline: vi.fn() };
}

describe("BreakpointDialog anomaly drafts", () => {
  it("edits proposed thresholds and sample holds before explicit creation", async () => {
    const user = userEvent.setup();
    const callbacks = props();
    render(<BreakpointDialog {...callbacks} draft={{ channelId: "a", operator: "GreaterThan", threshold: 25,
      stateful: { kind: "None", minHoldSamples: 8 }, caption: "Review before saving." }} />);
    expect(callbacks.onCreate).not.toHaveBeenCalled();
    const threshold = screen.getByRole("spinbutton", { name: "Threshold" });
    await user.clear(threshold);
    await user.type(threshold, "30");
    const samples = screen.getByRole("spinbutton", { name: "Minimum hold samples" });
    await user.clear(samples);
    await user.type(samples, "5");
    await user.click(screen.getByRole("button", { name: "Create Breakpoint" }));
    expect(callbacks.onCreate).toHaveBeenCalledWith(expect.objectContaining({ channelId: "a", threshold: 30, stateful: expect.objectContaining({ minHoldSamples: 5 }) }));
  });
  it("prefills missing-data proposals and cancelling does not submit", async () => {
    const user = userEvent.setup();
    const callbacks = props();
    render(<BreakpointDialog {...callbacks} draft={{ missing: { channelId: "a", minimumSeconds: 7 } }} />);
    expect(screen.getByDisplayValue("7")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(callbacks.onClose).toHaveBeenCalledOnce();
    expect(callbacks.onCreateMissingData).not.toHaveBeenCalled();
  });
  it("keeps edited values when creation fails and blocks pending submission", async () => {
    const user = userEvent.setup();
    const callbacks = props();
    const draft = { channelId: "a", operator: "GreaterThan" as const, threshold: 25 };
    const { rerender } = render(<BreakpointDialog {...callbacks} draft={draft} />);
    await user.clear(screen.getByRole("spinbutton", { name: "Threshold" }));
    await user.type(screen.getByRole("spinbutton", { name: "Threshold" }), "40");
    rerender(<BreakpointDialog {...callbacks} draft={draft} error="Invalid condition" busy />);
    expect(screen.getByRole("alert")).toHaveTextContent("Invalid condition");
    expect(screen.getByRole("spinbutton", { name: "Threshold" })).toHaveValue(40);
    expect(screen.getByRole("button", { name: "Create Breakpoint" })).toBeDisabled();
  });
});

describe("BreakpointDialog channel visibility", () => {
  const channels = [
    { channelId: "a", name: "Pressure", unit: "psi" },
    { channelId: "b", name: "Rate", unit: "bpm" },
    { channelId: "c", name: "Hydraulic horsepower", unit: "hhp" },
  ];

  it("can create a threshold with hold on an unplotted channel", async () => {
    const user = userEvent.setup();
    const callbacks = props();
    render(<BreakpointDialog {...callbacks} channels={channels} plottedChannelIds={["a"]} />);
    await user.click(screen.getAllByRole("combobox")[1]);
    expect(screen.getByRole("option", { name: /Pressure/ })).not.toHaveTextContent("Not on chart");
    const option = screen.getByRole("option", { name: /Hydraulic horsepower.*Not on chart/ });
    await user.click(option);
    await user.type(screen.getByRole("spinbutton", { name: "Threshold" }), "1500");
    await user.type(screen.getByRole("spinbutton", { name: "Minimum hold samples" }), "3");
    await user.click(screen.getByRole("button", { name: "Create Breakpoint" }));
    expect(callbacks.onCreate).toHaveBeenCalledWith(expect.objectContaining({
      channelId: "c", threshold: 1500, stateful: expect.objectContaining({ minHoldSamples: 3 }),
    }));
  }, 15_000);

  it("can select a hidden channel for missing data with no plots", async () => {
    const user = userEvent.setup();
    const callbacks = props();
    render(<BreakpointDialog {...callbacks} channels={channels} plottedChannelIds={[]} />);
    await user.click(screen.getAllByRole("combobox")[0]);
    await user.click(screen.getByRole("option", { name: "Missing data" }));
    await user.click(screen.getAllByRole("combobox")[1]);
    await user.click(screen.getByRole("option", { name: /Rate empty.*Not on chart/ }));
    const seconds = screen.getByRole("spinbutton", { name: "Longer than (seconds)" });
    await user.clear(seconds);
    await user.type(seconds, "5");
    await user.click(screen.getByRole("button", { name: "Create Breakpoint" }));
    expect(callbacks.onCreateMissingData).toHaveBeenCalledWith(expect.objectContaining({
      channelId: "b", minimumSeconds: 5,
    }));
  }, 15_000);
});
