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
  algorithmVersion: "2.1.0",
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
    suggestedBreakpoint: { operator: "GreaterThan", threshold: 25 },
  }],
  totalSuggestionCount: 2,
  maximumSeverity: 0.95,
  truncated: true,
};

const scanAnomalies = vi.mocked(replayApi.scanAnomalies);

describe("AnomalyScanPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("scans with the selected sensitivity and displays findings, evidence and truncation", async () => {
    const user = userEvent.setup();
    scanAnomalies.mockResolvedValue(result);
    const onJumpToSample = vi.fn();
    render(<AnomalyScanPanel sessionId="session-1" timestampOrigin="Elapsed" onJumpToSample={onJumpToSample} />);

    await user.click(screen.getByRole("combobox", { name: "Sensitivity" }));
    await user.click(screen.getByRole("option", { name: "Sensitive" }));
    await user.click(screen.getByRole("button", { name: "Scan recording" }));

    expect(await screen.findByText("Pressure: AboveBaseline spike; peak 50 psi.")).toBeInTheDocument();
    expect(screen.getByText(/Showing 1 of 2 findings/)).toBeInTheDocument();
    expect(screen.getByText(/Samples 10–12/)).toBeInTheDocument();
    expect(screen.getByText(/1 s elapsed/)).toBeInTheDocument();
    expect(screen.getByText(/3 s elapsed/)).toBeInTheDocument();
    expect(screen.getByText("Optional proposal: ConditionalBreakpoint")).toBeInTheDocument();
    expect(scanAnomalies).toHaveBeenCalledWith("session-1", "Sensitive", 100, expect.any(AbortSignal));

    await user.click(screen.getByRole("button", { name: "Jump to sample 11" }));
    expect(onJumpToSample).toHaveBeenCalledExactlyOnceWith(11);

    await user.click(screen.getByText("Evidence · SpikeEvidence"));
    expect(screen.getByText(/"peakValue": 50/)).toBeInTheDocument();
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
          normalizedDeviation: 1_000_000_000_000,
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

    await user.click(screen.getByRole("button", { name: "Scan recording" }));
    await user.click(await screen.findByText("Evidence · StepChangeEvidence"));

    expect(screen.getByText(/baseline changed downward, from 150 to 0 \(-100%\)/)).toBeInTheDocument();
    expect(screen.getByText(/sample 1,800.*8 more samples.*sample 1,819, 19 seconds later/)).toBeInTheDocument();
    expect(screen.getByText(/small numerical floor is used; this very large value is not a probability or confidence score/)).toBeInTheDocument();
    await user.click(screen.getByText("Raw evidence (JSON)"));
    expect(screen.getByText(/"normalizedDeviation": 1000000000000/)).toBeInTheDocument();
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

    await user.click(screen.getByRole("button", { name: "Scan recording" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(signal?.aborted).toBe(true);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("surfaces scan failures", async () => {
    scanAnomalies.mockRejectedValue(new Error("Replay session not found."));
    render(<AnomalyScanPanel sessionId="missing" onJumpToSample={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Scan recording" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Replay session not found.");
  });
});
