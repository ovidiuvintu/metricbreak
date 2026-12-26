import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { CompositeBreakpointDialog } from "./CompositeBreakpointDialog";

it("uses every imported channel for a composite rule, even if not plotted", async () => {
  const user = userEvent.setup();
  const onCreate = vi.fn();
  render(<CompositeBreakpointDialog open busy={false} error={null} onClose={vi.fn()} onCreate={onCreate}
    channels={[
      { channelId: "a", name: "Pressure", unit: "psi" },
      { channelId: "b", name: "Rate", unit: "bpm" },
      { channelId: "c", name: "Suction", unit: "psi" },
    ]} plottedChannelIds={["a"]} />);
  const selectors = screen.getAllByRole("combobox", { name: "Channel" });
  await user.click(selectors[0]);
  await user.click(screen.getByRole("option", { name: /Rate.*Not on chart/ }));
  await user.click(selectors[1]);
  await user.click(screen.getByRole("option", { name: /Suction.*Not on chart/ }));
  const thresholds = screen.getAllByRole("spinbutton", { name: "Threshold" });
  await user.type(thresholds[0], "50");
  await user.type(thresholds[1], "15");
  await user.click(screen.getByRole("button", { name: "Create breakpoint" }));
  expect(onCreate).toHaveBeenCalledWith({
    logicalOperator: "And",
    conditions: [
      { channelId: "b", operator: "GreaterThan", threshold: 50 },
      { channelId: "c", operator: "LessThan", threshold: 15 },
    ],
  });
}, 15_000);

it("preserves draft thresholds when channel metadata is refreshed while open", async () => {
  const user = userEvent.setup();
  const props = { open: true, busy: false, error: null, onClose: vi.fn(), onCreate: vi.fn() };
  const channels = [{ channelId: "a", name: "Pressure", unit: "psi" }];
  const { rerender } = render(<CompositeBreakpointDialog {...props} channels={channels} />);
  await user.type(screen.getAllByRole("spinbutton", { name: "Threshold" })[0], "42");
  rerender(<CompositeBreakpointDialog {...props} channels={[{ ...channels[0] }]} />);
  expect(screen.getAllByRole("spinbutton", { name: "Threshold" })[0]).toHaveValue(42);
  rerender(<CompositeBreakpointDialog {...props} open={false} channels={channels} />);
  rerender(<CompositeBreakpointDialog {...props} channels={channels} />);
  expect(screen.getAllByRole("spinbutton", { name: "Threshold" })[0]).toHaveValue(null);
}, 15_000);
