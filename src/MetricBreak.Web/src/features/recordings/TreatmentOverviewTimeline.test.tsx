import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { AnomalyScanResult, AnomalySuggestion } from "./anomalyScanTypes";
import { TreatmentOverviewTimeline } from "./TreatmentOverviewTimeline";
import { buildTreatmentMarkers } from "./treatmentTimelineMarkers";
import { RecordingInspector } from "./RecordingInspector";
import { ReplayControls } from "./ReplayControls";
import { RecordingToolbar } from "./RecordingToolbar";

function finding(sequence: number, id = "a"): AnomalySuggestion {
  return { id, scope: "Channel", channelId: "p", channelName: "Pressure", type: "Spike",
    startSequence: sequence, endSequence: sequence, triggerSequence: sequence,
    startTimestampNanoseconds: 0, endTimestampNanoseconds: 0, triggerTimestampNanoseconds: 0,
    severityScore: 0.8, confidence: 0.8, summary: "Candidate", evidenceType: "Spike", evidence: {},
    suggestedBreakpoint: null, suggestedBreakpointType: null };
}
const result = { suggestions: [finding(701), finding(700, "b")], truncated: true } as AnomalyScanResult;

describe("Treatment overview", () => {
  it("clusters nearby candidates by full treatment position and uses exact samples", () => {
    const markers = buildTreatmentMarkers([finding(701), finding(700, "b"), finding(999, "c"), finding(-1, "d"), finding(1000, "e")], 1000);
    expect(markers.map(m => [m.finding.triggerSequence, m.count])).toEqual([[700, 2], [999, 1]]);
    expect(markers[1].percent).toBe(100);
  });

  it("navigates to an actual candidate without changing the mode or seeking on scan", async () => {
    const onFinding = vi.fn();
    const onSeek = vi.fn();
    const onViewAnomalies = vi.fn();
    const props = { sampleCount: 1000, sequence: 42, busy: false, onFinding, onSeek, onViewAnomalies };
    const { rerender } = render(<TreatmentOverviewTimeline {...props} scan={null} />);
    expect(screen.getByRole("button", { name: "Anomalies not scanned" })).toBeVisible();
    rerender(<TreatmentOverviewTimeline {...props} scan={{ sessionId: "s", result, loading: false, error: null, cancelled: false }} />);
    expect(screen.getByRole("slider", { name: "Treatment position" })).toHaveAttribute("aria-valuenow", "42");
    expect(onSeek).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /sample 700 · 2 nearby candidates/ }));
    expect(onFinding).toHaveBeenCalledWith(finding(700, "b"));
    await userEvent.click(screen.getByRole("button", { name: "2 candidates shown · limited results" }));
    expect(onViewAnomalies).toHaveBeenCalledOnce();
  });
});

describe("Progressive disclosure", () => {
  it("hides advanced replay controls in Inspect but keeps play and stop", () => {
    const noop = vi.fn();
    const props = { currentSequence: 10, sampleCount: 100, busy: false, playbackState: "paused" as const,
      onPlay: noop, onPause: noop, onStop: noop, onStepForward: noop, onStepBackward: noop, onReset: noop, onContinue: noop };
    const { rerender } = render(<ReplayControls {...props} showDebugControls={false} />);
    expect(screen.getByRole("button", { name: "Play" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Stop playback" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Step forward" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Find next hit" })).not.toBeInTheDocument();
    rerender(<ReplayControls {...props} />);
    expect(screen.getByRole("button", { name: "Step forward" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Find next hit" })).toBeVisible();
    expect(screen.getByText("Sequence 10 / 99")).toBeVisible();
  });

  it("keeps stable tab values when the breakpoint editor is hidden", async () => {
    const onChange = vi.fn();
    const props = { activeTab: 1 as const, onTabChange: onChange, channels: "Channel content", breakpoints: "Breakpoint content",
      timeline: "Timeline content", values: "Value content", anomalies: "Anomaly content" };
    const { rerender } = render(<RecordingInspector {...props} showBreakpoints={false} />);
    expect(screen.queryByRole("tab", { name: "Breakpoints" })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Channels" })).toHaveAttribute("aria-selected", "true");
    await userEvent.click(screen.getByRole("tab", { name: "Anomalies" }));
    expect(onChange).toHaveBeenCalledWith(4);
    rerender(<RecordingInspector {...props} />);
    expect(screen.getByRole("tab", { name: "Breakpoints" })).toHaveAttribute("aria-selected", "true");
  });

  it("allows mode selection during playback without invoking replay actions", async () => {
    const onModeChange = vi.fn();
    const noop = vi.fn();
    const props = { recordingName: "Treatment", sampleCount: 100, investigationLabel: null, investigationSaved: false,
      returnToTriage: false, busy: true, saveBusy: false, hasChannels: true, onOpenInvestigation: noop,
      onReturnToTriage: noop, onSaveInvestigation: noop, onRefresh: noop, onAddBreakpoint: noop, onImport: noop, onModeChange };
    const { rerender } = render(<RecordingToolbar {...props} mode="inspect" />);
    const mode = screen.getByRole("group", { name: "Treatment workspace mode" });
    expect(within(mode).getByRole("button", { name: "Inspect" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "Add breakpoint" })).not.toBeInTheDocument();
    await userEvent.click(within(mode).getByRole("button", { name: "Debug" }));
    expect(onModeChange).toHaveBeenCalledWith("debug");
    expect(noop).not.toHaveBeenCalled();
    rerender(<RecordingToolbar {...props} mode="debug" />);
    expect(screen.getByRole("button", { name: "Add breakpoint" })).toBeDisabled();
  });
});
