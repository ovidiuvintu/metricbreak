import { ThemeProvider, createTheme } from "@mui/material/styles";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BookmarkSpanChart, bookmarkSampleWindow } from "./BookmarkSpanChart";

const getSamples = vi.hoisted(() => vi.fn());
const getRecordingSamples = vi.hoisted(() => vi.fn());

vi.mock("../recordings/recordingApi", () => ({
  recordingApi: { getSamples },
}));

vi.mock("../recordings/recordingCatalogApi", () => ({
  recordingCatalogApi: { getSamples: getRecordingSamples },
}));

vi.mock("echarts-for-react", () => ({
  default: ({ option }: { option: { series: { name: string }[] } }) => (
    <div data-testid="span-chart">{option.series.map((series) => series.name).join(",")}</div>
  ),
}));

describe("bookmarkSampleWindow", () => {
  it("keeps a short span around the sample", () => {
    expect(bookmarkSampleWindow(100, 10_000)).toEqual({ start: 60, count: 51 });
  });

  it("clamps the span to the recording", () => {
    expect(bookmarkSampleWindow(1, 3)).toEqual({ start: 0, count: 3 });
  });
});

describe("BookmarkSpanChart", () => {
  beforeEach(() => {
    getSamples.mockReset();
    getRecordingSamples.mockReset();
  });

  it("loads the zoomed span and draws the selected channels", async () => {
    getSamples.mockResolvedValue({
      sessionId: "session",
      start: 0,
      count: 3,
      totalSamples: 3,
      samples: [
        { sequence: 0, timestampNanoseconds: "0", channels: { pressure: 100, rate: 1 } },
        { sequence: 1, timestampNanoseconds: "1", channels: { pressure: 8601, rate: 2 } },
        { sequence: 2, timestampNanoseconds: "2", channels: { pressure: 8500, rate: 1.5 } },
      ],
    });

    render(
      <ThemeProvider theme={createTheme()}>
        <BookmarkSpanChart
          sessionId="session"
          sampleSequence={1}
          sampleCount={3}
          channels={[
            { channelId: "pressure", name: "Pressure", yAxisIndex: 1 },
            { channelId: "rate", name: "Rate", yAxisIndex: 0 },
          ]}
        />
      </ThemeProvider>,
    );

    expect(await screen.findByLabelText("Span around sample 1")).toBeInTheDocument();
    await waitFor(() => {
      expect(getSamples).toHaveBeenCalledWith("session", 0, 3);
    });
    expect(screen.getByTestId("span-chart")).toHaveTextContent("Pressure,Rate");
  });

  it("loads the span from the saved recording when no session is open", async () => {
    getRecordingSamples.mockResolvedValue({
      recordingId: "recording",
      start: 0,
      count: 3,
      totalSamples: 3,
      channels: [
        { channelId: "pressure", name: "Pressure", unit: "psi" },
        { channelId: "rate", name: "Rate", unit: null },
      ],
      samples: [
        { sequence: 0, timestampNanoseconds: "0", channels: { pressure: 100, rate: 1 } },
        { sequence: 1, timestampNanoseconds: "1", channels: { pressure: 8601, rate: 2 } },
        { sequence: 2, timestampNanoseconds: "2", channels: { pressure: 8500, rate: 1.5 } },
      ],
    });

    render(
      <ThemeProvider theme={createTheme()}>
        <BookmarkSpanChart
          recordingId="recording"
          sampleSequence={1}
          sampleCount={3}
          channelNames={["Pressure", "Rate"]}
          rightAxisNames={["Pressure"]}
        />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(getRecordingSamples).toHaveBeenCalledWith("recording", 0, 3);
    });
    expect(getSamples).not.toHaveBeenCalled();
    expect(await screen.findByTestId("span-chart")).toHaveTextContent("Pressure,Rate");
  });

  it("loads the window saved on the bookmark", async () => {
    getRecordingSamples.mockResolvedValue({
      recordingId: "recording",
      start: 20,
      count: 5,
      totalSamples: 1000,
      channels: [{ channelId: "pressure", name: "Pressure", unit: "psi" }],
      samples: [
        { sequence: 20, timestampNanoseconds: "20", channels: { pressure: 100 } },
        { sequence: 22, timestampNanoseconds: "22", channels: { pressure: 8601 } },
        { sequence: 24, timestampNanoseconds: "24", channels: { pressure: 8500 } },
      ],
    });

    render(
      <ThemeProvider theme={createTheme()}>
        <BookmarkSpanChart
          recordingId="recording"
          sampleSequence={22}
          sampleCount={1000}
          windowStart={20}
          windowCount={5}
          channelNames={["Pressure"]}
          rightAxisNames={["Pressure"]}
        />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(getRecordingSamples).toHaveBeenCalledWith("recording", 20, 5);
    });
    expect(getSamples).not.toHaveBeenCalled();
  });
});
