import { describe, expect, it } from "vitest";

import { rankBestNext } from "./triageBestNext";
import type { TriageFile } from "./triageApi";
import type { TriageReview } from "./triageReview";
import { fileKey } from "./triageReview";

function file(name: string, matchedRuleCount: number, isStale = false): TriageFile {
  return {
    fileName: name,
    filePath: `C:/Telemetry/${name}`,
    sizeInBytes: 120,
    lastWriteTimeUtc: "2026-11-08T10:00:00Z",
    status: "Scanned",
    error: null,
    sampleCount: 2,
    startTimestampNanoseconds: 0,
    endTimestampNanoseconds: 1_000_000_000,
    timestampStart: "2026-11-08T10:00:00Z",
    timestampEnd: "2026-11-08T10:00:01Z",
    timestampOrigin: "Unix",
    channels: [],
    timestampQuality: null,
    missingData: null,
    importIssues: [],
    ruleResults: [],
    matchedRuleCount,
    firstRuleSampleSequence: 1,
    firstRuleTimestamp: "2026-11-08T10:00:01Z",
    isStale,
    staleReason: isStale ? "Missing" : null,
  };
}

function review(priority: TriageReview["priority"]): TriageReview {
  return {
    status: "Unreviewed",
    priority,
    reason: "",
    note: "",
  };
}

describe("rankBestNext", () => {
  it("orders by priority, matches, freshness, then name", () => {
    const freshMedium = file("fresh-medium.csv", 2, false);
    const staleMediumMoreMatches = file("stale-medium-more.csv", 3, true);
    const freshHigh = file("fresh-high.csv", 1, false);

    const reviews: Record<string, TriageReview> = {
      [fileKey(freshMedium)]: review("Medium"),
      [fileKey(staleMediumMoreMatches)]: review("Medium"),
      [fileKey(freshHigh)]: review("High"),
    };

    const ranked = rankBestNext(
      [freshMedium, staleMediumMoreMatches, freshHigh],
      reviews,
    );

    expect(ranked.map((entry) => entry.fileName)).toEqual([
      "fresh-high.csv",
      "stale-medium-more.csv",
      "fresh-medium.csv",
    ]);
  });

  it("ranks only provided visible files (respects filtering upstream)", () => {
    const hiddenBest = file("hidden-high.csv", 10, false);
    const visible = file("visible-low.csv", 0, false);

    const reviews: Record<string, TriageReview> = {
      [fileKey(hiddenBest)]: review("High"),
      [fileKey(visible)]: review("Low"),
    };

    const ranked = rankBestNext([visible], reviews);

    expect(ranked).toHaveLength(1);
    expect(ranked[0].fileName).toBe("visible-low.csv");
  });
});
