import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ChannelList } from "./ChannelList";

const channels = [
  { channelId: "pressure", name: "Treating pressure", unit: "psi" },
  { channelId: "rate", name: "Slurry rate", unit: "bpm" },
];
const sample = {
  sequence: 10,
  timestampNanoseconds: 10_000_000_000,
  channels: { pressure: 7000, rate: 50 },
};

describe("Values inspector tooltips", () => {
  it("dismisses a tooltip on scroll and allows a new intentional hover", async () => {
    const user = userEvent.setup();
    render(<ChannelList sample={sample} channels={channels} />);
    const list = screen.getByRole("region", { name: "Channel values" });
    const pressure = screen.getByText("Treating pressure");
    await user.hover(pressure);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Treating pressure");

    fireEvent.scroll(list);
    await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
    await user.unhover(pressure);
    const rate = screen.getByText("Slurry rate");
    fireEvent.pointerMove(rate);
    await user.hover(rate);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Slurry rate");
  });

  it("dismisses an open tooltip even when the wheel cannot scroll further", async () => {
    const user = userEvent.setup();
    render(<ChannelList sample={sample} channels={channels} />);
    const pressure = screen.getByText("Treating pressure");
    await user.hover(pressure);
    expect(await screen.findByRole("tooltip")).toBeInTheDocument();
    fireEvent.wheel(pressure, { deltaY: 100 });
    await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
  });
});


describe("Values inspector unit column", () => {
  const mixedChannels = [
    ...channels,
    { channelId: "pumps", name: "Active pump count", unit: "count" },
    { channelId: "running", name: "Pumping state", unit: null },
    { channelId: "ratio", name: "Delivery ratio", unit: "1" },
    { channelId: "blank", name: "Mode", unit: " " },
    { channelId: "frequency", name: "Frequency", unit: "count/min" },
  ];

  it("keeps the shared left-aligned unit column for measured and unitless channels", () => {
    render(<ChannelList sample={sample} channels={mixedChannels} />);
    const list = screen.getByRole("region", { name: "Channel values" });
    expect(list).toHaveStyle({
      display: "grid",
      gridTemplateColumns: "minmax(0, 1fr) fit-content(26%) minmax(0, 4.75rem) max-content",
    });
    const unitLabels = [screen.getByText("psi"), screen.getByText("bpm"), ...screen.getAllByText("unitless"), ...screen.getAllByText("—"), screen.getByText("count/min")];
    expect(unitLabels).toHaveLength(mixedChannels.length);
    for (const label of unitLabels) {
      expect(label.parentElement).toHaveStyle({ textAlign: "left" });
      const row = label.parentElement?.parentElement;
      expect(row?.parentElement).toBe(list);
      expect(row).toHaveStyle({ gridTemplateColumns: "subgrid" });
      expect(row?.children[2]).toBe(label.parentElement);
    }
    expect(mixedChannels[2].unit).toBe("count");
    expect(mixedChannels[3].unit).toBeNull();
  });

  it("shows the same unit column when only unitless and unspecified channels are selected", async () => {
    const user = userEvent.setup();
    render(<ChannelList sample={sample} channels={mixedChannels} selectedChannelIds={["pumps", "running"]} />);
    const list = screen.getByRole("region", { name: "Channel values" });
    expect(screen.getAllByText("unitless")).toHaveLength(1);
    expect(screen.getAllByText("—")).toHaveLength(1);
    expect(list).toHaveStyle({ gridTemplateColumns: "minmax(0, 1fr) fit-content(26%) minmax(0, 4.75rem) max-content" });
    await user.click(screen.getByRole("switch", { name: "Show all channels" }));
    expect(screen.getByText("psi")).toBeInTheDocument();
    expect(screen.getAllByText("unitless")).toHaveLength(2);
    expect(screen.getAllByText("—")).toHaveLength(2);
    expect(list).toHaveStyle({ gridTemplateColumns: "minmax(0, 1fr) fit-content(26%) minmax(0, 4.75rem) max-content" });
  });

  it("retains the recorded unit in the unitless label tooltip", async () => {
    const user = userEvent.setup();
    render(<ChannelList sample={sample} channels={mixedChannels} selectedChannelIds={["pumps"]} />);
    await user.hover(screen.getByText("unitless"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Recorded unit: count");
  });
});
