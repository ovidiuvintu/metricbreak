import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ApiError } from "../../shared/api/httpClient";
import { TriageCatalogPanel } from "./TriageCatalogPanel";
import { clearTriageSessionUploads } from "./triageSessionUploads";
import type { TriageScan } from "./triageApi";

const recordingApiMocks = vi.hoisted(() => ({
  importCsv: vi.fn(),
}));

vi.mock("../recordings/recordingApi", () => ({
  recordingApi: {
    importCsv: recordingApiMocks.importCsv,
  },
}));

const triageApiMocks = vi.hoisted(() => ({
  openFile: vi.fn(),
  downloadBatchAuditReport: vi.fn<(manifestId: string) => Promise<void>>(),
  openUpload: vi.fn(),
  scanFiles: vi.fn<(files: FormData) => Promise<TriageScan>>(),
  getManifestScan: vi.fn<(manifestId: string) => Promise<TriageScan>>(),
  checkStale: vi.fn<(manifestId: string) => Promise<{ manifestId: string; scannedAtUtc: string; files: { filePath: string; isStale: boolean; reason: string | null }[] }>>(),
}));

vi.mock("./triageApi", async () => {
  const actual = await vi.importActual<typeof import("./triageApi")>("./triageApi");
  return {
    ...actual,
    triageApi: {
      scanFolder: vi.fn(),
      downloadBatchAuditReport: triageApiMocks.downloadBatchAuditReport,
      scanFiles: triageApiMocks.scanFiles,
      openFile: triageApiMocks.openFile,
      openUpload: triageApiMocks.openUpload,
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
    clearTriageSessionUploads();
    localStorage.clear();
    recordingApiMocks.importCsv.mockReset();
    triageApiMocks.openFile.mockReset();
    triageApiMocks.downloadBatchAuditReport.mockReset();
    triageApiMocks.downloadBatchAuditReport.mockResolvedValue();
    triageApiMocks.openUpload.mockReset();
    triageApiMocks.openUpload.mockRejectedValue(
      new ApiError(409, "UploadNotFound", "Choose the CSV again to open this chart."),
    );
    triageApiMocks.scanFiles.mockReset();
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

  it("downloads the full persisted manual scan, regardless of the result filter", async () => {
    const user = userEvent.setup();
    const manifestId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    saveSessionWithLastScan(manifestId);
    triageApiMocks.getManifestScan.mockResolvedValue(createScan(manifestId));
    triageApiMocks.checkStale.mockResolvedValue({ manifestId, scannedAtUtc: "2026-11-08T10:00:00Z", files: [] });
    render(<TriageCatalogPanel onOpened={() => {}} />);
    const exportButton = await screen.findByRole("button", { name: "Export QA/QC report" });
    expect(exportButton).toBeEnabled();
    await user.click(screen.getByRole("combobox", { name: "Result" }));
    await user.click(screen.getByRole("option", { name: "Matched" }));
    await user.click(exportButton);
    expect(triageApiMocks.downloadBatchAuditReport).toHaveBeenCalledWith(manifestId);
  });

  it("keeps a warning when a restored scan cannot be reevaluated with the new switches", async () => {
    const user = userEvent.setup();
    const manifestId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    saveSessionWithLastScan(manifestId);
    triageApiMocks.getManifestScan.mockResolvedValue(createScan(manifestId));
    triageApiMocks.checkStale.mockResolvedValue({ manifestId, scannedAtUtc: "2026-11-08T10:00:00Z", files: [] });
    const view = render(<TriageCatalogPanel onOpened={() => {}} />);
    await screen.findByText("Restored from last scan snapshot.");
    await user.click(screen.getByRole("button", { name: "Rules: 2" }));
    await user.click(screen.getByRole("switch", { name: /Enable rule 1:/ }));
    expect(screen.getByText(/Rules have changed.*choose the CSV files again/)).toBeInTheDocument();
    expect(triageApiMocks.scanFiles).not.toHaveBeenCalled();
    view.unmount();
    render(<TriageCatalogPanel onOpened={() => {}} />);
    await screen.findByText(/Rules have changed.*choose the CSV files again/);
    expect(screen.getByRole("switch", { name: /Enable rule 1:/ })).not.toBeChecked();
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

  it("hides all rule controls before CSV upload and reveals them after a file has been scanned", async () => {
    const user = userEvent.setup();
    triageApiMocks.scanFiles.mockResolvedValue({
      ...createScan("upload"),
      folderPath: null,
      manifestId: null,
      files: [{
        ...createScan("upload").files[0],
        fileName: "a.csv",
        filePath: "a.csv",
        channels: [{ name: "Pressure", unit: null, valueType: "Numeric", missingCount: 0 }],
      }],
    });

    render(<TriageCatalogPanel onOpened={() => {}} />);

    expect(screen.queryByRole("button", { name: "Add rule" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Rules:/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Expand rules" })).not.toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: /Triage rules/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose CSV files" })).toBeEnabled();

    const input = document.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    await user.upload(input, new File(["Pressure"], "a.csv", { type: "text/csv" }));

    const addRule = await screen.findByRole("button", { name: "Add rule" });
    expect(addRule).toBeEnabled();
    expect(await screen.findByRole("button", { name: "Rules: 2" })).toBeInTheDocument();
    expect(screen.getByLabelText("File status summary")).toHaveTextContent("Matched 0 · No match 0 · Not evaluated 1");
    await user.click(addRule);
    expect(screen.getByRole("complementary", { name: "Triage rules" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Channel" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Collapse rules" }));
    expect(screen.queryByRole("complementary", { name: "Triage rules" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand rules" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Rules: 3" })).toBeInTheDocument();
  });

  it("hides rules when the last CSV is removed and restores saved switches on the next upload", async () => {
    const user = userEvent.setup();
    triageApiMocks.scanFiles.mockResolvedValue({
      ...createScan("upload"),
      folderPath: null,
      manifestId: null,
      files: [{ ...createScan("upload").files[0], fileName: "a.csv", filePath: "a.csv" }],
    });
    const view = render(<TriageCatalogPanel onOpened={() => {}} />);
    const input = document.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    await user.upload(input, new File(["Pressure"], "a.csv", { type: "text/csv" }));
    await screen.findByText("a.csv");
    await user.click(screen.getByRole("button", { name: "Rules: 2" }));
    await user.click(screen.getByRole("switch", { name: /Enable rule 1:/ }));
    await waitFor(() => expect(triageApiMocks.scanFiles).toHaveBeenCalledTimes(2));
    const second = screen.getByRole("switch", { name: /Enable rule 2:/ });
    await waitFor(() => expect(second).toBeEnabled());
    await user.click(second);
    await waitFor(() => expect(triageApiMocks.scanFiles).toHaveBeenCalledTimes(3));
    const remove = screen.getByRole("button", { name: "Remove a.csv" });
    await waitFor(() => expect(remove).toBeEnabled());
    await user.click(remove);

    expect(screen.queryByRole("button", { name: /^Rules:/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add rule" })).not.toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: /Triage rules/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(triageApiMocks.scanFiles).toHaveBeenCalledTimes(3);

    // The pinned drawer is hidden even after a remount, until another CSV is loaded.
    view.unmount();
    render(<TriageCatalogPanel onOpened={() => {}} />);
    expect(screen.queryByRole("complementary", { name: /Triage rules/ })).not.toBeInTheDocument();
    const nextInput = document.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    await user.upload(nextInput, new File(["Pressure"], "a.csv", { type: "text/csv" }));
    await screen.findByText("a.csv");
    expect(triageApiMocks.scanFiles).toHaveBeenCalledTimes(4);
    expect(triageApiMocks.scanFiles.mock.calls[3][0].get("rules")).toBeNull();
    expect(screen.getByRole("button", { name: "Rules: 0/2 enabled" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Enable rule 1:/ })).not.toBeChecked();
    expect(screen.getByRole("switch", { name: /Enable rule 2:/ })).not.toBeChecked();
  });

  it("keeps rules hidden when a scan returns no CSV files", async () => {
    const user = userEvent.setup();
    localStorage.setItem("metricbreak-triage-rules-pinned", "true");
    triageApiMocks.scanFiles.mockResolvedValue({ ...createScan("empty"), folderPath: null, manifestId: null, files: [] });
    render(<TriageCatalogPanel onOpened={() => {}} />);
    const input = document.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    await user.upload(input, new File(["Pressure"], "a.csv", { type: "text/csv" }));
    await screen.findByText("No CSV files were found.");
    expect(screen.queryByRole("button", { name: /^Rules:/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add rule" })).not.toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: /Triage rules/ })).not.toBeInTheDocument();
  });

  it("rescans with only enabled rules and saves the switches without deleting rules", async () => {
    const user = userEvent.setup();
    triageApiMocks.scanFiles.mockResolvedValue({
      ...createScan("upload"),
      folderPath: null,
      manifestId: null,
      files: [{ ...createScan("upload").files[0], fileName: "a.csv", filePath: "a.csv" }],
    });
    render(<TriageCatalogPanel onOpened={() => {}} />);
    const input = document.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    await user.upload(input, new File(["Pressure"], "a.csv", { type: "text/csv" }));
    await screen.findByText("a.csv");
    await user.click(screen.getByRole("button", { name: "Rules: 2" }));
    const first = screen.getByRole("switch", { name: /Enable rule 1:/ });
    const second = screen.getByRole("switch", { name: /Enable rule 2:/ });
    await user.click(first);
    await waitFor(() => expect(triageApiMocks.scanFiles).toHaveBeenCalledTimes(2));
    expect(JSON.parse(String(triageApiMocks.scanFiles.mock.calls[1][0].get("rules")))).toEqual([
      { kind: "DuplicateTimestamps", sampleCount: 1 },
    ]);
    await waitFor(() => expect(second).toBeEnabled());
    await user.click(second);
    await waitFor(() => expect(triageApiMocks.scanFiles).toHaveBeenCalledTimes(3));
    expect(triageApiMocks.scanFiles.mock.calls[2][0].get("rules")).toBeNull();
    await waitFor(() => expect(first).toBeEnabled());
    expect(screen.getByRole("button", { name: "Rules: 0/2 enabled" })).toBeInTheDocument();
    const stored = JSON.parse(localStorage.getItem("metricbreak-triage-session")!);
    expect(stored.rules.map((rule: { enabled: boolean }) => rule.enabled)).toEqual([false, false]);
    await user.click(first);
    await waitFor(() => expect(triageApiMocks.scanFiles).toHaveBeenCalledTimes(4));
    expect(JSON.parse(String(triageApiMocks.scanFiles.mock.calls[3][0].get("rules")))).toEqual([
      { kind: "MissingRows", sampleCount: 1 },
    ]);
  });

  it("expands and collapses the rules drawer for restored files and remembers the state", async () => {
    const user = userEvent.setup();
    const manifestId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    saveSessionWithLastScan(manifestId);
    triageApiMocks.getManifestScan.mockResolvedValue(createScan(manifestId));
    triageApiMocks.checkStale.mockResolvedValue({ manifestId, scannedAtUtc: "2026-11-08T10:00:00Z", files: [] });
    const { unmount } = render(<TriageCatalogPanel onOpened={() => {}} />);

    expect(screen.queryByRole("complementary", { name: "Triage rules" })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Expand rules" }));
    expect(screen.getByRole("complementary", { name: "Triage rules" })).toBeInTheDocument();
    expect(localStorage.getItem("metricbreak-triage-rules-pinned")).toBe("true");

    unmount();
    render(<TriageCatalogPanel onOpened={() => {}} />);
    await screen.findByRole("complementary", { name: "Triage rules" });
    await user.click(screen.getByRole("button", { name: "Rules: 2" }));
    expect(screen.queryByRole("complementary", { name: "Triage rules" })).not.toBeInTheDocument();
    expect(localStorage.getItem("metricbreak-triage-rules-pinned")).toBe("false");
  });

  it("shows every restored file", async () => {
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

    render(<TriageCatalogPanel onOpened={() => {}} />);

    expect(await screen.findByText("fresh.csv")).toBeInTheDocument();
    expect(screen.getByText("stale.csv")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open best next" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Status" })).not.toBeInTheDocument();
    expect(screen.queryByText(/scanned ·/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove fresh.csv" })).toBeInTheDocument();

    await waitFor(() => {
      expect(triageApiMocks.checkStale).toHaveBeenCalledWith(manifestId);
    });
  });

  it("opens the saved scan snapshot when the source file has changed", async () => {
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
    triageApiMocks.openUpload.mockResolvedValue(opened);

    render(<TriageCatalogPanel onOpened={onOpened} />);

    expect(await screen.findByText("pump.csv")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText(/checking staleness/)).not.toBeInTheDocument();
    });
    const chart = screen.getByRole("button", { name: "pump.csv, matched" });
    await user.click(chart);

    await waitFor(() => {
      expect(triageApiMocks.openUpload).toHaveBeenCalledWith(
        manifestId,
        "C:/Telemetry/pump.csv",
        4,
      );
      expect(onOpened).toHaveBeenCalledWith(opened, 4);
    });
  });

  it("removes a restored chart and keeps it out of the next restore", async () => {
    const user = userEvent.setup();
    const manifestId = "ffffffff-ffff-ffff-ffff-ffffffffffff";
    saveSessionWithLastScan(manifestId);
    const scan = {
      ...createScan(manifestId),
      files: [
        {
          ...createScan(manifestId).files[0],
          fileName: "keep.csv",
          filePath: "C:/Telemetry/keep.csv",
        },
        {
          ...createScan(manifestId).files[0],
          fileName: "drop.csv",
          filePath: "C:/Telemetry/drop.csv",
        },
      ],
    };
    triageApiMocks.getManifestScan.mockResolvedValue(scan);
    triageApiMocks.checkStale.mockResolvedValue({
      manifestId,
      scannedAtUtc: "2026-11-08T10:00:00Z",
      files: [],
    });

    const view = render(<TriageCatalogPanel onOpened={() => {}} />);
    expect(await screen.findByText("drop.csv")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Remove drop.csv" }));

    expect(screen.queryByText("drop.csv")).not.toBeInTheDocument();
    expect(screen.getByText("keep.csv")).toBeInTheDocument();
    await waitFor(() => {
      const parsed = JSON.parse(localStorage.getItem("metricbreak-triage-session") ?? "{}");
      expect(parsed.removedFilePaths).toEqual(["C:/Telemetry/drop.csv"]);
    });

    view.unmount();
    render(<TriageCatalogPanel onOpened={() => {}} />);

    expect(await screen.findByText("keep.csv")).toBeInTheDocument();
    expect(screen.queryByText("drop.csv")).not.toBeInTheDocument();
  });

  it("adds a later CSV selection to the charts already shown", async () => {
    const user = userEvent.setup();
    const uploadScan = (names: string[]): TriageScan => ({
      ...createScan("upload"),
      folderPath: null,
      manifestId: null,
      files: names.map((name) => ({
        ...createScan("upload").files[0],
        fileName: name,
        filePath: name,
      })),
    });
    triageApiMocks.scanFiles
      .mockResolvedValueOnce(uploadScan(["a.csv"]))
      .mockResolvedValueOnce(uploadScan(["a.csv", "b.csv"]));

    render(<TriageCatalogPanel onOpened={() => {}} />);

    const input = document.querySelector('input[type="file"][accept]') as HTMLInputElement;
    await user.upload(input, new File(["a"], "a.csv", { type: "text/csv" }));
    expect(await screen.findByText("a.csv")).toBeInTheDocument();

    await user.upload(input, new File(["b"], "b.csv", { type: "text/csv" }));
    expect(await screen.findByText("b.csv")).toBeInTheDocument();
    expect(screen.getByText("a.csv")).toBeInTheDocument();

    const secondBody = triageApiMocks.scanFiles.mock.calls[1][0];
    const names = (secondBody.getAll("files") as File[]).map((file) => file.name);
    expect(names).toEqual(["a.csv", "b.csv"]);
  });

  it("closes an uploaded chart and excludes it from later scans", async () => {
    const user = userEvent.setup();
    const uploadScan = (names: string[]): TriageScan => ({
      ...createScan("upload"),
      folderPath: null,
      manifestId: null,
      files: names.map((name) => ({
        ...createScan("upload").files[0],
        fileName: name,
        filePath: name,
      })),
    });
    triageApiMocks.scanFiles
      .mockResolvedValueOnce(uploadScan(["a.csv"]))
      .mockResolvedValueOnce(uploadScan(["a.csv", "b.csv"]))
      .mockResolvedValueOnce(uploadScan(["b.csv", "c.csv"]));

    render(<TriageCatalogPanel onOpened={() => {}} />);
    const input = document.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    await user.upload(input, new File(["a"], "a.csv", { type: "text/csv" }));
    expect(await screen.findByText("a.csv")).toBeInTheDocument();
    await user.upload(input, new File(["b"], "b.csv", { type: "text/csv" }));
    expect(await screen.findByText("b.csv")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Remove a.csv" }));
    expect(screen.queryByText("a.csv")).not.toBeInTheDocument();
    expect(screen.getByText("b.csv")).toBeInTheDocument();

    await user.upload(input, new File(["c"], "c.csv", { type: "text/csv" }));
    expect(await screen.findByText("c.csv")).toBeInTheDocument();
    const names = (triageApiMocks.scanFiles.mock.calls[2][0].getAll("files") as File[])
      .map((file) => file.name);
    expect(names).toEqual(["b.csv", "c.csv"]);
  });

  it("scans the entire batch, prioritizes matches, filters globally and clamps pages after removal", async () => {
    const user = userEvent.setup();
    const files = Array.from({ length: 17 }, (_, index) => {
      const name = `treatment-${index + 1}.csv`;
      const matched = index === 16;
      const failed = index === 15;
      return {
        ...createScan("upload").files[0],
        fileName: name,
        filePath: name,
        status: failed ? "Failed" as const : "Scanned" as const,
        matchedRuleCount: matched ? 1 : 0,
        firstRuleSampleSequence: matched ? 1 : null,
        ruleResults: [{
          ruleIndex: 0,
          summary: "Duplicate timestamps",
          status: matched ? "Matched" as const : "Unmatched" as const,
          matchCount: matched ? 1 : 0,
          firstSampleSequence: matched ? 1 : null,
          firstTimestamp: null,
          detail: null,
        }],
      };
    });
    triageApiMocks.scanFiles.mockResolvedValue({
      ...createScan("upload"), folderPath: null, manifestId: null, files,
    });
    render(<TriageCatalogPanel onOpened={() => {}} />);
    const input = document.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    await user.upload(input, files.map(file => new File(["data"], file.fileName, { type: "text/csv" })));
    await screen.findByText("Page 1 of 3");
    expect(triageApiMocks.scanFiles.mock.calls[0][0].getAll("files")).toHaveLength(17);
    expect(screen.getAllByRole("button", { name: /^Remove treatment-/ })).toHaveLength(8);
    expect(screen.getByRole("button", { name: "treatment-17.csv, matched" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "treatment-16.csv, not evaluated" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Showing 9–16 of 17 files")).toBeInTheDocument();
    expect(screen.queryByText("treatment-17.csv")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Remove treatment-/ })).toHaveLength(8);
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Showing 17–17 of 17 files")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(screen.getAllByRole("button", { name: /^Remove treatment-/ })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Remove treatment-15.csv" }));
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Result" }));
    await user.click(screen.getByRole("option", { name: /^Matched$/ }));
    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
    expect(screen.getByText("Showing 1–1 of 1 filtered files")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "treatment-17.csv, matched" })).toBeInTheDocument();
    expect(screen.getByLabelText("File status summary")).toHaveTextContent("Matched 1 · No match 14 · Not evaluated 1");
    expect(screen.getAllByRole("button", { name: /^Remove treatment-/ })).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Remove treatment-17.csv" }));
    expect(screen.getByText("No files match this filter.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add rule" })).toBeEnabled();
    await user.click(screen.getByRole("combobox", { name: "Result" }));
    await user.click(screen.getByRole("option", { name: "All files" }));
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    expect(triageApiMocks.scanFiles).toHaveBeenCalledTimes(1);
  });

  it("accepts 100 unique files and rejects a 101st without replacing the batch", async () => {
    const user = userEvent.setup();
    const files = Array.from({ length: 100 }, (_, index) => ({
      ...createScan("upload").files[0],
      fileName: `file-${index + 1}.csv`,
      filePath: `file-${index + 1}.csv`,
    }));
    triageApiMocks.scanFiles.mockResolvedValue({ ...createScan("upload"), folderPath: null, manifestId: null, files });
    render(<TriageCatalogPanel onOpened={() => {}} />);
    const input = document.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    await user.upload(input, files.map(file => new File(["data"], file.fileName, { type: "text/csv" })));
    expect(await screen.findByText("Page 1 of 13")).toBeInTheDocument();
    expect(triageApiMocks.scanFiles.mock.calls[0][0].getAll("files")).toHaveLength(100);
    expect(screen.getAllByRole("button", { name: /^Remove file-/ })).toHaveLength(8);

    await user.upload(input, new File(["data"], "file-101.csv", { type: "text/csv" }));
    expect(screen.getByText("Triage already has 100 CSV files.")).toBeInTheDocument();
    expect(triageApiMocks.scanFiles).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Page 1 of 13")).toBeInTheDocument();
  });

  it("restores the filtered page and opens its recording at the reported match", async () => {
    const user = userEvent.setup();
    const manifestId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    const files = Array.from({ length: 9 }, (_, index) => ({
      ...createScan(manifestId).files[0],
      fileName: `matched-${index + 1}.csv`,
      filePath: `matched-${index + 1}.csv`,
      matchedRuleCount: 1,
      firstRuleSampleSequence: index + 1,
    }));
    const scan = { ...createScan(manifestId), folderPath: null, files };
    triageApiMocks.scanFiles.mockResolvedValue(scan);
    triageApiMocks.getManifestScan.mockResolvedValue(scan);
    triageApiMocks.checkStale.mockResolvedValue({ manifestId, scannedAtUtc: scan.scannedAtUtc, files: [] });
    const opened = { sessionId: "session", recordingId: "recording", recordingName: "matched-9.csv", sampleCount: 10, status: "Ready", warnings: null };
    recordingApiMocks.importCsv.mockResolvedValue(opened);
    const onOpened = vi.fn();
    const view = render(<TriageCatalogPanel onOpened={onOpened} />);
    const input = document.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    await user.upload(input, files.map(file => new File(["data"], file.fileName, { type: "text/csv" })));
    await screen.findByText("Page 1 of 2");
    await user.click(screen.getByRole("combobox", { name: "Result" }));
    await user.click(screen.getByRole("option", { name: /^Matched$/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "matched-9.csv, matched" }));
    await waitFor(() => expect(onOpened).toHaveBeenCalledWith(opened, 9));
    view.unmount();

    render(<TriageCatalogPanel onOpened={onOpened} />);
    await screen.findByText("Restored from last scan snapshot.");
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(screen.getByText("Showing 9–9 of 9 filtered files")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "matched-9.csv, matched" })).toBeInTheDocument();
    expect(screen.queryByText("matched-1.csv")).not.toBeInTheDocument();
    expect(triageApiMocks.scanFiles).toHaveBeenCalledTimes(1);
  });

  it("warns and leaves out files once the upload reaches 512 MB", async () => {
    const user = userEvent.setup();
    triageApiMocks.scanFiles.mockResolvedValue({
      ...createScan("upload"),
      folderPath: null,
      manifestId: null,
      files: [{
        ...createScan("upload").files[0],
        fileName: "a.csv",
        filePath: "a.csv",
      }],
    });

    render(<TriageCatalogPanel onOpened={() => {}} />);
    const input = document.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    const fits = new File(["a"], "a.csv", { type: "text/csv" });
    const over = new File(["b"], "b.csv", { type: "text/csv" });
    Object.defineProperty(fits, "size", { value: 400 * 1024 * 1024 });
    Object.defineProperty(over, "size", { value: 200 * 1024 * 1024 });
    await user.upload(input, [fits, over]);

    expect(await screen.findByText("a.csv")).toBeInTheDocument();
    expect(screen.getByText("Triage can upload 512 MB at a time. Left out b.csv (200 MB).").closest('[role="alert"]'))
      .toBeInTheDocument();
    const uploaded = (triageApiMocks.scanFiles.mock.calls[0][0].getAll("files") as File[])
      .map((file) => file.name);
    expect(uploaded).toEqual(["a.csv"]);
  });

  it("chooses a file while a rule is unfinished, then applies the finished rule", async () => {
    const user = userEvent.setup();
    localStorage.setItem("metricbreak-triage-session", JSON.stringify({
      schemaVersion: 1,
      folderPath: "",
      rules: [{
        id: "rule-1",
        kind: "MissingData",
        channelName: "",
        operator: "GreaterThan",
        threshold: "",
        value: "",
        minimumSeconds: "",
        sampleCount: "",
        durationSeconds: "",
      }],
      filters: { status: "Any", priority: "Any", rule: "Any", quality: "Any", stale: "Any" },
      sort: "priority",
      lastScan: null,
      removedFilePaths: [],
    }));
    triageApiMocks.scanFiles.mockResolvedValue({
      ...createScan("upload"),
      folderPath: null,
      manifestId: null,
      files: [{
        ...createScan("upload").files[0],
        fileName: "a.csv",
        filePath: "a.csv",
      }],
    });

    render(<TriageCatalogPanel onOpened={() => {}} />);
    const input = document.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    await user.upload(input, new File(["a"], "a.csv", { type: "text/csv" }));

    expect(await screen.findByText("a.csv")).toBeInTheDocument();
    expect(triageApiMocks.scanFiles).toHaveBeenCalledTimes(1);
    expect(triageApiMocks.scanFiles.mock.calls[0][0].get("rules")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Rules: 3" }));
    expect(screen.getByText("Rule 3 needs a missing-data duration greater than zero.")).toBeInTheDocument();

    const duration = screen.getByRole("textbox", { name: "Longer than (seconds)" });
    await user.type(duration, "5");
    expect(triageApiMocks.scanFiles).toHaveBeenCalledTimes(1);
    await user.tab();
    await waitFor(() => expect(triageApiMocks.scanFiles).toHaveBeenCalledTimes(2));
    expect(JSON.parse(String(triageApiMocks.scanFiles.mock.calls[1][0].get("rules")))).toEqual([
      { kind: "MissingRows", sampleCount: 1 },
      { kind: "DuplicateTimestamps", sampleCount: 1 },
      { kind: "MissingData", minimumSeconds: 5 },
    ]);
  });

  it("opens the next chosen CSV after returning to triage", async () => {
    const user = userEvent.setup();
    const manifestId = "abababab-abab-abab-abab-abababababab";
    const onOpened = vi.fn();
    const uploadScan = (names: string[]): TriageScan => ({
      ...createScan(manifestId),
      folderPath: null,
      files: names.map((name) => ({
        ...createScan(manifestId).files[0],
        fileName: name,
        filePath: name,
        ruleResults: [{
          ruleIndex: 0,
          summary: "Pressure > 500",
          status: "Unmatched",
          matchCount: 0,
          firstSampleSequence: null,
          firstTimestamp: null,
          detail: null,
        }],
      })),
    });
    triageApiMocks.scanFiles.mockResolvedValue(uploadScan(["a.csv", "b.csv"]));
    triageApiMocks.getManifestScan.mockResolvedValue(uploadScan(["a.csv", "b.csv"]));
    triageApiMocks.checkStale.mockResolvedValue({
      manifestId,
      scannedAtUtc: "2026-11-08T10:00:00Z",
      files: [],
    });
    const opened = {
      sessionId: "99999999-9999-9999-9999-999999999999",
      recordingId: "88888888-8888-8888-8888-888888888888",
      recordingName: "b.csv",
      sampleCount: 2,
      status: "Ready",
      warnings: null,
    };
    recordingApiMocks.importCsv.mockResolvedValue(opened);

    const first = render(<TriageCatalogPanel onOpened={onOpened} />);
    const input = document.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    await user.upload(input, [
      new File(["a"], "a.csv", { type: "text/csv" }),
      new File(["b"], "b.csv", { type: "text/csv" }),
    ]);
    expect(await screen.findByText("b.csv")).toBeInTheDocument();

    first.unmount();
    render(<TriageCatalogPanel onOpened={onOpened} />);
    expect(await screen.findByText("Restored from last scan snapshot.")).toBeInTheDocument();

    const card = screen.getByRole("button", { name: "b.csv, no match" });
    expect(card).toHaveTextContent("Open from start");
    await user.click(card);

    await waitFor(() => {
      expect(recordingApiMocks.importCsv).toHaveBeenCalledTimes(1);
      expect(onOpened).toHaveBeenCalledWith(opened, 0);
    });
    expect(recordingApiMocks.importCsv.mock.calls[0][0]).toMatchObject({ name: "b.csv" });
  });

  it("opens a restored upload from the saved copy", async () => {
    const user = userEvent.setup();
    const manifestId = "12121212-1212-1212-1212-121212121212";
    const onOpened = vi.fn();
    saveSessionWithLastScan(manifestId);
    triageApiMocks.getManifestScan.mockResolvedValue({
      ...createScan(manifestId),
      folderPath: null,
      files: [
        {
          ...createScan(manifestId).files[0],
          filePath: "pump.csv",
          firstRuleSampleSequence: 7,
          matchedRuleCount: 1,
        },
      ],
    });
    triageApiMocks.checkStale.mockResolvedValue({
      manifestId,
      scannedAtUtc: "2026-11-08T10:00:00Z",
      files: [],
    });
    const opened = {
      sessionId: "99999999-9999-9999-9999-999999999999",
      recordingId: "88888888-8888-8888-8888-888888888888",
      recordingName: "pump.csv",
      sampleCount: 8,
      status: "Ready",
      warnings: null,
    };
    triageApiMocks.openUpload.mockResolvedValue(opened);

    render(<TriageCatalogPanel onOpened={onOpened} />);
    expect(await screen.findByText("pump.csv")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "pump.csv, matched" }));

    await waitFor(() => {
      expect(triageApiMocks.openUpload).toHaveBeenCalledWith(manifestId, "pump.csv", 7);
      expect(onOpened).toHaveBeenCalledWith(opened, 7);
    });
    expect(recordingApiMocks.importCsv).not.toHaveBeenCalled();
  });

  it("asks for an uploaded CSV again when the saved copy is missing", async () => {
    const user = userEvent.setup();
    const manifestId = "12121212-1212-1212-1212-121212121212";
    const onOpened = vi.fn();
    saveSessionWithLastScan(manifestId);
    triageApiMocks.getManifestScan.mockResolvedValue({
      ...createScan(manifestId),
      folderPath: null,
      files: [
        {
          ...createScan(manifestId).files[0],
          filePath: "pump.csv",
          firstRuleSampleSequence: 7,
          matchedRuleCount: 1,
        },
      ],
    });
    triageApiMocks.checkStale.mockResolvedValue({
      manifestId,
      scannedAtUtc: "2026-11-08T10:00:00Z",
      files: [],
    });
    const opened = {
      sessionId: "99999999-9999-9999-9999-999999999999",
      recordingId: "88888888-8888-8888-8888-888888888888",
      recordingName: "pump.csv",
      sampleCount: 8,
      status: "Ready",
      warnings: null,
    };
    recordingApiMocks.importCsv.mockResolvedValue(opened);

    render(<TriageCatalogPanel onOpened={onOpened} />);
    expect(await screen.findByText("pump.csv")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "pump.csv, matched" }));
    expect(screen.queryByText(/no longer available locally/)).not.toBeInTheDocument();
    expect(triageApiMocks.openFile).not.toHaveBeenCalled();

    const reopen = [...document.querySelectorAll('input[type="file"]')].find(
      (input) => !input.hasAttribute("multiple"),
    ) as HTMLInputElement;
    await user.upload(reopen, new File(["other"], "other.csv", { type: "text/csv" }));
    expect(await screen.findByText("Choose pump.csv to open this chart.")).toBeInTheDocument();
    expect(recordingApiMocks.importCsv).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "pump.csv, matched" }));
    await user.upload(reopen, new File(["pump"], "pump.csv", { type: "text/csv" }));

    await waitFor(() => {
      expect(recordingApiMocks.importCsv).toHaveBeenCalledTimes(1);
      expect(onOpened).toHaveBeenCalledWith(opened, 7);
    });
  });
});
