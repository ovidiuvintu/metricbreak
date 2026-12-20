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
