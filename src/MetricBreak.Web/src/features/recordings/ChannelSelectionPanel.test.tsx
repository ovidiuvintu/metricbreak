import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ChannelSelectionPanel } from "./ChannelSelectionPanel";

describe("channel selection accessibility", () => {
  it("allows keyboard selection by channel identity without removing an existing duplicate-name channel", async () => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    render(<ChannelSelectionPanel channels={[{ channelId: "first", name: "Pressure", unit: "psi" }, { channelId: "second", name: "Pressure", unit: "psi" }]}
      selectedChannelIds={["first"]} onSelectionChange={onSelectionChange} />);
    const [first, second] = screen.getAllByRole<HTMLInputElement>("checkbox", { name: /^Pressure$/ });
    expect(first).toBeChecked();
    expect(second).not.toBeChecked();
    expect(second.tabIndex).toBe(0);
    second.focus();
    await user.keyboard(" ");
    expect(onSelectionChange).toHaveBeenCalledExactlyOnceWith(["first", "second"]);
  });
});
