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
    expect(pressure.parentElement).toHaveStyle({ display: "flex", alignItems: "baseline" });
    expect(screen.getByText("Slurry rate").parentElement).toBe(screen.getByText("bbl/min").parentElement);
    expect(screen.getByRole("group", { name: "Y-axis for Treating pressure" })).toBeInTheDocument();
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
    expect(screen.getAllByText("unitless")).toHaveLength(4);
    expect(screen.getByTitle("Recorded unit: count")).toHaveTextContent("unitless");
    expect(screen.getByText("Active pumps").parentElement).toBe(screen.getByTitle("Recorded unit: count").parentElement);
    expect(screen.getByText("%")).toBeInTheDocument();
    expect(screen.getByText("count/min")).toBeInTheDocument();
    expect(channels[0].unit).toBe("count");
    expect(channels[1].unit).toBeNull();
  });
});
