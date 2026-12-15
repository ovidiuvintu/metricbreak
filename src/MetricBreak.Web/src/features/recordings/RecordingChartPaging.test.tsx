import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { RecordingChart } from "./RecordingChart";
import { recordingApi } from "./recordingApi";

const renderedOptions = vi.hoisted(() => new Set<unknown>());
vi.mock("echarts-for-react", () => ({
  default: ({ option }: { option: { xAxis: { min: number; max: number } } }) => {
    renderedOptions.add(option);
    return <div data-testid="chart-axis" data-min={option.xAxis.min} data-max={option.xAxis.max} />;
  },
}));
vi.mock("./BreakpointHitTimeline", () => ({ BreakpointHitTimeline: () => null }));
vi.mock("./useChartCursorSync", () => ({ CURSOR_LABEL_PAGE_HOLD: 128, useChartCursorSync: () => {} }));
vi.mock("./recordingApi", () => ({ recordingApi: { getSamples: vi.fn() } }));

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});

const props = {
  sessionId: "recording",
  sampleCount: 12000,
  channels: [{ channelId: "pressure", name: "Pressure", unit: "psi" }],
  selectedChannelIds: ["pressure"],
  axisPins: {},
  onAxisPinChange: vi.fn(),
  currentSequence: 10,
  onSeek: vi.fn(),
  onScrubStart: vi.fn(),
  onScrubEnd: vi.fn(),
};

async function expectAxis(min: number, max: number) {
  await waitFor(() => {
    expect(screen.getByTestId("chart-axis")).toHaveAttribute("data-min", String(min));
    expect(screen.getByTestId("chart-axis")).toHaveAttribute("data-max", String(max));
  });
}

describe("recording chart paging", () => {
  it("keeps manual paging separate from the replay cursor and resumes following on a later page", async () => {
    vi.mocked(recordingApi.getSamples).mockImplementation(async (sessionId, start, count) => ({
      sessionId, start, count, totalSamples: 12000,
      samples: Array.from({ length: count }, (_, index) => ({
        sequence: start + index, timestampNanoseconds: String(start + index), channels: { pressure: start + index },
      })),
    }));
    const user = userEvent.setup();
    const { rerender } = render(<RecordingChart {...props} />);
    await expectAxis(0, 4999);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await expectAxis(5000, 9999);
    expect(props.onSeek).not.toHaveBeenCalled();
    const optionsBeforeCursorMove = renderedOptions.size;
    rerender(<RecordingChart {...props} currentSequence={11} />);
    await expectAxis(5000, 9999);
    expect(renderedOptions.size).toBe(optionsBeforeCursorMove);
    rerender(<RecordingChart {...props} currentSequence={10001} />);
    await expectAxis(10000, 11999);
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Previous" }));
    await expectAxis(5000, 9999);
    expect(props.onSeek).not.toHaveBeenCalled();
  });
});
