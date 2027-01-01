import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DomainPresentationProvider } from "../../presentation/DomainPresentationProvider";
import { DOMAIN_STORAGE_KEY } from "../../presentation/domainPresentation";
import { RecordingChart } from "./RecordingChart";
import { recordingApi } from "./recordingApi";

vi.mock("echarts-for-react", () => ({
  default: ({ option }: { option: { xAxis: { min: number; max: number } } }) => (
    <div data-testid="chart-axis" data-min={option.xAxis.min} data-max={option.xAxis.max} />
  ),
}));
vi.mock("./BreakpointHitTimeline", () => ({ BreakpointHitTimeline: () => null }));
vi.mock("./useChartCursorSync", () => ({ CURSOR_LABEL_PAGE_HOLD: 128, useChartCursorSync: () => {} }));
vi.mock("./recordingApi", () => ({ recordingApi: { getSamples: vi.fn() } }));

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
});

afterEach(() => {
  localStorage.removeItem(DOMAIN_STORAGE_KEY);
});

const stages = [
  { sampleSequence: 100, name: "First", description: null },
  { sampleSequence: 5200, name: "Second", description: null },
];
const props = {
  sessionId: "recording",
  sampleCount: 16000,
  channels: [{ channelId: "pressure", name: "Pressure", unit: "psi" }],
  selectedChannelIds: ["pressure"],
  axisPins: {},
  onAxisPinChange: vi.fn(),
  currentSequence: 200,
  onSeek: vi.fn(),
  onScrubStart: vi.fn(),
  onScrubEnd: vi.fn(),
  timelineStages: stages,
};

async function expectAxis(min: number, max: number) {
  await waitFor(() => {
    expect(screen.getByTestId("chart-axis")).toHaveAttribute("data-min", String(min));
    expect(screen.getByTestId("chart-axis")).toHaveAttribute("data-max", String(max));
  });
}

describe("recording chart stage view", () => {
  it.each(["general", "frac"] as const)("switches views, pages within a stage, follows stage changes and handles no active stage (%s)", async (domain) => {
    localStorage.setItem(DOMAIN_STORAGE_KEY, domain);
    vi.mocked(recordingApi.getSamples).mockImplementation(async (sessionId, start, count) => ({
      sessionId, start, count, totalSamples: 16000,
      samples: Array.from({ length: count }, (_, index) => ({
        sequence: start + index,
        timestampNanoseconds: String(start + index),
        channels: { pressure: start + index },
      })),
    }));
    const user = userEvent.setup();
    const { rerender } = render(<RecordingChart {...props} />, { wrapper: DomainPresentationProvider });
    await expectAxis(0, 4999);
    await user.click(screen.getByRole("button", { name: "View: Full treatment" }));
    expect(screen.getByRole("button", { name: "View: Current stage" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Current stage: First")).toBeInTheDocument();
    await expectAxis(100, 5099);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await expectAxis(5100, 5199);
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Previous" }));
    await expectAxis(100, 5099);
    rerender(<RecordingChart {...props} currentSequence={5200} />);
    expect(screen.getByText("Current stage: Second")).toBeInTheDocument();
    await expectAxis(5200, 10199);
    rerender(<RecordingChart {...props} currentSequence={0} />);
    expect(screen.getByText("No stage at the replay cursor; showing the full treatment.")).toBeInTheDocument();
    await expectAxis(0, 4999);
    rerender(<RecordingChart {...props} currentSequence={250} />);
    await expectAxis(100, 5099);
    rerender(<RecordingChart {...props} currentSequence={4500} playbackState="playing" />);
    await expectAxis(200, 5199);
    rerender(<RecordingChart {...props} currentSequence={4500} playbackState="paused" />);
    await expectAxis(200, 5199);
    await user.click(screen.getByRole("button", { name: "Fit page" }));
    await expectAxis(100, 5099);
    expect(screen.getByText("Current stage: First")).toBeInTheDocument();
    expect(props.onSeek).not.toHaveBeenCalled();
    rerender(<RecordingChart {...props} currentSequence={5200} playbackState="playing" />);
    expect(screen.getByText("Current stage: Second")).toBeInTheDocument();
    await expectAxis(5200, 10199);
    await user.click(screen.getByRole("button", { name: "View: Current stage" }));
    expect(screen.getByRole("button", { name: "View: Full treatment" })).toHaveAttribute("aria-pressed", "false");
    await expectAxis(5000, 9999);
  });
});
