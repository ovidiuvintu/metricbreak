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
