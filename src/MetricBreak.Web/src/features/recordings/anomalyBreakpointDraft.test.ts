import { describe, expect, it } from "vitest";
import { anomalyBreakpointDraft } from "./anomalyBreakpointDraft";
import type { AnomalySuggestion } from "./anomalyScanTypes";

const channels = [{ channelId: "a", name: "Pressure", unit: null }, { channelId: "b", name: "Pressure", unit: null }];
const suggestion: AnomalySuggestion = {
  id: "finding", scope: "Channel", channelId: "b", channelName: "Pressure", type: "Spike",
  startSequence: 10, endSequence: 12, triggerSequence: 11, startTimestampNanoseconds: 10,
  endTimestampNanoseconds: 12, triggerTimestampNanoseconds: 11, severityScore: 0.5, confidence: 0.5,
  summary: "Spike", evidenceType: "SpikeEvidence", evidence: {},
  suggestedBreakpointType: "ConditionalBreakpoint", suggestedBreakpoint: { channelId: "b", operator: 0, threshold: 25, stateful: null },
};

describe("anomalyBreakpointDraft", () => {
  it.each([0, 2])("preserves numeric direction %s and stable channel identity", (operator) => {
    const draft = anomalyBreakpointDraft({ ...suggestion, suggestedBreakpoint: { ...suggestion.suggestedBreakpoint, operator } }, channels);
    expect(draft).toMatchObject({ channelId: "b", threshold: 25, operator: operator === 0 ? "GreaterThan" : "LessThan" });
  });
  it("preserves flatline tolerance, nonzero value and sample qualification", () => {
    const draft = anomalyBreakpointDraft({ ...suggestion, type: "Flatline", suggestedBreakpoint: {
      channelId: "b", operator: 4, threshold: 123, stateful: { kind: 2, minHoldSamples: 10, minWindowSamples: 10, flatlineTolerance: 0.02, ignoreZeroValues: false },
    } }, channels);
    expect(draft).toMatchObject({ threshold: 123, stateful: { kind: "Flatline", minHoldSamples: 10, flatlineTolerance: 0.02, ignoreZeroValues: false } });
  });
  it("preserves missing duration for both channel and recording scope", () => {
    for (const channelId of ["b", null]) {
      const draft = anomalyBreakpointDraft({ ...suggestion, scope: channelId ? "Channel" : "Recording", channelId,
        suggestedBreakpointType: "MissingDataBreakpoint", suggestedBreakpoint: { channelId, minimumSeconds: 5 } }, channels);
      expect(draft?.missing).toEqual({ channelId: channelId ?? undefined, minimumSeconds: 5 });
    }
  });
  it("rejects absent, stale and malformed proposals", () => {
    expect(anomalyBreakpointDraft({ ...suggestion, suggestedBreakpoint: null }, channels)).toBeNull();
    expect(anomalyBreakpointDraft(suggestion, [])).toBeNull();
    expect(anomalyBreakpointDraft({ ...suggestion, suggestedBreakpoint: { channelId: "a", operator: 0, threshold: 25 } }, channels)).toBeNull();
    expect(anomalyBreakpointDraft({ ...suggestion, suggestedBreakpoint: { channelId: "b", operator: 99, threshold: 25 } }, channels)).toBeNull();
  });
});
