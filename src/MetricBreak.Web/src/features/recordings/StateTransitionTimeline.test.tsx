import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { StateTransitionTimeline } from "./StateTransitionTimeline";
import type { ChartSamplingGap } from "./chartSamplingGaps";
const gap: ChartSamplingGap = { classification: "RecordingGap", beforeSequence: 10, afterSequence: 11,
  previousTimestampNanoseconds: "0", nextTimestampNanoseconds: "61000000000", observedIntervalNanoseconds: "61000000000",
  expectedIntervalNanoseconds: "1000000000", estimatedExcessIntervalNanoseconds: "60000000000" };

const samples = [
  { sequence: 10, timestampNanoseconds: "10", channels: {}, typedChannels: { alarm: { valueType: "Boolean" as const, value: false } } },
  { sequence: 11, timestampNanoseconds: "11", channels: {}, typedChannels: { alarm: { valueType: "Boolean" as const, value: true } } },
];

describe("StateTransitionTimeline", () => {
  it("hides state-segment tooltips without disabling segment navigation", async () => {
    const user = userEvent.setup();
    const onSeek = vi.fn();
    const props = {
      channels: [{ channelId: "alarm", name: "Alarm", unit: null, valueType: "Boolean" as const }],
      selectedChannelIds: ["alarm"], samples, pageStart: 10, pageEnd: 12,
      currentSequence: 10, plotFrame: null, onSeek,
    };
    const { rerender } = render(<StateTransitionTimeline {...props} />);
    const segment = screen.getByRole("button", { name: "Alarm: False → True · sample 11" });
    await user.hover(segment);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("False → True");
    rerender(<StateTransitionTimeline {...props} tooltipsEnabled={false} />);
    await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
    await user.click(segment);
    expect(onSeek).toHaveBeenCalledWith(11);
  });

  it("positions narrow discontinuity markers by sequence without changing state-segment seek identities", () => {
    const timeSamples = [0, 1000, 62_000].map((time, index) => ({
      sequence: 10 + index, timestampNanoseconds: String(BigInt(time) * 1_000_000n), channels: {},
      typedChannels: { alarm: { valueType: "Boolean" as const, value: index > 0 } },
    }));
    const onSeek = vi.fn();
    render(<StateTransitionTimeline
      channels={[{ channelId: "alarm", name: "Alarm", unit: null, valueType: "Boolean" }]}
      selectedChannelIds={["alarm"]} samples={timeSamples}
      samplingGaps={[{ ...gap, beforeSequence: 11, afterSequence: 12 }]} pageStart={10} pageEnd={13}
      currentSequence={12} plotFrame={{ left: 100, width: 620, min: 10, max: 12 }} onSeek={onSeek}
    />);
    const marker = screen.getByLabelText("Timestamp gap between samples");
    expect(parseFloat(getComputedStyle(marker).left)).toBe(75);
    expect(getComputedStyle(marker).width).toBe("3px");
    fireEvent.click(screen.getByRole("button", { name: "Alarm: False → True · sample 11" }));
    expect(onSeek).toHaveBeenCalledWith(11);
  });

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
        samplingGaps={[gap]}
        pageStart={10}
        pageEnd={12}
        currentSequence={11}
        plotFrame={null}
        onSeek={onSeek}
      />,
    );

    expect(screen.getByRole("list", { name: "Boolean and categorical state timeline" })).toBeInTheDocument();
    expect(screen.getByRole("listitem", { name: "Alarm active, 1 state changes" })).toBeInTheDocument();
    expect(screen.getByLabelText("Timestamp gap between samples")).toBeInTheDocument();
    expect(screen.queryByText("Pressure")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Alarm active: False → True · sample 11" }));
    expect(onSeek).toHaveBeenCalledWith(11);
  });
});
