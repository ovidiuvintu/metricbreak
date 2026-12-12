import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StateTransitionTimeline } from "./StateTransitionTimeline";

const samples = [
  { sequence: 10, timestampNanoseconds: "10", channels: {}, typedChannels: { alarm: { valueType: "Boolean" as const, value: false } } },
  { sequence: 11, timestampNanoseconds: "11", channels: {}, typedChannels: { alarm: { valueType: "Boolean" as const, value: true } } },
];

describe("StateTransitionTimeline", () => {
  it("shows selected state channels and seeks when a state segment is selected", () => {
    const onSeek = vi.fn();
    render(
      <StateTransitionTimeline
        channels={[
          { channelId: "alarm", name: "Alarm active", unit: null, valueType: "Boolean" },
          { channelId: "pressure", name: "Pressure", unit: "psi", valueType: "Numeric" },
        ]}
        selectedChannelIds={["alarm", "pressure"]}
        samples={samples}
        pageStart={10}
        pageEnd={12}
        currentSequence={11}
        plotFrame={null}
        onSeek={onSeek}
      />,
    );

    expect(screen.getByRole("list", { name: "Boolean and categorical state timeline" })).toBeInTheDocument();
    expect(screen.getByRole("listitem", { name: "Alarm active, 1 state changes" })).toBeInTheDocument();
    expect(screen.queryByText("Pressure")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Alarm active: False → True · sample 11" }));
    expect(onSeek).toHaveBeenCalledWith(11);
  });
});
