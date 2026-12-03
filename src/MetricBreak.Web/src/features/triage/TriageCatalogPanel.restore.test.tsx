import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

import { TriageCatalogPanel } from "./TriageCatalogPanel";
import type { TriageScan } from "./triageApi";

const triageApiMocks = vi.hoisted(() => ({
  getManifestScan: vi.fn<(manifestId: string) => Promise<TriageScan>>(),
  checkStale: vi.fn<(manifestId: string) => Promise<{ manifestId: string; scannedAtUtc: string; files: { filePath: string; isStale: boolean; reason: string | null }[] }>>(),
}));

vi.mock("./triageApi", async () => {
  const actual = await vi.importActual<typeof import("./triageApi")>("./triageApi");
  return {
    ...actual,
    triageApi: {
      scanFolder: vi.fn(),
      scanFiles: vi.fn(),
      openFile: vi.fn(),
      getManifestScan: triageApiMocks.getManifestScan,
      checkStale: triageApiMocks.checkStale,
    },
  };
});

function createScan(manifestId: string): TriageScan {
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

function saveSessionWithLastScan(manifestId: string) {
  localStorage.setItem(
    "metricbreak-triage-session",
    JSON.stringify({
      schemaVersion: 1,
      folderPath: "C:/Telemetry",
      rules: [],
      filters: {
        status: "Any",
        priority: "Any",
        rule: "Any",
        quality: "Any",
        stale: "Any",
      },
      sort: "priority",
      lastScan: {
        manifestId,
        scannedAtUtc: "2026-11-08T10:00:00Z",
        rulesVersion: "abc123",
        parserVersion: "1.0.0",
        folderPath: "C:/Telemetry",
      },
    }),
  );
}

describe("TriageCatalogPanel restore flow", () => {
  beforeEach(() => {
    localStorage.clear();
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

    render(<TriageCatalogPanel onOpened={() => {}} />);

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

    render(<TriageCatalogPanel onOpened={() => {}} />);

    expect(await screen.findByText("Last scan could not be restored: Manifest not found")).toBeInTheDocument();

    await waitFor(() => {
      const raw = localStorage.getItem("metricbreak-triage-session");
      expect(raw).not.toBeNull();
      const parsed = JSON.parse(raw!);
      expect(parsed.lastScan).toBeNull();
    });

    expect(triageApiMocks.checkStale).not.toHaveBeenCalled();
  });
});
