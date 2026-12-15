import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BreakpointPanel } from "./BreakpointPanel";

describe("breakpoint summaries", () => {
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
