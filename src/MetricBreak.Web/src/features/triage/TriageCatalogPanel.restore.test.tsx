import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { TriageCatalogPanel } from "./TriageCatalogPanel";
import type { TriageScan } from "./triageApi";

const triageApiMocks = vi.hoisted(() => ({
  openFile: vi.fn(),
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
      openFile: triageApiMocks.openFile,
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

function saveSessionWithLastScan(
  manifestId: string,
  overrides?: {
    filters?: {
      status?: "Any" | "Unreviewed" | "Interesting" | "Needs investigation" | "Reviewed" | "Excluded";
      priority?: "Any" | "None" | "Low" | "Medium" | "High";
      rule?: string;
      quality?: "Any" | "Problem" | "failed" | "missing-values" | "gaps" | "duplicate-timestamps" | "missing-timestamps" | "no-cadence" | "import-issues";
      stale?: "Any" | "Stale" | "Fresh";
    };
  },
) {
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
    }),
  );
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

    render(<TriageCatalogPanel onOpened={() => {}} />);

    expect(await screen.findByText("Restored from last scan snapshot.")).toBeInTheDocument();
    expect(await screen.findByText("pump.csv")).toBeInTheDocument();

    await waitFor(() => {
      expect(triageApiMocks.getManifestScan).toHaveBeenCalledWith(manifestId);
      expect(triageApiMocks.checkStale).toHaveBeenCalledWith(manifestId);
    });
  });

  it("supports Ctrl+Enter shortcut and optional auto-advance", async () => {
    const user = userEvent.setup();
    const manifestId = "dddddddd-dddd-dddd-dddd-dddddddddddd";
    saveSessionWithLastScan(manifestId, {
      filters: {
        stale: "Any",
      },
    });
    triageApiMocks.getManifestScan.mockResolvedValue({
      ...createScan(manifestId),
      files: [
        {
          ...createScan(manifestId).files[0],
          fileName: "first.csv",
          filePath: "C:/Telemetry/first.csv",
          firstRuleSampleSequence: 11,
          matchedRuleCount: 2,
        },
        {
          ...createScan(manifestId).files[0],
          fileName: "second.csv",
          filePath: "C:/Telemetry/second.csv",
          firstRuleSampleSequence: 22,
          matchedRuleCount: 1,
        },
      ],
    });
    triageApiMocks.checkStale.mockResolvedValue({
      manifestId,
      scannedAtUtc: "2026-11-08T10:00:00Z",
      files: [
        {
          filePath: "C:/Telemetry/first.csv",
          isStale: false,
          reason: null,
        },
        {
          filePath: "C:/Telemetry/second.csv",
          isStale: false,
          reason: null,
        },
      ],
    });
    triageApiMocks.openFile.mockResolvedValue({
      sessionId: "77777777-7777-7777-7777-777777777777",
      recordingId: "66666666-6666-6666-6666-666666666666",
      recordingName: "first.csv",
      sampleCount: 2,
      status: "Ready",
      warnings: null,
    });

    const view = render(<TriageCatalogPanel onOpened={() => {}} />);

    expect(await screen.findByText("first.csv")).toBeInTheDocument();
    expect(await screen.findByText("second.csv")).toBeInTheDocument();

    await user.keyboard("{Control>}{Enter}{/Control}");

    await waitFor(() => {
      expect(triageApiMocks.openFile).toHaveBeenCalledTimes(1);
      expect(triageApiMocks.openFile.mock.calls[0][0]).toBe("C:/Telemetry/first.csv");
    });

    triageApiMocks.openFile.mockClear();

    const autoAdvanceSwitch = within(view.container).getByLabelText("Auto-advance");
    await user.click(autoAdvanceSwitch);

    await waitFor(() => {
      expect(autoAdvanceSwitch).toBeChecked();
    });
    await user.keyboard("{Control>}{Enter}{/Control}");

    await waitFor(() => {
      expect(triageApiMocks.openFile).toHaveBeenCalledTimes(2);
      expect(triageApiMocks.openFile.mock.calls[0][0]).toBe("C:/Telemetry/first.csv");
      expect(triageApiMocks.openFile.mock.calls[1][0]).toBe("C:/Telemetry/second.csv");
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

    const view = render(<TriageCatalogPanel onOpened={() => {}} />);

    expect(await screen.findByText("fresh.csv")).toBeInTheDocument();

    await waitFor(() => {
      expect(triageApiMocks.checkStale).toHaveBeenCalledWith(manifestId);
    });

    await waitFor(() => {
      expect(screen.queryByText("stale.csv")).not.toBeInTheDocument();
    });

    const openBestNextButton = within(view.container)
      .getAllByTestId("triage-open-best-next")
      .find((button) => !button.hasAttribute("disabled"));
    expect(openBestNextButton).toBeDefined();
    await user.click(openBestNextButton!);

    await waitFor(() => {
      expect(triageApiMocks.openFile).toHaveBeenCalled();
      expect(triageApiMocks.openFile.mock.calls[0][0]).toBe("C:/Telemetry/fresh.csv");
    });
  });
});
