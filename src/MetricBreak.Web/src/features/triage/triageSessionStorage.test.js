import { afterEach, describe, expect, it } from "vitest";
import { loadTriageSessionState, saveTriageSessionState, } from "./triageSessionStorage";
const sessionState = {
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
    it("returns null for missing or incompatible state", () => {
        expect(loadTriageSessionState()).toBeNull();
        localStorage.setItem("metricbreak-triage-session", JSON.stringify({ schemaVersion: 999 }));
        expect(loadTriageSessionState()).toBeNull();
    });
});
