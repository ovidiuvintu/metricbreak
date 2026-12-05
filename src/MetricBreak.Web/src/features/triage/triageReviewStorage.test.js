import { afterEach, describe, expect, it } from "vitest";
import { loadTriageReviews, saveTriageReviews } from "./triageReviewStorage";
import { fileKey } from "./triageReview";
function createScan(manifestId) {
    return {
        folderPath: "C:/Telemetry",
        scannedAtUtc: "2026-11-08T10:00:00Z",
        files: [
            {
                fileName: "a.csv",
                filePath: "C:/Telemetry/a.csv",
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
                matchedRuleCount: 0,
                firstRuleSampleSequence: null,
                firstRuleTimestamp: null,
            },
            {
                fileName: "b.csv",
                filePath: "C:/Telemetry/b.csv",
                sizeInBytes: 140,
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
                matchedRuleCount: 0,
                firstRuleSampleSequence: null,
                firstRuleTimestamp: null,
            },
        ],
        truncated: false,
        omittedFileCount: 0,
        manifestId,
        rulesVersion: "abc",
        parserVersion: "1.0.0",
    };
}
const review = {
    status: "Interesting",
    priority: "High",
    reason: "Rule matched",
    note: "Check pressure trend",
};
afterEach(() => {
    localStorage.clear();
});
describe("triageReviewStorage", () => {
    it("round-trips reviews for the active scan manifest", () => {
        const scan = createScan("11111111-1111-1111-1111-111111111111");
        const reviews = {
            [fileKey(scan.files[0])]: review,
        };
        saveTriageReviews(scan, reviews);
        const loaded = loadTriageReviews(scan);
        expect(loaded).toEqual(reviews);
    });
    it("filters out reviews for files that are not in the current scan", () => {
        const sourceScan = createScan("22222222-2222-2222-2222-222222222222");
        const otherScan = createScan("22222222-2222-2222-2222-222222222222");
        otherScan.files = [otherScan.files[0]];
        const reviews = {
            [fileKey(sourceScan.files[0])]: review,
            [fileKey(sourceScan.files[1])]: {
                status: "Reviewed",
                priority: "Low",
                reason: "No issue",
                note: "",
            },
        };
        saveTriageReviews(sourceScan, reviews);
        const loaded = loadTriageReviews(otherScan);
        expect(loaded).toEqual({
            [fileKey(otherScan.files[0])]: review,
        });
    });
    it("persists scan metadata with reviews", () => {
        const scan = createScan("33333333-3333-3333-3333-333333333333");
        const reviews = {
            [fileKey(scan.files[0])]: review,
        };
        saveTriageReviews(scan, reviews);
        const raw = localStorage.getItem("metricbreak-triage-reviews:33333333-3333-3333-3333-333333333333");
        expect(raw).not.toBeNull();
        const parsed = JSON.parse(raw);
        expect(parsed.scan).toEqual({
            manifestId: scan.manifestId,
            folderPath: scan.folderPath,
            scannedAtUtc: scan.scannedAtUtc,
            rulesVersion: scan.rulesVersion,
            parserVersion: scan.parserVersion,
        });
    });
});
