import { jsx as _jsx } from "react/jsx-runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TriageCatalogPanel } from "./TriageCatalogPanel";
const triageApiMocks = vi.hoisted(() => ({
    openFile: vi.fn(),
    getManifestScan: vi.fn(),
    checkStale: vi.fn(),
}));
vi.mock("./triageApi", async () => {
    const actual = await vi.importActual("./triageApi");
    return {
        ...actual,
        triageApi: {
            scanFolder: vi.fn(),
            scanFiles: vi.fn(),
            openFile: triageApiMocks.openFile,
            getManifestScan: triageApiMocks.getManifestScan,
            checkStale: triageApiMocks.checkStale,
        },
    };
});
function createScan(manifestId) {
    return {
        folderPath: "C:/Telemetry",
        scannedAtUtc: "2026-11-08T10:00:00Z",
        files: [
            {
                fileName: "pump.csv",
                filePath: "C:/Telemetry/pump.csv",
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
        ],
        truncated: false,
        omittedFileCount: 0,
        manifestId,
        rulesVersion: "abc123",
        parserVersion: "1.0.0",
    };
}
function saveSessionWithLastScan(manifestId, overrides) {
    localStorage.setItem("metricbreak-triage-session", JSON.stringify({
        schemaVersion: 1,
        folderPath: "C:/Telemetry",
        rules: [],
        filters: {
            status: "Any",
            priority: "Any",
            rule: "Any",
            quality: "Any",
            stale: "Any",
            ...overrides?.filters,
        },
        sort: "priority",
        lastScan: {
            manifestId,
            scannedAtUtc: "2026-11-08T10:00:00Z",
            rulesVersion: "abc123",
            parserVersion: "1.0.0",
            folderPath: "C:/Telemetry",
        },
    }));
}
describe("TriageCatalogPanel restore flow", () => {
    beforeEach(() => {
        localStorage.clear();
        triageApiMocks.openFile.mockReset();
        triageApiMocks.getManifestScan.mockReset();
        triageApiMocks.checkStale.mockReset();
    });
    it("restores scan from manifest and triggers stale check", async () => {
        const manifestId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
        saveSessionWithLastScan(manifestId);
        triageApiMocks.getManifestScan.mockResolvedValue(createScan(manifestId));
        triageApiMocks.checkStale.mockResolvedValue({
            manifestId,
            scannedAtUtc: "2026-11-08T10:00:00Z",
            files: [
                {
                    filePath: "C:/Telemetry/pump.csv",
                    isStale: true,
                    reason: "Missing",
                },
            ],
        });
        render(_jsx(TriageCatalogPanel, { onOpened: () => { } }));
        expect(await screen.findByText("Restored from last scan snapshot.")).toBeInTheDocument();
        expect(await screen.findByText("pump.csv")).toBeInTheDocument();
        await waitFor(() => {
            expect(triageApiMocks.getManifestScan).toHaveBeenCalledWith(manifestId);
            expect(triageApiMocks.checkStale).toHaveBeenCalledWith(manifestId);
        });
    });
    it("shows restore notice and clears last scan reference when manifest restore fails", async () => {
        const manifestId = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
        saveSessionWithLastScan(manifestId);
        triageApiMocks.getManifestScan.mockRejectedValue(new Error("Manifest not found"));
        render(_jsx(TriageCatalogPanel, { onOpened: () => { } }));
        expect(await screen.findByText("Last scan could not be restored: Manifest not found")).toBeInTheDocument();
        await waitFor(() => {
            const raw = localStorage.getItem("metricbreak-triage-session");
            expect(raw).not.toBeNull();
            const parsed = JSON.parse(raw);
            expect(parsed.lastScan).toBeNull();
        });
        expect(triageApiMocks.checkStale).not.toHaveBeenCalled();
    });
    it("opens best next from currently filtered files", async () => {
        const user = userEvent.setup();
        const manifestId = "cccccccc-cccc-cccc-cccc-cccccccccccc";
        saveSessionWithLastScan(manifestId, {
            filters: {
                stale: "Fresh",
            },
        });
        triageApiMocks.getManifestScan.mockResolvedValue({
            ...createScan(manifestId),
            files: [
                {
                    ...createScan(manifestId).files[0],
                    fileName: "fresh.csv",
                    filePath: "C:/Telemetry/fresh.csv",
                    firstRuleSampleSequence: 1,
                    matchedRuleCount: 1,
                },
                {
                    ...createScan(manifestId).files[0],
                    fileName: "stale.csv",
                    filePath: "C:/Telemetry/stale.csv",
                    firstRuleSampleSequence: 1,
                    matchedRuleCount: 5,
                },
            ],
        });
        triageApiMocks.checkStale.mockResolvedValue({
            manifestId,
            scannedAtUtc: "2026-11-08T10:00:00Z",
            files: [
                {
                    filePath: "C:/Telemetry/fresh.csv",
                    isStale: false,
                    reason: null,
                },
                {
                    filePath: "C:/Telemetry/stale.csv",
                    isStale: true,
                    reason: "Missing",
                },
            ],
        });
        triageApiMocks.openFile.mockResolvedValue({
            sessionId: "99999999-9999-9999-9999-999999999999",
            recordingId: "88888888-8888-8888-8888-888888888888",
            recordingName: "fresh.csv",
            sampleCount: 2,
            status: "Ready",
            warnings: null,
        });
        render(_jsx(TriageCatalogPanel, { onOpened: () => { } }));
        expect(await screen.findByText("fresh.csv")).toBeInTheDocument();
        expect(screen.queryByText("stale.csv")).not.toBeInTheDocument();
        await waitFor(() => {
            expect(triageApiMocks.checkStale).toHaveBeenCalledWith(manifestId);
        });
        const openBestNextButton = screen
            .getAllByRole("button", { name: "Open best next" })
            .find((button) => !button.hasAttribute("disabled"));
        expect(openBestNextButton).toBeDefined();
        await user.click(openBestNextButton);
        await waitFor(() => {
            expect(triageApiMocks.openFile).toHaveBeenCalledWith("C:/Telemetry/fresh.csv", 1, 120, "2026-11-08T10:00:00Z");
        });
    });
    it("opens a changed file from the start without the prior scan metadata", async () => {
        const user = userEvent.setup();
        const manifestId = "dddddddd-dddd-dddd-dddd-dddddddddddd";
        const onOpened = vi.fn();
        saveSessionWithLastScan(manifestId);
        triageApiMocks.getManifestScan.mockResolvedValue({
            ...createScan(manifestId),
            files: [
                {
                    ...createScan(manifestId).files[0],
                    firstRuleSampleSequence: 4,
                    firstRuleTimestamp: "2026-11-08T10:00:04Z",
                    matchedRuleCount: 1,
                },
            ],
        });
        triageApiMocks.checkStale.mockResolvedValue({
            manifestId,
            scannedAtUtc: "2026-11-08T10:00:00Z",
            files: [
                {
                    filePath: "C:/Telemetry/pump.csv",
                    isStale: true,
                    reason: "SizeChanged",
                },
            ],
        });
        const opened = {
            sessionId: "99999999-9999-9999-9999-999999999999",
            recordingId: "88888888-8888-8888-8888-888888888888",
            recordingName: "pump.csv",
            sampleCount: 8,
            status: "Ready",
            warnings: null,
        };
        triageApiMocks.openFile.mockResolvedValue(opened);
        render(_jsx(TriageCatalogPanel, { onOpened: onOpened }));
        expect(await screen.findByRole("button", { name: "Open anyway" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Open at first match" })).toBeDisabled();
        await user.click(screen.getByRole("button", { name: "Open anyway" }));
        await user.click(screen.getByRole("button", { name: "Confirm open anyway" }));
        await waitFor(() => {
            expect(triageApiMocks.openFile).toHaveBeenCalledWith("C:/Telemetry/pump.csv", null, null, null);
            expect(onOpened).toHaveBeenCalledWith(opened, null);
        });
    });
});
