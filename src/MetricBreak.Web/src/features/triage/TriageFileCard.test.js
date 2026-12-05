import { jsx as _jsx } from "react/jsx-runtime";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TriageFileCard } from "./TriageFileCard";
function createFile(overrides) {
    return {
        fileName: "pump.csv",
        filePath: "C:/telemetry/pump.csv",
        sizeInBytes: 120,
        lastWriteTimeUtc: "2026-11-08T10:00:00Z",
        status: "Scanned",
        error: null,
        sampleCount: 3,
        startTimestampNanoseconds: 0,
        endTimestampNanoseconds: 2_000_000_000,
        timestampStart: "2026-11-08T10:00:00Z",
        timestampEnd: "2026-11-08T10:00:02Z",
        timestampOrigin: "Unix",
        channels: [
            {
                name: "Pressure",
                unit: "bar",
                valueType: "Numeric",
                missingCount: 0,
            },
        ],
        timestampQuality: {
            cadenceSource: "confirmed",
            cadenceNanoseconds: 1_000_000_000,
            duplicateGroupCount: 0,
            gapCount: 0,
            missingTimestampCount: 0,
            intervalMinimumNanoseconds: 1_000_000_000,
            intervalMaximumNanoseconds: 1_000_000_000,
        },
        missingData: {
            missingValueCount: 0,
            channelsWithMissingValues: 0,
        },
        importIssues: [],
        ruleResults: [],
        matchedRuleCount: 1,
        firstRuleSampleSequence: 1,
        firstRuleTimestamp: "2026-11-08T10:00:01Z",
        ...overrides,
    };
}
describe("TriageFileCard stale open controls", () => {
    it("disables normal open for stale files and requires confirmation for open anyway", async () => {
        const user = userEvent.setup();
        const onOpen = vi.fn();
        const onOpenAnyway = vi.fn();
        render(_jsx(TriageFileCard, { file: createFile({ isStale: true, staleReason: "SizeChanged" }), review: { status: "Unreviewed", priority: "None", reason: "", note: "" }, onReview: () => { }, onOpen: onOpen, onOpenAnyway: onOpenAnyway }));
        const openButton = screen.getByRole("button", { name: "Open at first match" });
        expect(openButton).toBeDisabled();
        const openAnywayButton = screen.getByRole("button", { name: "Open anyway" });
        await user.click(openAnywayButton);
        expect(onOpenAnyway).not.toHaveBeenCalled();
        expect(screen.getByText("This file changed after the scan. The previous match belongs to that scan and will not be used. Open the current file from the start?")).toBeInTheDocument();
        const confirmButton = screen.getByRole("button", { name: "Confirm open anyway" });
        await user.click(confirmButton);
        expect(onOpenAnyway).toHaveBeenCalledTimes(1);
        expect(onOpen).not.toHaveBeenCalled();
    });
    it("does not offer open anyway when the file is missing", () => {
        render(_jsx(TriageFileCard, { file: createFile({ isStale: true, staleReason: "Missing" }), review: { status: "Unreviewed", priority: "None", reason: "", note: "" }, onReview: () => { }, onOpen: () => { }, onOpenAnyway: () => { } }));
        expect(screen.getByRole("button", { name: "Open at first match" })).toBeDisabled();
        expect(screen.queryByRole("button", { name: "Open anyway" })).not.toBeInTheDocument();
        expect(screen.getByText("This file is missing since the scan. Rescan before opening it.")).toBeInTheDocument();
        expect(screen.getByText("Rescan before opening this file.")).toBeInTheDocument();
    });
    it("keeps a long channel list behind a count", async () => {
        const user = userEvent.setup();
        const channels = Array.from({ length: 8 }, (_, index) => ({
            name: `Channel_${index}`,
            unit: null,
            valueType: "Numeric",
            missingCount: 0,
        }));
        render(_jsx(TriageFileCard, { file: createFile({
                fileName: "stage.csv",
                filePath: "stage.csv",
                channels,
                ruleResults: [
                    {
                        ruleIndex: 0,
                        summary: "At least 2 duplicate timestamp groups",
                        status: "Unmatched",
                        matchCount: 0,
                        firstSampleSequence: null,
                        firstTimestamp: null,
                        detail: "0 duplicate timestamp groups",
                    },
                ],
                matchedRuleCount: 0,
                firstRuleSampleSequence: null,
                firstRuleTimestamp: null,
            }), review: { status: "Unreviewed", priority: "None", reason: "", note: "" }, onReview: () => { } }));
        expect(screen.getAllByText("stage.csv")).toHaveLength(1);
        expect(screen.queryByText("Channel_7")).not.toBeInTheDocument();
        expect(screen.getByText("At least 2 duplicate timestamp groups")).toBeInTheDocument();
        expect(screen.getByText("0 duplicate timestamp groups")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "8 channels" }));
        expect(screen.getByText("Channel_7")).toBeInTheDocument();
    });
});
