import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AnomalyScanPanel } from "./AnomalyScanPanel";
import { replayApi } from "./replayApi";
import type { AnomalyScanResult } from "./anomalyScanTypes";

vi.mock("./replayApi", () => ({
  replayApi: {
    scanAnomalies: vi.fn(),
  },
}));

const result: AnomalyScanResult = {
  recordingId: "recording-1",
  algorithmVersion: "2.2.0",
  sensitivity: "Balanced",
  samplesAnalyzed: 100,
  numericChannelsAnalyzed: 2,
  suggestions: [{
    id: "suggestion-1",
    scope: "Channel",
    channelId: "channel-1",
    channelName: "Pressure",
    type: "Spike",
    startSequence: 10,
    endSequence: 12,
    triggerSequence: 11,
    startTimestampNanoseconds: 1_000_000_000,
    endTimestampNanoseconds: 3_000_000_000,
    triggerTimestampNanoseconds: 2_000_000_000,
    severityScore: 0.9,
    confidence: 0.8,
    summary: "Pressure: AboveBaseline spike; peak 50 psi.",
    evidenceType: "SpikeEvidence",
    evidence: { peakValue: 50, direction: "AboveBaseline" },
    suggestedBreakpointType: "ConditionalBreakpoint",
    suggestedBreakpoint: { channelId: "channel-1", operator: "GreaterThan", threshold: 25 },
  }],
  totalSuggestionCount: 2,
  maximumSeverity: 0.95,
  truncated: true,
  eligibleSuggestionCount: 2,
  omittedSuggestionCount: 1,
  countsByType: [
    { type: "Spike", eligibleCount: 2, returnedCount: 1 },
    { type: "Flatline", eligibleCount: 0, returnedCount: 0 },
    { type: "StepChange", eligibleCount: 0, returnedCount: 0 },
    { type: "Dropout", eligibleCount: 0, returnedCount: 0 },
  ],
  recordingLevelSuggestionCount: 0,
  returnedRecordingLevelSuggestionCount: 0,
  detectedSuggestionCount: 2,
  channelCountsByType: [
    { type: "Spike", count: 2 }, { type: "Flatline", count: 0 },
    { type: "StepChange", count: 0 }, { type: "Dropout", count: 0 },
  ],
};

const scanAnomalies = vi.mocked(replayApi.scanAnomalies);

describe("AnomalyScanPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("starts the requested post-import scan for the current session", async () => {
    scanAnomalies.mockResolvedValue(result);
    const onInitialScan = vi.fn();
    const onJumpToSample = vi.fn();
    const { rerender } = render(<AnomalyScanPanel sessionId="imported-session" onJumpToSample={onJumpToSample} />);
    expect(scanAnomalies).not.toHaveBeenCalled();

    rerender(<AnomalyScanPanel sessionId="imported-session" onInitialScan={onInitialScan} onJumpToSample={onJumpToSample} />);
    await screen.findByRole("list", { name: "Findings" });
    expect(onInitialScan).toHaveBeenCalledOnce();
    expect(scanAnomalies).toHaveBeenCalledOnce();
    expect(scanAnomalies.mock.calls[0]?.[0]).toBe("imported-session");
    expect(onJumpToSample).not.toHaveBeenCalled();
  });

  it("scans with the selected sensitivity and displays findings, evidence and truncation", async () => {
    const user = userEvent.setup();
    scanAnomalies.mockResolvedValue(result);
    const onJumpToSample = vi.fn();
    const onCreateBreakpoint = vi.fn();
    render(<AnomalyScanPanel sessionId="session-1" timestampOrigin="Elapsed" channels={[{ channelId: "channel-1", name: "Pressure", unit: "psi" }]}
      onCreateBreakpoint={onCreateBreakpoint} onJumpToSample={onJumpToSample} />);

    await user.click(screen.getByText("Sensitivity: Balanced"));
    await user.click(screen.getByRole("combobox", { name: "Sensitivity" }));
    await user.click(screen.getByRole("option", { name: "Sensitive" }));
    await user.click(screen.getByRole("button", { name: "Find anomalies" }));

    expect(await screen.findByText("Pressure · Spike")).toBeInTheDocument();
    expect(screen.getByText(/Showing 1 of 2 matching findings/)).toBeInTheDocument();
    expect(screen.getByText(/Spike: 2 found, 1 shown/)).toBeInTheDocument();
    expect(screen.getByText(/Samples 10–12/)).toBeInTheDocument();
    expect(screen.getByText(/1 s elapsed/)).toBeInTheDocument();
    expect(screen.getByText(/3 s elapsed/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create breakpoint" }));
    expect(onCreateBreakpoint).toHaveBeenCalledWith(expect.objectContaining({ channelId: "channel-1", operator: "GreaterThan", threshold: 25, sourceSessionId: "session-1" }));
    expect(onJumpToSample).not.toHaveBeenCalled();
    expect(scanAnomalies).toHaveBeenCalledTimes(1);
    expect(scanAnomalies).toHaveBeenCalledWith("session-1", "Sensitive", 100, expect.any(AbortSignal), undefined, undefined);

    await user.click(screen.getByRole("button", { name: "Go to event location 11" }));
    expect(onJumpToSample).toHaveBeenCalledExactlyOnceWith(11, "channel-1", { startSequence: 10, endSequence: 12 });

    await user.click(screen.getByText("Details"));
    expect(screen.getByText(/"peakValue": 50/)).toBeInTheDocument();
    expect(onJumpToSample).toHaveBeenCalledTimes(1);
    await user.click(screen.getByText("Pressure: AboveBaseline spike; peak 50 psi."));
    expect(onJumpToSample).toHaveBeenCalledTimes(2);
    const finding = screen.getByRole("button", { name: "Zoom to Pressure Spike at sample 11" });
    finding.focus();
    await user.keyboard("{Enter}");
    expect(onJumpToSample).toHaveBeenLastCalledWith(11, "channel-1", { startSequence: 10, endSequence: 12 });
    expect(onJumpToSample).toHaveBeenCalledTimes(3);
  });

  it("finds anomalies with Balanced defaults without opening settings or scanning on mount", async () => {
    const user = userEvent.setup();
    scanAnomalies.mockResolvedValue(result);
    render(<AnomalyScanPanel sessionId="session-default" onJumpToSample={vi.fn()} />);
    expect(scanAnomalies).not.toHaveBeenCalled();
    expect(screen.getByText("Sensitivity: Balanced").closest("details")).not.toHaveAttribute("open");
    await user.click(screen.getByRole("button", { name: "Find anomalies" }));
    expect(await screen.findByText("Pressure · Spike")).toBeInTheDocument();
    expect(scanAnomalies).toHaveBeenCalledExactlyOnceWith("session-default", "Balanced", 100, expect.any(AbortSignal), undefined, undefined);
  });

  it("navigates recording gaps by exact sequence even with identical timestamps and no channel", async () => {
    const user = userEvent.setup();
    scanAnomalies.mockResolvedValue({ ...result, suggestions: [{ ...result.suggestions[0], scope: "Recording",
      channelId: null, channelName: null, type: "Dropout", triggerSequence: 12,
      startTimestampNanoseconds: 1_000_000_000, endTimestampNanoseconds: 1_000_000_000,
      triggerTimestampNanoseconds: 1_000_000_000, suggestedBreakpoint: null, suggestedBreakpointType: null }] });
    const onJumpToSample = vi.fn();
    render(<AnomalyScanPanel sessionId="session-gap" onJumpToSample={onJumpToSample} />);
    await user.click(screen.getByRole("button", { name: "Find anomalies" }));
    await user.click(await screen.findByRole("button", { name: "Go to event location 12" }));
    expect(onJumpToSample).toHaveBeenCalledExactlyOnceWith(12, undefined, { startSequence: 10, endSequence: 12 });
  });

  it("rescans by type and identifies an empty filtered result", async () => {
    const user = userEvent.setup();
    scanAnomalies.mockResolvedValue({ ...result, suggestions: [], totalSuggestionCount: 0,
      eligibleSuggestionCount: 0, omittedSuggestionCount: 0, maximumSeverity: null, truncated: false,
      countsByType: result.countsByType.map((count) => ({ ...count, eligibleCount: 0, returnedCount: 0 })) });
    render(<AnomalyScanPanel sessionId="session-filter" onJumpToSample={vi.fn()} />);

    await user.click(screen.getByRole("combobox", { name: "Finding type" }));
    await user.click(screen.getByRole("option", { name: "Frozen signal" }));
    await user.click(screen.getByRole("button", { name: "Find anomalies" }));

    expect(await screen.findByText(/No findings match these filters/)).toBeInTheDocument();
    expect(scanAnomalies).toHaveBeenCalledWith("session-filter", "Balanced", 100, expect.any(AbortSignal), "Flatline", undefined);
  });

  it("keeps unsupported findings navigable without a creation action", async () => {
    const user = userEvent.setup();
    scanAnomalies.mockResolvedValue({ ...result, suggestions: [{ ...result.suggestions[0], suggestedBreakpoint: null, suggestedBreakpointType: null }] });
    const onJumpToSample = vi.fn();
    render(<AnomalyScanPanel sessionId="session-unsupported" onJumpToSample={onJumpToSample} onCreateBreakpoint={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Find anomalies" }));
    expect(await screen.findByText("No compatible breakpoint condition is available for this finding.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create breakpoint" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Go to event location 11" }));
    expect(onJumpToSample).toHaveBeenCalledWith(11, "channel-1", { startSequence: 10, endSequence: 12 });
  });

  it("explains step-change evidence and keeps the raw JSON available", async () => {
    const user = userEvent.setup();
    const stepChangeResult: AnomalyScanResult = {
      ...result,
      truncated: false,
      suggestions: [{
        ...result.suggestions[0],
        type: "StepChange",
        evidenceType: "StepChangeEvidence",
        evidence: {
          transitionSequence: 1800,
          confirmationSequence: 1819,
          previousBaseline: 150,
          newBaseline: 0,
          previousMedianAbsoluteDeviation: 0,
          newMedianAbsoluteDeviation: 0,
          percentageDifference: -100,
          normalizedDeviation: null,
          statisticalScale: null,
          scaleMethod: "Unavailable",
          direction: 1,
          samplesPerBaseline: 12,
          persistenceSampleCount: 8,
          persistenceNanoseconds: 19_000_000_000,
          detectionThreshold: 6,
        },
      }],
    };
    scanAnomalies.mockResolvedValue(stepChangeResult);
    render(<AnomalyScanPanel sessionId="session-step" onJumpToSample={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Find anomalies" }));
    await user.click(await screen.findByText("Details"));

    expect(screen.getByText("Pressure · Sudden change")).toBeInTheDocument();
    expect(screen.getByText(/signal level moved down, from 150 to 0 \(-100%\)/)).toBeInTheDocument();
    expect(screen.getByText(/event location 1,800.*8 more samples.*sample 1,819, 19 seconds later/)).toBeInTheDocument();
    expect(screen.getByText(/not enough measurable variation to rate this change.*still shown because it persisted.*not a failure probability/)).toBeInTheDocument();
    await user.click(screen.getByText("Technical details (JSON)"));
    expect(screen.getByText(/"normalizedDeviation": null/)).toBeInTheDocument();
  });

  it("cancels the active scan and suppresses its abort error", async () => {
    const user = userEvent.setup();
    let signal: AbortSignal | undefined;
    scanAnomalies.mockImplementation((_sessionId, _sensitivity, _maximum, requestSignal) => {
      signal = requestSignal;
      return new Promise((_resolve, reject) => {
        requestSignal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      });
    });
    render(<AnomalyScanPanel sessionId="session-2" onJumpToSample={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Find anomalies" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(signal?.aborted).toBe(true);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent(/^Scan cancelled\.$/);
    expect(screen.getByRole("button", { name: "Find anomalies" })).toBeEnabled();
  });

  it("surfaces scan failures", async () => {
    scanAnomalies.mockRejectedValue(new Error("Replay session not found."));
    render(<AnomalyScanPanel sessionId="missing" onJumpToSample={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Find anomalies" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Replay session not found.");
  });
});
