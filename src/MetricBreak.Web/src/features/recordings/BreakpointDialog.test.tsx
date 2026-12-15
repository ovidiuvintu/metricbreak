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
