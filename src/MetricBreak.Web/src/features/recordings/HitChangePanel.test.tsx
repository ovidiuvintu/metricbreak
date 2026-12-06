import { ThemeProvider, createTheme } from "@mui/material/styles";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EventAnalysis } from "../analysis/analysisTypes";
import { HitChangePanel } from "./HitChangePanel";

const getEvent = vi.hoisted(() => vi.fn());
const getSamples = vi.hoisted(() => vi.fn());

vi.mock("../analysis/analysisApi", () => ({
  analysisApi: { getEvent },
}));

vi.mock("./recordingApi", () => ({
  recordingApi: { getSamples },
}));

function analysis(): EventAnalysis {
  const reading = (value: number) => ({
    valueType: "Numeric",
    numericValue: value,
    booleanValue: null,
    text: null,
  });
  return {
    eventSequence: 15,
    eventTimestampNanoseconds: "15",
    lookbackStartSequence: 15,
    precedingSequence: 14,
    states: [],
    firstMoves: [],
    conditionRuns: [],
    immediateChanges: [
      {
        channelId: "noise",
        name: "Noise",
        unit: null,
        previousSequence: 14,
        eventSequence: 15,
        previous: reading(1),
        current: reading(2),
      },
      {
        channelId: "pressure",
        name: "Pressure",
        unit: "psi",
        previousSequence: 14,
        eventSequence: 15,
        previous: reading(100),
        current: reading(200),
      },
    ],
  };
}

describe("HitChangePanel", () => {
  beforeEach(() => {
    getEvent.mockReset();
    getSamples.mockReset();
    getEvent.mockResolvedValue(analysis());
    getSamples.mockResolvedValue({
      samples: [{ sequence: 14, timestampNanoseconds: "1400", channels: {} }],
    });
  });

  it("stays collapsed until opened, then shows the watched change and can jump or bookmark it", async () => {
    const user = userEvent.setup();
    const onJump = vi.fn();
    const onBookmark = vi.fn();
    render(
      <ThemeProvider theme={createTheme()}>
        <HitChangePanel
          sessionId="session-1"
          hitSequence={15}
          breakpointChannelIds={["pressure"]}
          watchedChannelIds={["pressure", "rate"]}
          onJumpToSample={onJump}
          onBookmark={onBookmark}
        />
      </ThemeProvider>,
    );

    expect(getEvent).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /What changed before this hit/ }));

    expect(await screen.findByText("Pressure (psi): 100 → 200")).toBeInTheDocument();
    expect(screen.queryByText(/Noise/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Rate/)).not.toBeInTheDocument();
    expect(getEvent).toHaveBeenCalledWith("session-1", 15, 0);

    await user.click(screen.getByRole("button", { name: "Previous sample" }));
    expect(onJump).toHaveBeenCalledWith(14);

    await user.click(screen.getByRole("button", { name: "Bookmark the change" }));
    await waitFor(() => {
      expect(onBookmark).toHaveBeenCalledWith({
        sequence: 14,
        timestampNanoseconds: "1400",
        title: "Before sample 15",
        annotation: "Pressure (psi): 100 → 200",
      });
    });
  });
});
