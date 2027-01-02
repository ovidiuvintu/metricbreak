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

  it("defaults to server episodes and preserves individual evidence, promotion and navigation", async () => {
    const user = userEvent.setup();
    const spike = result.suggestions[0];
    const dropout = { ...spike, id: "dropout-rate", channelId: "channel-2", channelName: "Rate",
      type: "Dropout", startSequence: 12, endSequence: 15, triggerSequence: 15,
      evidenceType: "ChannelDropoutEvidence", evidence: { invalidSampleCount: 4 },
      suggestedBreakpointType: null, suggestedBreakpoint: null };
    const episode = { id: "episode-1", startSequence: 10, endSequence: 15,
      startTimestampNanoseconds: 1_000_000_000, endTimestampNanoseconds: 6_000_000_000,
      maximumSeverity: 0.9, channels: [{ channelId: "channel-1", channelName: "Pressure" }, { channelId: "channel-2", channelName: "Rate" }],
      containsRecordingLevelFinding: false, findingCount: 2, findings: [spike, dropout] };
    scanAnomalies.mockResolvedValue({ ...result, episodeGrouping: {
      policyVersion: "1", processingLimit: 10_000, eligibleFindingCount: 2, processedFindingCount: 2,
      processingOmittedFindingCount: 0, totalEpisodeCount: 1, returnedEpisodeCount: 1,
      displayOmittedEpisodeCount: 0, returnedFindingCount: 2, displayOmittedFindingCount: 0, episodes: [episode] } });
    const onJumpToSample = vi.fn();
    const onCreateBreakpoint = vi.fn();
    const onBookmark = vi.fn();
    render(<AnomalyScanPanel sessionId="episode-session" timestampOrigin="Elapsed"
      channels={[{ channelId: "channel-1", name: "Pressure", unit: "psi" }]}
      onJumpToSample={onJumpToSample} onCreateBreakpoint={onCreateBreakpoint} onBookmark={onBookmark} />);
    await user.click(screen.getByRole("button", { name: "Find anomalies" }));
    expect(await screen.findByRole("list", { name: "Anomaly episodes" })).toBeInTheDocument();
    expect(screen.getByText("2 findings · 2 channels · Multiple channels · Max severity 90%")).toBeInTheDocument();
    expect(screen.getByText("Affected channels: Pressure, Rate")).toBeInTheDocument();
    expect(screen.getByText(/Temporal correlation does not establish a root cause/)).toBeInTheDocument();
    expect(screen.queryByText("Pressure · Spike")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Go to episode start" }));
    await user.click(screen.getByRole("button", { name: "Go to episode end" }));
    expect(onJumpToSample.mock.calls).toEqual([[10, undefined, { startSequence: 10, endSequence: 15 }],
      [15, undefined, { startSequence: 10, endSequence: 15 }]]);
    await user.click(screen.getByRole("button", { name: "Expand episode at sample 10" }));
    expect(screen.getByText("Pressure · Spike")).toBeInTheDocument();
    expect(screen.getByText("Rate · Missing data")).toBeInTheDocument();
    await user.click(screen.getAllByText("Details")[0]);
    expect(screen.getByText(/"peakValue": 50/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create breakpoint" }));
    expect(onCreateBreakpoint).toHaveBeenCalledWith(expect.objectContaining({ channelId: "channel-1", sourceSessionId: "episode-session" }));
    await user.click(screen.getAllByRole("button", { name: "Bookmark anomaly" })[1]);
    expect(onBookmark).toHaveBeenCalledWith(dropout);
    await user.click(screen.getByRole("button", { name: "Go to event location 15" }));
    expect(onJumpToSample).toHaveBeenLastCalledWith(15, "channel-2", { startSequence: 12, endSequence: 15 });
    await user.click(screen.getByRole("button", { name: "Individual findings" }));
    expect(screen.getByRole("list", { name: "Findings" })).toBeInTheDocument();
    expect(screen.queryByText("Rate · Missing data")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Episodes" }));
    expect(screen.getByRole("list", { name: "Anomaly episodes" })).toBeInTheDocument();
    expect(scanAnomalies).toHaveBeenCalledTimes(1);
  });

  it("reports processing and display omissions independently", async () => {
    const user = userEvent.setup();
    scanAnomalies.mockResolvedValue({ ...result, episodeGrouping: {
      policyVersion: "1", processingLimit: 10_000, eligibleFindingCount: 10_200, processedFindingCount: 10_000,
      processingOmittedFindingCount: 200, totalEpisodeCount: 150, returnedEpisodeCount: 100,
      displayOmittedEpisodeCount: 50, returnedFindingCount: 8_000, displayOmittedFindingCount: 2_000, episodes: [] } });
    render(<AnomalyScanPanel sessionId="truncated-episodes" onJumpToSample={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Find anomalies" }));
    expect(await screen.findByText(/Processing limit: 200 findings were not grouped/)).toBeInTheDocument();
    expect(screen.getByText(/Display limit: 50 episodes/)).toBeInTheDocument();
    expect(screen.getByText(/8,000 findings shown/)).toBeInTheDocument();
  });

  it("does not mount large episode children until expanded and reveals all in bounded batches", async () => {
    const findings = Array.from({ length: 51 }, (_, index) => ({
      ...result.suggestions[0], id: `large-${index}`, summary: `Finding ${index}`,
    }));
    scanAnomalies.mockResolvedValue({ ...result, episodeGrouping: {
      policyVersion: "1", processingLimit: 10_000, eligibleFindingCount: 51, processedFindingCount: 51,
      processingOmittedFindingCount: 0, totalEpisodeCount: 1, returnedEpisodeCount: 1,
      displayOmittedEpisodeCount: 0, returnedFindingCount: 51, displayOmittedFindingCount: 0,
      episodes: [{ id: "large", startSequence: 10, endSequence: 12, startTimestampNanoseconds: 1_000_000_000,
        endTimestampNanoseconds: 3_000_000_000, maximumSeverity: 0.9,
        channels: [{ channelId: "channel-1", channelName: "Pressure" }], containsRecordingLevelFinding: false,
        findingCount: findings.length, findings }] } });
    render(<AnomalyScanPanel sessionId="large-episode" onJumpToSample={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Find anomalies" }));
    const expand = await screen.findByRole("button", { name: "Expand episode at sample 10" });
    // Check DOM mounting, including hidden content, rather than repeatedly computing
    // accessible names for every button in up to 51 full MUI finding cards.
    const mountedFindings = () => screen.queryByLabelText("Episode findings");
    expect(mountedFindings()).not.toBeInTheDocument();
    fireEvent.click(expand);
    expect(expand).toHaveAttribute("aria-expanded", "true");
    const findingsList = screen.getByRole("list", { name: "Episode findings" });
    expect(findingsList.children).toHaveLength(50);
    expect(findingsList.querySelectorAll('button[aria-label^="Zoom to "]')).toHaveLength(50);
    expect(screen.queryByText("Finding 50")).not.toBeInTheDocument();

    const showMore = screen.getByText("Show more findings (1 remaining)", { selector: "button" });
    fireEvent.click(showMore);
    expect(findingsList.children).toHaveLength(51);
    expect(findingsList.querySelectorAll('button[aria-label^="Zoom to "]')).toHaveLength(51);
    expect(screen.getByText("Finding 50")).toBeInTheDocument();
    expect(showMore).not.toBeInTheDocument();

    // The same disclosure button changes its accessible name when expanded.
    expect(expand).toHaveAccessibleName("Collapse episode at sample 10");
    fireEvent.click(expand);
    expect(expand).toHaveAttribute("aria-expanded", "false");
    expect(mountedFindings()).not.toBeInTheDocument();
    expect(findingsList).not.toBeInTheDocument();
    expect(scanAnomalies).toHaveBeenCalledTimes(1);
  });

  it("keeps legacy missing-data findings individually accessible without server grouping", async () => {
    const user = userEvent.setup();
    const dropout = (id: string, channelId: string, channelName: string, startSequence: number) => ({
      ...result.suggestions[0],
      id,
      scope: "Channel" as const,
      channelId,
      channelName,
      type: "Dropout",
      startSequence,
      endSequence: startSequence + 2,
      triggerSequence: startSequence + 2,
      summary: `${channelName}: 3 consecutive missing or invalid samples.`,
      evidenceType: "ChannelDropoutEvidence",
      evidence: { channelId, invalidSampleCount: 3 },
      suggestedBreakpoint: null,
      suggestedBreakpointType: null,
    });
    scanAnomalies.mockResolvedValue({
      ...result,
      numericChannelsAnalyzed: 2,
      suggestions: [dropout("dropout-pressure", "channel-1", "Pressure", 20),
        dropout("dropout-rate", "channel-2", "Rate", 20)],
    });
    render(<AnomalyScanPanel sessionId="session-different-dropouts" onJumpToSample={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Find anomalies" }));

    expect(await screen.findByText("Pressure · Missing data")).toBeInTheDocument();
    expect(screen.getByText("Rate · Missing data")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Zoom to/ })).toHaveLength(2);
  });

  it("keeps legacy flatline findings individually accessible without server grouping", async () => {
    const user = userEvent.setup();
    const flatline = (id: string, channelId: string, channelName: string, startSequence: number) => ({
      ...result.suggestions[0],
      id,
      scope: "Channel" as const,
      channelId,
      channelName,
      type: "Flatline",
      startSequence,
      endSequence: startSequence + 19,
      triggerSequence: startSequence + 9,
      summary: `${channelName}: unusually stable for 20 samples.`,
      evidenceType: "FlatlineEvidence",
      evidence: { channelId, sampleCount: 20 },
    });
    scanAnomalies.mockResolvedValue({
      ...result,
      numericChannelsAnalyzed: 2,
      suggestions: [flatline("flatline-pressure", "channel-1", "Pressure", 40),
        flatline("flatline-rate", "channel-2", "Rate", 40)],
    });
    render(<AnomalyScanPanel sessionId="session-different-flatlines" onJumpToSample={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Find anomalies" }));

    expect(await screen.findByText("Pressure · Frozen signal")).toBeInTheDocument();
    expect(screen.getByText("Rate · Frozen signal")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Zoom to/ })).toHaveLength(2);
  });

  it("starts a deferred scan once and publishes candidates without navigating", async () => {
    scanAnomalies.mockResolvedValue(result);
    const onInitialScan = vi.fn();
    const onScanStateChange = vi.fn();
    const onJumpToSample = vi.fn();
    render(<AnomalyScanPanel sessionId="background-session" deferInitialScan
      onInitialScan={onInitialScan} onScanStateChange={onScanStateChange} onJumpToSample={onJumpToSample} />);
    expect(scanAnomalies).not.toHaveBeenCalled();
    await waitFor(() => expect(onScanStateChange).toHaveBeenLastCalledWith(expect.objectContaining({
      sessionId: "background-session", loading: false, result,
    })));
    expect(onInitialScan).toHaveBeenCalledOnce();
    expect(scanAnomalies).toHaveBeenCalledOnce();
    expect(onJumpToSample).not.toHaveBeenCalled();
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
    expect(screen.getByText(/Showing 1 entry for 2 matching findings/)).toBeInTheDocument();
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

  it("shows the first five episodes and can reveal the rest", async () => {
    const user = userEvent.setup();
    const episodes = Array.from({ length: 6 }, (_, index) => ({
      id: `episode-${index}`,
      startSequence: index * 10,
      endSequence: index * 10 + 2,
      startTimestampNanoseconds: 1_000_000_000,
      endTimestampNanoseconds: 3_000_000_000,
      maximumSeverity: 0.9,
      channels: [{ channelId: "channel-1", channelName: "Pressure" }],
      containsRecordingLevelFinding: false,
      findingCount: 1,
      findings: [{ ...result.suggestions[0], id: `finding-${index}`, startSequence: index * 10, triggerSequence: index * 10 + 1 }],
    }));
    scanAnomalies.mockResolvedValue({ ...result, episodeGrouping: {
      policyVersion: "1", processingLimit: 10_000, eligibleFindingCount: 6, processedFindingCount: 6,
      processingOmittedFindingCount: 0, totalEpisodeCount: 6, returnedEpisodeCount: 6,
      displayOmittedEpisodeCount: 0, returnedFindingCount: 6, displayOmittedFindingCount: 0, episodes } });
    render(<AnomalyScanPanel sessionId="top-n" onJumpToSample={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Find anomalies" }));
    expect(await screen.findByRole("list", { name: "Anomaly episodes" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Expand episode at sample/ })).toHaveLength(5);
    expect(screen.getAllByText("1 finding · 1 channel · Single channel · Max severity 90%")).toHaveLength(5);
    await user.click(screen.getByRole("button", { name: "Show 1 additional episode" }));
    expect(screen.getAllByRole("button", { name: /Expand episode at sample/ })).toHaveLength(6);
  });

  it("sends optional noise filters and can rescan hidden findings", async () => {
    const user = userEvent.setup();
    scanAnomalies.mockResolvedValue({ ...result, suppressedSuggestionCount: 2, eligibleSuggestionCount: 0,
      totalSuggestionCount: 0, suggestions: [], truncated: false, omittedSuggestionCount: 0, maximumSeverity: null });
    render(<AnomalyScanPanel sessionId="noise" channels={[
      { channelId: "channel-1", name: "Pressure", unit: "psi" },
      { channelId: "channel-2", name: "Rate", unit: "bpm" },
    ]} onJumpToSample={vi.fn()} />);
    await user.click(screen.getByText("Noise filters"));
    await user.type(screen.getByLabelText("Minimum spike change"), "5");
    expect(screen.getByText(/mixes units/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Find anomalies" }));
    expect(await screen.findByText("2 findings were hidden by noise filters.")).toBeInTheDocument();
    expect(scanAnomalies).toHaveBeenCalledWith("noise", "Balanced", 100, expect.any(AbortSignal), undefined, undefined,
      { minimumSpikeDelta: 5 });
    scanAnomalies.mockResolvedValue(result);
    await user.click(screen.getByRole("button", { name: "Show hidden findings" }));
    expect(await screen.findByText("Pressure · Spike")).toBeInTheDocument();
    expect(scanAnomalies).toHaveBeenLastCalledWith("noise", "Balanced", 100, expect.any(AbortSignal), undefined, undefined);
  });
});
