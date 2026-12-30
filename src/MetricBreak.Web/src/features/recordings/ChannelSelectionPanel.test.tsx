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

describe("channel selection unit labels", () => {
  it("shows units on the same line as channel names even when axis controls are shown", () => {
    render(<ChannelSelectionPanel
      channels={[
        { channelId: "pressure", name: "Treating pressure", unit: "psi" },
        { channelId: "rate", name: "Slurry rate", unit: "bbl/min" },
      ]}
      selectedChannelIds={["pressure"]}
      onSelectionChange={vi.fn()}
      onAxisPinChange={vi.fn()}
    />);
    const pressure = screen.getByText("Treating pressure");
    const pressureUnit = screen.getByText("psi");
    expect(pressure.parentElement).toBe(pressureUnit.parentElement);
    const unitColumn = {
      display: "grid",
      gridTemplateColumns: "minmax(0, 1fr) minmax(0, 3.5rem)",
      alignItems: "baseline",
    };
    expect(pressure.parentElement).toHaveStyle(unitColumn);
    const rate = screen.getByText("Slurry rate");
    expect(rate.parentElement).toBe(screen.getByText("bbl/min").parentElement);
    expect(rate.parentElement).toHaveStyle(unitColumn);

    // Both selected and unselected rows reserve the same axis space, so the
    // unit column stays aligned when a checkbox changes.
    const pressureSlot = screen.getByRole("group", { name: "Y-axis for Treating pressure" }).parentElement;
    const rateSlot = rate.parentElement?.parentElement?.nextElementSibling;
    expect(pressureSlot).toHaveStyle({ flex: "0 0 78px" });
    expect(rateSlot).toHaveStyle({ flex: "0 0 78px" });
    expect(rateSlot).toBeEmptyDOMElement();
  });

  it("reserves axis space only when the inspector supports axis pins", () => {
    const channels = [{ channelId: "pressure", name: "Pressure", unit: "psi" }];
    const props = { channels, onSelectionChange: vi.fn(), onAxisPinChange: vi.fn() };
    const view = render(<ChannelSelectionPanel {...props} selectedChannelIds={["pressure"]} />);
    const selectedSlot = screen.getByRole("group", { name: "Y-axis for Pressure" }).parentElement;
    expect(selectedSlot).toHaveStyle({ flex: "0 0 78px" });
    view.rerender(<ChannelSelectionPanel {...props} selectedChannelIds={[]} />);
    const unselectedSlot = screen.getByText("Pressure").parentElement?.parentElement?.nextElementSibling;
    expect(unselectedSlot).toBe(selectedSlot);
    expect(unselectedSlot).toBeEmptyDOMElement();
    view.rerender(<ChannelSelectionPanel {...props} selectedChannelIds={[]} showAxisControls={false} />);
    expect(screen.getByText("Pressure").parentElement?.parentElement?.nextElementSibling).toBeNull();
  });

  it("displays dimensionless units as unitless without modifying the recorded unit", () => {
    const channels = [
      { channelId: "pumps", name: "Active pumps", unit: "count" },
      { channelId: "flag", name: "Running", unit: null },
      { channelId: "stage", name: "Stage", unit: " " },
      { channelId: "ratio", name: "Ratio", unit: "1" },
      { channelId: "pct", name: "Efficiency", unit: "%" },
      { channelId: "frequency", name: "Frequency", unit: "count/min" },
    ];
    render(<ChannelSelectionPanel channels={channels} selectedChannelIds={[]} onSelectionChange={vi.fn()} />);
    expect(screen.getAllByText("unitless")).toHaveLength(2);
    expect(screen.getAllByTitle("No unit specified")).toHaveLength(2);
    expect(screen.getAllByText("—")).toHaveLength(2);
    expect(screen.getByTitle("Recorded unit: count")).toHaveTextContent("unitless");
    expect(screen.getByText("Active pumps").parentElement).toBe(screen.getByTitle("Recorded unit: count").parentElement);
    expect(screen.getByText("%")).toBeInTheDocument();
    expect(screen.getByText("count/min")).toBeInTheDocument();
    expect(channels[0].unit).toBe("count");
    expect(channels[1].unit).toBeNull();
  });
});
