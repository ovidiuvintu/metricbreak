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
  it.each([5949, 10001])("loads the page containing an initial evidence cursor at %s", async (sequence) => {
    vi.mocked(recordingApi.getSamples).mockClear();
    vi.mocked(recordingApi.getSamples).mockImplementation(async (sessionId, start, count) => ({
      sessionId, start, count, totalSamples: 12000,
      samples: Array.from({ length: count }, (_, index) => ({
        sequence: start + index, timestampNanoseconds: String(start + index), channels: { pressure: start + index },
      })),
    }));
    render(<RecordingChart {...props} currentSequence={sequence} showCursor />);
    const start = Math.floor(sequence / 5000) * 5000;
    await expectAxis(start, Math.min(11999, start + 4999));
    expect(screen.getByText(new RegExp(`Current sample: ${sequence.toLocaleString()}`))).toBeInTheDocument();
    expect(recordingApi.getSamples).toHaveBeenNthCalledWith(1, props.sessionId, start, Math.min(5000, 12000 - start));
  });

  it.each([true, false])("rejoins the actual replay page when Play starts from a browsed page (sliding: %s)", async (slidingWindow) => {
    vi.mocked(recordingApi.getSamples).mockImplementation(async (sessionId, start, count) => ({
      sessionId, start, count, totalSamples: 12000,
      samples: Array.from({ length: count }, (_, index) => ({
        sequence: start + index, timestampNanoseconds: String(start + index), channels: { pressure: start + index },
      })),
    }));
    const onSeek = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<RecordingChart {...props} slidingWindow={slidingWindow} onSeek={onSeek} />);
    await expectAxis(0, 4999);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await expectAxis(5000, 9999);
    rerender(<RecordingChart {...props} slidingWindow={slidingWindow} onSeek={onSeek} playbackState="playing" />);
    await expectAxis(0, 4999);
    rerender(<RecordingChart {...props} slidingWindow={slidingWindow} onSeek={onSeek} playbackState="playing" currentSequence={11} />);
    await expectAxis(0, 4999);
    expect(onSeek).not.toHaveBeenCalled();

    // Fixed-page mode allows manual browsing while playing; Fit page is an
    // explicit request to return to the current replay position during Play.
    if (!slidingWindow) {
      await user.click(screen.getByRole("button", { name: "Next" }));
      await expectAxis(5000, 9999);
      await user.click(screen.getByRole("button", { name: "Fit page" }));
      await expectAxis(0, 4999);
      expect(onSeek).not.toHaveBeenCalled();
    }
  });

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

  it("realigns a paused sliding window on reset without seeking or leaving a manually browsed page", async () => {
    vi.mocked(recordingApi.getSamples).mockImplementation(async (sessionId, start, count) => ({
      sessionId, start, count, totalSamples: 12000,
      samples: Array.from({ length: count }, (_, index) => ({
        sequence: start + index, timestampNanoseconds: String(start + index), channels: { pressure: start + index },
      })),
    }));
    const onSeek = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<RecordingChart {...props} onSeek={onSeek} />);
    await expectAxis(0, 4999);

    // Reproduce the reported case: a 5,000-sample window with the replay
    // cursor at 75%, then pause without moving the cursor.
    rerender(<RecordingChart {...props} onSeek={onSeek} currentSequence={4442} playbackState="playing" />);
    await expectAxis(692, 5691);
    rerender(<RecordingChart {...props} onSeek={onSeek} currentSequence={4442} playbackState="paused" />);
    await expectAxis(692, 5691);
    await user.click(screen.getByRole("button", { name: "Fit page" }));
    await expectAxis(0, 4999);
    expect(screen.getByText(/Current sample: 4,442/)).toBeInTheDocument();
    expect(onSeek).not.toHaveBeenCalled();

    // Resetting an explicitly selected, aligned page must not jump to the
    // cursor's page or to the start of the recording.
    await user.click(screen.getByRole("button", { name: "Next" }));
    await expectAxis(5000, 9999);
    await user.click(screen.getByRole("button", { name: "Fit page" }));
    await expectAxis(5000, 9999);
    expect(onSeek).not.toHaveBeenCalled();
  });

  it("realigns a later sliding window to the page containing the cursor", async () => {
    vi.mocked(recordingApi.getSamples).mockImplementation(async (sessionId, start, count) => ({
      sessionId, start, count, totalSamples: 12000,
      samples: Array.from({ length: count }, (_, index) => ({
        sequence: start + index, timestampNanoseconds: String(start + index), channels: { pressure: start + index },
      })),
    }));
    const onSeek = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<RecordingChart {...props} onSeek={onSeek} />);
    await expectAxis(0, 4999);
    rerender(<RecordingChart {...props} onSeek={onSeek} currentSequence={9442} playbackState="playing" />);
    await expectAxis(5692, 10691);
    rerender(<RecordingChart {...props} onSeek={onSeek} currentSequence={9442} playbackState="paused" />);
    await expectAxis(5692, 10691);
    await user.click(screen.getByRole("button", { name: "Fit page" }));
    await expectAxis(5000, 9999);
    expect(onSeek).not.toHaveBeenCalled();
  });
});
