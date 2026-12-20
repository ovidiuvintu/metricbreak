import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BreakpointPanel } from "./BreakpointPanel";

describe("breakpoint summaries", () => {
  it("distinguishes a composite derivative from a raw threshold", () => {
    render(<BreakpointPanel channels={[{ channelId: "rate", name: "Rate", unit: "bpm" }]}
      breakpoints={[]} compositeBreakpoints={[{ breakpointId: "composite", isEnabled: true, logicalOperator: "And",
        conditions: [{ channelId: "rate", operator: "LessThan", threshold: -2, stateful: { kind: "RateOfChange" } },
          { channelId: "rate", operator: "GreaterThan", threshold: 10 }] }]}
      loading={false} busy={false} error={null} onAdd={vi.fn()} onAddComposite={vi.fn()}
      onSetEnabled={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText("Rate < -2 /s AND Rate > 10")).toBeInTheDocument();
  });

  it("shows sample and time qualification and navigates the selected breakpoint in either direction", async () => {
    const user = userEvent.setup();
    const onRunTo = vi.fn();
    render(<BreakpointPanel channels={[{ channelId: "pressure", name: "Pressure", unit: "psi" }]}
      breakpoints={[{ breakpointId: "frozen", channelId: "pressure", operator: "Equal", threshold: 0,
        isEnabled: false, stateful: { kind: "Flatline", flatlineTolerance: 0.1,
          minHoldSeconds: 3, minHoldSamples: 8, minWindowSamples: 10 } }]}
      compositeBreakpoints={[]} loading={false} busy={false} error={null}
      onAdd={vi.fn()} onAddComposite={vi.fn()} onSetEnabled={vi.fn()} onDelete={vi.fn()} onRunTo={onRunTo} />);
    expect(screen.getByText(/Frozen signal/)).toHaveTextContent("tolerance 0.1 · hold 3s · hold 8 samples · window 10 samples · Disabled");
    expect(screen.getByRole("switch", { name: "Toggle Pressure == 0" })).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "Previous hit for Pressure == 0" }));
    await user.click(screen.getByRole("button", { name: "Next hit for Pressure == 0" }));
    expect(onRunTo.mock.calls).toEqual([["frozen", "backward"], ["frozen", "forward"]]);
  });
});
