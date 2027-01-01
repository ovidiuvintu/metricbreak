import { afterEach, describe, expect, it } from "vitest";

import {
  loadTriageSessionState,
  saveTriageSessionState,
  type TriageSessionState,
} from "./triageSessionStorage";

const sessionState: TriageSessionState = {
  folderPath: "C:/Telemetry/BatchA",
  rules: [
    {
      id: "rule-1",
      kind: "Condition",
      channelName: "Pressure",
      operator: "GreaterThan",
      threshold: "10",
      value: "",
      minimumSeconds: "",
      sampleCount: "",
      durationSeconds: "",
    },
  ],
  filters: {
    status: "Interesting",
    priority: "High",
    rule: "Matched",
    quality: "Problem",
    stale: "Stale",
  },
  sort: "matches",
  lastScan: {
    manifestId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    scannedAtUtc: "2026-11-08T10:00:00Z",
    rulesVersion: "abc123",
    parserVersion: "1.0.0",
    folderPath: "C:/Telemetry/BatchA",
  },
  removedFilePaths: [],
};

afterEach(() => {
  localStorage.clear();
});

describe("triageSessionStorage", () => {
  it("round-trips full session state", () => {
    saveTriageSessionState(sessionState);

    const loaded = loadTriageSessionState();

    expect(loaded).toEqual(sessionState);
  });

  it("persists valid pagination and verdict filters while accepting older sessions", () => {
    saveTriageSessionState({ ...sessionState, pageIndex: 12, verdictFilter: "matched" }, "well-a");
    expect(loadTriageSessionState("well-a")).toEqual({ ...sessionState, pageIndex: 12, verdictFilter: "matched" });
    saveTriageSessionState(sessionState, "well-b");
    expect(loadTriageSessionState("well-b")?.pageIndex).toBeUndefined();
    const key = "metricbreak-triage-session:well-a";
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), pageIndex: -1, verdictFilter: "bad" }));
    expect(loadTriageSessionState("well-a")?.pageIndex).toBeUndefined();
    expect(loadTriageSessionState("well-a")?.verdictFilter).toBeUndefined();
  });

  it("retains a disabled rule and its configuration across save and load", () => {
    const disabled = { ...sessionState.rules[0], enabled: false };
    saveTriageSessionState({ ...sessionState, rules: [disabled] }, "well-a");
    expect(loadTriageSessionState("well-a")?.rules).toEqual([disabled]);
  });

  it("isolates saved scan references by well", () => {
    saveTriageSessionState(sessionState, "well-a");
    expect(loadTriageSessionState("well-a")).toEqual(sessionState);
    expect(loadTriageSessionState("well-b")).toBeNull();
    expect(loadTriageSessionState()).toBeNull();
    saveTriageSessionState({ ...sessionState, folderPath: "Well B" }, "well-b");
    expect(loadTriageSessionState("well-a")?.folderPath).toBe(sessionState.folderPath);
  });

  it("returns null for missing or incompatible state", () => {
    expect(loadTriageSessionState()).toBeNull();

    localStorage.setItem("metricbreak-triage-session", JSON.stringify({ schemaVersion: 999 }));
    expect(loadTriageSessionState()).toBeNull();
  });
});
