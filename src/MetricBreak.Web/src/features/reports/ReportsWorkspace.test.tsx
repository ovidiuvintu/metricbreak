import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DomainPresentationProvider } from "../../presentation/DomainPresentationProvider";
import { DOMAIN_STORAGE_KEY } from "../../presentation/domainPresentation";
import { ApiError } from "../../shared/api/httpClient";
import * as reportFile from "../../shared/reportFile";
import { investigationApi } from "../investigations/investigationApi";
import type { InvestigationSummary } from "../investigations/investigationTypes";
import { recordingCatalogApi, type RecordingCatalogItem } from "../recordings/recordingCatalogApi";
import { triageApi, type TriageFile } from "../triage/triageApi";
import { defaultTriageFilters } from "../triage/triageReview";
import { createDefaultTriageRules } from "../triage/triageRules";
import { saveTriageSessionState } from "../triage/triageSessionStorage";
import { catalogKey, type WellTriageCache } from "../triage/wellTriageSnapshot";
import { ReportsWorkspace } from "./ReportsWorkspace";

const date = "2026-12-20T10:00:00Z";
const recordings: RecordingCatalogItem[] = ["1", "2"].map(id => ({
  recordingId: id, name: `Treatment ${id}`, sourceName: `${id}.csv`, sourceContentHash: `hash-${id}`,
  sourceSizeInBytes: 100, sampleCount: 5, importedAtUtc: date,
}));
const auditedFile: TriageFile = {
  fileName: "1.csv", filePath: "1.csv", sizeInBytes: 100, status: "Scanned",
  sampleCount: 5, lastWriteTimeUtc: date, error: null, startTimestampNanoseconds: 0,
  endTimestampNanoseconds: 4e9, timestampStart: date, timestampEnd: date, timestampOrigin: "Elapsed",
  channels: [], timestampQuality: null, missingData: null, importIssues: [],
  ruleResults: [{ ruleIndex: 0, summary: "Missing rows", status: "Matched", matchCount: 1, firstSampleSequence: 2, firstTimestamp: date, detail: null }],
  matchedRuleCount: 1, firstRuleSampleSequence: 2, firstRuleTimestamp: date, auditReceiptId: "receipt-1",
};
const cache: WellTriageCache = {
  projectId: "well-a", catalogKey: catalogKey(recordings), rules: createDefaultTriageRules(),
  channelMappings: [], rows: [{ recordingId: "1", file: auditedFile }, { recordingId: "2", error: "Failed" }],
  scannedAt: date, auditBatchId: "batch-1",
};
const item: InvestigationSummary = {
  investigationId: "i1", investigationName: "Pressure excursion", recordingName: "Treatment 1",
  relativePath: "i1", exportedAtUtc: date, sourceContentHash: "hash-1", sourceSizeInBytes: 100,
};
const html = "<html><body><h1>Report evidence</h1></body></html>";
const htmlFile = { blob: Object.assign(new Blob([html], { type: "text/html" }), { text: async () => html }), fileName: "report.html" };
const excelFile = { blob: new Blob(["workbook"]), fileName: "audit.xlsx" };
const props = () => ({
  projectId: "well-a", projectName: "Falcon 61H", activeInvestigationId: null, wellScan: cache,
  onSelectWell: vi.fn(), onOpenTriage: vi.fn(), onOpenInvestigations: vi.fn(), onOpenInvestigation: vi.fn(),
});
function renderReports(overrides: Partial<Parameters<typeof ReportsWorkspace>[0]> = {}) {
  const options = { ...props(), ...overrides };
  const view = render(<DomainPresentationProvider><ReportsWorkspace {...options} /></DomainPresentationProvider>);
  return { ...view, options };
}
const well = () => within(screen.getByRole("region", { name: "Well QA/QC Exception Report" }));
const investigation = () => within(screen.getByRole("region", { name: "Treatment QA/QC & investigation reports" }));
const manual = () => within(screen.getByRole("region", { name: "Manual batch QA/QC Exception Report" }));
beforeEach(() => {
  localStorage.setItem(DOMAIN_STORAGE_KEY, "frac");
  vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings });
  vi.spyOn(investigationApi, "listProjectInvestigations").mockResolvedValue({ investigations: [] });
  vi.spyOn(investigationApi, "listWorkspaceInvestigations").mockResolvedValue({ investigations: [] });
  vi.spyOn(reportFile, "downloadReportFile").mockImplementation(() => {});
});
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });

describe("Reports workspace", () => {
  it("previews a saved well scan with its original receipts and all treatment IDs, then downloads the exact preview bytes", async () => {
    const request = vi.spyOn(triageApi, "getWellAuditReport").mockResolvedValue(htmlFile);
    const scan = vi.spyOn(triageApi, "scanProjectRecording");
    renderReports();
    await waitFor(() => expect(well().getByRole("button", { name: "Preview HTML" })).toBeEnabled());
    expect(well().getByText(/1 of 2 treatments have saved evidence/)).toBeVisible();
    expect(well().getByText(/Treatments without saved receipts/)).toBeVisible();
    fireEvent.click(well().getByRole("button", { name: "Preview HTML" }));
    const dialog = await screen.findByRole("dialog", { name: "Well QA/QC Exception Report" });
    expect(request).toHaveBeenCalledWith("well-a", "batch-1", ["receipt-1"], ["1", "2"]);
    expect(within(dialog).getByTitle("HTML report preview")).toHaveAttribute("sandbox", "");
    expect(within(dialog).getByTitle("HTML report preview")).toHaveAttribute("srcdoc", html);
    expect(reportFile.downloadReportFile).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Download HTML" }));
    expect(reportFile.downloadReportFile).toHaveBeenCalledWith(htmlFile);
    expect(request).toHaveBeenCalledOnce();
    expect(scan).not.toHaveBeenCalled();
  });

  it.each([
    ["wrong well", { ...cache, projectId: "well-b" }, "no completed scan snapshot"],
    ["changed catalog", { ...cache, catalogKey: "old" }, "catalog changed"],
    ["edited rules", { ...cache, draftRules: cache.rules.map(rule => ({ ...rule, enabled: false })) }, "Rules or channel mappings have changed"],
    ["edited mappings", { ...cache, draftChannelMappings: [{ requested: "Pressure", channel: { name: "P", unit: "psi", valueType: "Numeric" } }] }, "Rules or channel mappings have changed"],
    ["missing receipts", { ...cache, rows: [] }, "No saved audit receipts"],
  ] satisfies [string, WellTriageCache, string][])("blocks an unsuited scan: %s", async (_name, invalidScan, reason) => {
    renderReports({ wellScan: invalidScan });
    expect(await well().findByText(new RegExp(reason, "i"))).toBeVisible();
    expect(well().getByRole("button", { name: "Preview HTML" })).toBeDisabled();
    expect(well().getByRole("button", { name: "Download HTML" })).toBeDisabled();
  });

  it("uses only saved investigations in the active well, supports a breakpoint-only workbook, and disables Excel when no evidence is saved", async () => {
    const second = { ...item, investigationId: "i2", recordingName: "Treatment 2", investigationName: "Baseline" };
    vi.mocked(investigationApi.listProjectInvestigations).mockResolvedValue({ investigations: [item, second] });
    vi.spyOn(investigationApi, "getInvestigation").mockImplementation(async id => ({
      schemaVersion: 1, investigationId: id, session: { sequenceNumber: 2, breakpointHit: id === "i1" ? { sequenceNumber: 2 } : null },
    }));
    vi.spyOn(investigationApi, "listBookmarks").mockResolvedValue({ bookmarks: [] });
    const getExcel = vi.spyOn(investigationApi, "getBookmarkWorkbook").mockResolvedValue(excelFile);
    const getHtml = vi.spyOn(investigationApi, "getHtmlReport").mockResolvedValue(htmlFile);
    const user = userEvent.setup();
    const { options } = renderReports({ activeInvestigationId: "i1" });
    await waitFor(() => expect(investigation().getByRole("button", { name: "Download Excel" })).toBeEnabled());
    expect(investigationApi.listProjectInvestigations).toHaveBeenCalledWith("well-a");
    expect(investigationApi.listWorkspaceInvestigations).not.toHaveBeenCalled();
    fireEvent.click(investigation().getByRole("button", { name: "Download Excel" }));
    await waitFor(() => expect(reportFile.downloadReportFile).toHaveBeenCalledWith(excelFile));
    expect(getExcel).toHaveBeenCalledWith("i1", "well-a");
    await user.click(investigation().getByRole("button", { name: "Open investigation" }));
    expect(options.onOpenInvestigation).toHaveBeenCalledWith("i1", "well-a");

    await user.click(investigation().getByRole("combobox", { name: "Treatment / investigation" }));
    await user.click(await screen.findByRole("option", { name: /Treatment 2 — Baseline/ }));
    await investigation().findByText(/Excel audit export requires a saved bookmark or breakpoint hit/);
    expect(investigation().getByRole("button", { name: "Download Excel" })).toBeDisabled();
    fireEvent.click(investigation().getByRole("button", { name: "Download HTML" }));
    await waitFor(() => expect(getHtml).toHaveBeenCalledWith("i2", "well-a"));
  });

  it("provides clear next steps with no active well or saved investigation", async () => {
    const { options } = renderReports({ projectId: null, projectName: null, wellScan: null });
    expect(await well().findByText(/Open a well to generate/)).toBeVisible();
    fireEvent.click(well().getByRole("button", { name: "Select well" }));
    expect(options.onSelectWell).toHaveBeenCalledOnce();
    expect(await investigation().findByText(/No saved investigations in this scope/)).toBeVisible();
    expect(investigation().getByRole("button", { name: "Download HTML" })).toBeDisabled();
    expect(investigationApi.listWorkspaceInvestigations).toHaveBeenCalledOnce();
    fireEvent.click(manual().getByRole("button", { name: "Go to manual triage" }));
    expect(options.onOpenTriage).toHaveBeenCalledWith(true);
  });

  it("loads the scoped saved manual manifest and exports that batch without the well receipts", async () => {
    saveTriageSessionState({
      folderPath: "", rules: cache.rules, filters: defaultTriageFilters, sort: "priority", removedFilePaths: ["ignored filter"],
      lastScan: { manifestId: "manifest-a", folderPath: null, scannedAtUtc: date, rulesVersion: "1", parserVersion: "1" },
    }, "well-a");
    const load = vi.spyOn(triageApi, "getManifestScan").mockResolvedValue({
      manifestId: "manifest-a", scannedAtUtc: date, folderPath: null, truncated: false,
      omittedFileCount: 0, rulesVersion: "1", parserVersion: "1", files: [auditedFile],
    });
    const download = vi.spyOn(triageApi, "getBatchAuditReport").mockResolvedValue(htmlFile);
    renderReports();
    await waitFor(() => expect(manual().getByRole("button", { name: "Download HTML" })).toBeEnabled());
    expect(load).toHaveBeenCalledWith("manifest-a");
    fireEvent.click(manual().getByRole("button", { name: "Download HTML" }));
    await waitFor(() => expect(download).toHaveBeenCalledWith("manifest-a"));
  });

  it("reports an unavailable data service in plain language", async () => {
    vi.spyOn(triageApi, "getWellAuditReport").mockRejectedValue(new ApiError(502, "RequestFailed", "Request failed (502)."));
    renderReports();
    await waitFor(() => expect(well().getByRole("button", { name: "Download HTML" })).toBeEnabled());
    fireEvent.click(well().getByRole("button", { name: "Download HTML" }));
    expect(await screen.findByText(/MetricBreak is not connected to its data service/)).toBeVisible();
    expect(reportFile.downloadReportFile).not.toHaveBeenCalled();
  });

  it("does not download a late report after leaving the workspace", async () => {
    let resolve!: (file: typeof htmlFile) => void;
    const pending = new Promise<typeof htmlFile>(success => { resolve = success; });
    vi.spyOn(triageApi, "getWellAuditReport").mockReturnValue(pending);
    const view = renderReports();
    await waitFor(() => expect(well().getByRole("button", { name: "Download HTML" })).toBeEnabled());
    fireEvent.click(well().getByRole("button", { name: "Download HTML" }));
    view.unmount();
    resolve(htmlFile);
    await pending;
    await Promise.resolve();
    expect(reportFile.downloadReportFile).not.toHaveBeenCalled();
  });
});
