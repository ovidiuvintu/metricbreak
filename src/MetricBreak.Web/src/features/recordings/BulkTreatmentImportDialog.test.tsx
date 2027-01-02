import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BulkTreatmentImportDialog } from "./BulkTreatmentImportDialog";
import { csvMappingApi } from "./csvMappingApi";
import { recordingApi, type TimestampPreview } from "./recordingApi";
import { recordingCatalogApi, type WellAssignmentDestination } from "./recordingCatalogApi";
import type { WellMatchResult } from "./recordingTypes";

const matching = {
  columns: [{ index: 0, name: "Timestamp", unit: null }, { index: 1, name: "Pressure", unit: "psi" }],
  suggestedColumnIndex: 0, suggestedColumnName: "Timestamp", suggestedFormat: "Iso8601",
  ambiguous: false, appliedColumnIndex: 0, appliedFormat: "Iso8601",
  timestampOrigin: "Unix" as const,
  preview: [{ sampleIndex: 0, raw: "2026-12-20T10:00:00Z", normalized: "2026-12-20T10:00:00Z" }],
  note: null,
} satisfies TimestampPreview;

const first = new File(["Timestamp,Pressure [psi]\n2026-12-20T10:00:00Z,100\n"], "Treatment01.csv", { type: "text/csv" });
const second = new File(["Timestamp,Pressure [psi]\n2026-12-20T10:00:00Z,110\n"], "Treatment02.csv", { type: "text/csv" });
const mismatch = new File(["Time,Rate\n0,1\n"], "Other.csv", { type: "text/csv" });

const alpha: WellAssignmentDestination = { projectId: "well-a", wellName: "Alpha 1H", apiUwi: "0112345678", rootPath: "C:/wells/Alpha" };
const beta: WellAssignmentDestination = { projectId: "well-b", wellName: "Beta 2H", apiUwi: "0212345678", rootPath: "C:/wells/Beta" };
const matched = (well: WellAssignmentDestination): WellMatchResult => ({
  status: "Matched", detectedWellName: well.wellName, normalizedApiUwi: well.apiUwi,
  suggestedWell: { ...well, matchesName: true, matchesApi: true }, candidates: [], issues: [],
});
const gamma: WellAssignmentDestination = { projectId: "well-c", wellName: "Falcon 61H", apiUwi: "42999000061", rootPath: "C:/wells/Falcon" };
const unidentified: WellMatchResult = { status: "Unassigned", detectedWellName: null, normalizedApiUwi: null,
  suggestedWell: null, candidates: [], issues: [] };

const unmatched = (wellName: string | null, apiUwi: string | null): WellMatchResult => ({
  ...unidentified, status: "NoMatch", detectedWellName: wellName, normalizedApiUwi: apiUwi,
});

async function confirmCreation(user: ReturnType<typeof userEvent.setup>, file: File) {
  await user.click(await screen.findByRole("button", { name: `Create well for ${file.name}` }));
  const dialog = screen.getByRole("dialog", { name: "Create well from CSV metadata" });
  const confirm = within(dialog).getByRole("button", { name: "Create on import" });
  expect(confirm).toBeDisabled();
  await user.click(within(dialog).getByRole("checkbox", { name: "I confirm this well identity" }));
  await user.click(confirm);
}

function mockImports() {
  vi.spyOn(recordingCatalogApi, "listWellDestinations").mockResolvedValue([alpha, beta]);
  const imported = vi.spyOn(recordingApi, "importCsv").mockImplementation(async (file) => ({
    sessionId: `session-${file.name}`, recordingId: `id-${file.name}`, recordingName: file.name,
    sampleCount: 1, status: "Ready",
  }));
  const assign = vi.spyOn(recordingCatalogApi, "assignUnassigned").mockResolvedValue(undefined);
  const close = vi.spyOn(recordingApi, "closeSession").mockResolvedValue(undefined);
  const create = vi.spyOn(recordingCatalogApi, "createWellFromRecording").mockResolvedValue(gamma);
  return { imported, assign, close, create };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("BulkTreatmentImportDialog", () => {
  it("offers to open the only confirmed destination after successful import, without automatically switching", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...matching, wellMatch: matched(alpha) });
    mockImports();
    const onOpenWell = vi.fn().mockResolvedValue(true);
    const onImported = vi.fn();
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId={null} onClose={onClose} onImported={onImported} onOpenWell={onOpenWell} />);
    await user.upload(screen.getByLabelText("Select CSV files"), [first, second]);
    await user.click(await screen.findByRole("button", { name: "Import 2 files" }));
    expect(await screen.findByText("2 imported · 0 skipped · 0 failed")).toBeVisible();
    expect(screen.getByText("2 treatments assigned")).toBeVisible();
    expect(onImported).toHaveBeenCalledWith(expect.objectContaining({
      imported: 2, assigned: 2, wells: [{ well: alpha, count: 2 }],
    }));
    expect(onOpenWell).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Stay here" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "View treatments in Alpha 1H" }));
    expect(onOpenWell).toHaveBeenCalledWith(alpha);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("keeps completed import evidence visible if opening its destination fails", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...matching, wellMatch: matched(alpha) });
    const { imported } = mockImports();
    const onOpenWell = vi.fn().mockRejectedValueOnce(new Error("Well storage unavailable.")).mockResolvedValueOnce(false);
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId={null} onClose={onClose} onImported={vi.fn()} onOpenWell={onOpenWell} />);
    await user.upload(screen.getByLabelText("Select CSV files"), first);
    await user.click(await screen.findByRole("button", { name: "Import 1 file" }));
    const view = await screen.findByRole("button", { name: "View treatments in Alpha 1H" });
    await user.click(view);
    expect(await screen.findByText(/Treatments remain imported, but the well could not be opened.*Well storage unavailable/)).toBeVisible();
    expect(screen.getByText("1 imported · 0 skipped · 0 failed")).toBeVisible();
    expect(onClose).not.toHaveBeenCalled();
    await user.click(view);
    expect(await screen.findByText(/The well was not opened. Your imported treatments remain saved/)).toBeVisible();
    expect(onClose).not.toHaveBeenCalled();
    expect(imported).toHaveBeenCalledOnce();
  });

  it("offers each confirmed well for a multi-well import rather than selecting one arbitrarily", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockImplementation(async file => ({
      ...matching, wellMatch: matched(file === first ? alpha : beta),
    }));
    mockImports();
    const onOpenWell = vi.fn().mockResolvedValue(true);
    const onViewWells = vi.fn();
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId={null} onClose={vi.fn()} onImported={vi.fn()}
      onOpenWell={onOpenWell} onViewWells={onViewWells} />);
    await user.upload(screen.getByLabelText("Select CSV files"), [first, second]);
    await user.click(await screen.findByRole("button", { name: "Import 2 files" }));
    expect(await screen.findByText("2 imported · 0 skipped · 0 failed")).toBeVisible();
    expect(onOpenWell).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "View wells" })).toBeVisible();
    expect(screen.getByRole("button", { name: "View treatments in Alpha 1H · 0112345678" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "View treatments in Beta 2H · 0212345678" }));
    expect(onOpenWell).toHaveBeenCalledWith(beta);
  });

  it("confirms detected separate date and time columns for bulk imports", async () => {
    const raw = new File(["Date,Time,Pressure\n05/06/2026,09:05:00,100\n"], "split.csv", { type: "text/csv" });
    const unresolved: TimestampPreview = {
      ...matching, columns: [{ index: 0, name: "Date", unit: null }, { index: 1, name: "Time", unit: null },
        { index: 2, name: "Pressure", unit: "psi" }],
      appliedTimeColumnIndex: 1, suggestedTimeColumnIndex: 1, suggestedFormat: "", appliedFormat: "",
      timestampOrigin: null, ambiguous: true, preview: [], note: "Choose date order.", wellMatch: unidentified,
    };
    const chosen: TimestampPreview = {
      ...unresolved, appliedFormat: "CalendarMonthFirst", timestampOrigin: "Unix",
      preview: [{ sampleIndex: 0, raw: "05/06/2026 09:05:00", normalized: "2026-05-06T09:05:00Z" }],
    };
    const inspect = vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValueOnce(unresolved).mockResolvedValue(chosen);
    const { imported } = mockImports();
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId={null} onClose={vi.fn()} onImported={vi.fn()} />);
    await user.upload(screen.getByLabelText("Select CSV files"), raw);
    expect(await screen.findByRole("combobox", { name: "Date column" })).toHaveTextContent("Date");
    expect(screen.getByRole("combobox", { name: "Time column (optional)" })).toHaveTextContent("Time");
    expect(screen.getByRole("button", { name: "Import 1 file" })).toBeDisabled();
    await user.click(screen.getByRole("combobox", { name: "Timestamp format" }));
    await user.click(screen.getByRole("option", { name: /Month-first date/ }));
    expect(await screen.findByText(/2026-05-06T09:05:00Z/)).toBeVisible();
    const mapping = { columnIndex: 0, format: "CalendarMonthFirst", timeColumnIndex: 1 };
    expect(inspect).toHaveBeenLastCalledWith(raw, mapping);
    await user.click(screen.getByRole("button", { name: "Import 1 file" }));
    expect(await screen.findByText("1 imported · 0 skipped · 0 failed")).toBeVisible();
    expect(imported).toHaveBeenCalledWith(raw, mapping);
  }, 15_000);

  it("opens the timestamp tab when an Excel serial date system needs confirmation", async () => {
    const raw = new File(["Timestamp,Pressure\n46156.5,100\n"], "excel.csv", { type: "text/csv" });
    const unresolved: TimestampPreview = {
      ...matching, suggestedFormat: "", appliedFormat: "", timestampOrigin: null, ambiguous: true, preview: [],
      note: "Confirm the Excel date system.", wellMatch: unidentified,
    };
    const chosen: TimestampPreview = {
      ...unresolved, appliedFormat: "ExcelSerial1900", timestampOrigin: "Unix",
      preview: [{ sampleIndex: 0, raw: "46156.5", normalized: "2026-05-14T12:00:00Z" }],
    };
    const inspect = vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValueOnce(unresolved).mockResolvedValue(chosen);
    const { imported } = mockImports();
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId={null} onClose={vi.fn()} onImported={vi.fn()} />);
    await user.upload(screen.getByLabelText("Select CSV files"), raw);
    const format = await screen.findByRole("combobox", { name: "Timestamp format" });
    expect(screen.getByRole("tab", { name: "Timestamp" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Import 1 file" })).toBeDisabled();
    await user.click(format);
    await user.click(screen.getByRole("option", { name: "Excel serial date (1900 system)" }));
    expect(await screen.findByText(/46156.5 → 2026-05-14T12:00:00Z/)).toBeVisible();
    expect(inspect).toHaveBeenLastCalledWith(raw, { columnIndex: 0, format: "ExcelSerial1900" });
    await user.click(screen.getByRole("button", { name: "Import 1 file" }));
    expect(await screen.findByText(/1 imported/)).toBeVisible();
    expect(imported).toHaveBeenCalledWith(raw, { columnIndex: 0, format: "ExcelSerial1900" });
  }, 15_000);

  it("ignores outside clicks before and after selecting files, preserving reviewed treatment edits", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...matching, wellMatch: matched(alpha) });
    const { imported } = mockImports();
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<BulkTreatmentImportDialog open projectId="well-a" onClose={onClose} onImported={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "Import treatments" });
    const clickOutside = () => user.click(dialog.closest(".MuiDialog-container")!);
    await clickOutside();
    expect(onClose).not.toHaveBeenCalled();
    await user.upload(screen.getByLabelText("Select CSV files"), first);
    const table = await screen.findByRole("table", { name: "CSV import review" });
    const name = within(table).getByRole("textbox", { name: "Treatment name" });
    await user.clear(name);
    await user.type(name, "Reviewed treatment");
    await clickOutside();
    expect(onClose).not.toHaveBeenCalled();
    expect(name).toHaveValue("Reviewed treatment");
    expect(dialog).toBeVisible();
    expect(imported).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("still honors Escape while selecting files", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<BulkTreatmentImportDialog open projectId={null} onClose={onClose} onImported={vi.fn()} />);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("confirms one mapping, assigns two matching files across wells, and skips a different header", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockImplementation(async (file) => {
      if (file.name === "Other.csv") {
        return { ...matching, columns: [{ index: 0, name: "Time", unit: null }, { index: 1, name: "Rate", unit: null }] };
      }
      return { ...matching, wellMatch: matched(file.name === first.name ? alpha : beta) };
    });
    const { imported, assign, close } = mockImports();
    const save = vi.spyOn(csvMappingApi, "save").mockResolvedValue({
      id: "map", name: "Logger", columns: matching.columns.map(column => ({ name: column.name, unit: column.unit ?? null })),
      timestampColumnIndex: 0, timestampFormat: "Iso8601",
    });
    const onImported = vi.fn();
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId="well-a" onClose={vi.fn()} onImported={onImported} />);

    await user.upload(screen.getByLabelText("Select CSV files"), [first, second, mismatch]);
    expect(await screen.findByText(/Confirm the mapping from Treatment01.csv/)).toBeVisible();
    expect(screen.getByText(/1 file does not share this header/)).toBeVisible();
    await user.click(screen.getByRole("tab", { name: /Channel mapping/ }));
    await user.click(screen.getByRole("checkbox", { name: "Save CSV mapping for matching files" }));
    await user.type(screen.getByRole("textbox", { name: "Mapping name" }), "Logger");
    await user.click(screen.getByRole("button", { name: "Import 2 files" }));

    expect(await screen.findByText("2 imported · 1 skipped · 0 failed")).toBeVisible();
    expect(screen.getByText("2 assigned · 0 unassigned · 0 assignment unconfirmed")).toBeVisible();
    expect(screen.getByText(/Other.csv: skipped/)).toBeVisible();
    expect(imported).toHaveBeenCalledTimes(2);
    expect(imported).toHaveBeenCalledWith(first, { columnIndex: 0, format: "Iso8601" });
    expect(imported).toHaveBeenCalledWith(second, { columnIndex: 0, format: "Iso8601" });
    expect(assign).toHaveBeenCalledWith("id-Treatment01.csv", "well-a", expect.objectContaining({ treatmentName: expect.any(String) }));
    expect(assign).toHaveBeenCalledWith("id-Treatment02.csv", "well-b", expect.objectContaining({ treatmentName: expect.any(String) }));
    expect(close).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ name: "Logger", timestampFormat: "Iso8601" }));
    expect(onImported).toHaveBeenCalledOnce();
  }, 20_000);

  it("exposes channel mapping in the tab bar and keeps review edits and validation when switching tabs", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...matching, wellMatch: matched(alpha) });
    const { imported, assign } = mockImports();
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId="well-a" onClose={vi.fn()} onImported={vi.fn()} />);

    await user.upload(screen.getByLabelText("Select CSV files"), [first, second]);
    const table = await screen.findByRole("table", { name: "CSV import review" });
    const tabs = screen.getByRole("tablist", { name: "Import review sections" });
    const destinationTab = within(tabs).getByRole("tab", { name: "Well destinations" });
    const timestampTab = within(tabs).getByRole("tab", { name: "Timestamp" });
    const channelTab = within(tabs).getByRole("tab", { name: /Channel mapping \(optional\)/ });
    expect(destinationTab).toHaveAttribute("aria-selected", "true");
    expect(channelTab).toBeVisible();
    const row = within(table).getByText(first.name, { exact: true }).closest("tr")!;
    const treatmentName = within(row).getByRole("textbox", { name: "Treatment name" });
    await user.clear(treatmentName);
    await user.type(treatmentName, "Reviewed treatment");

    await user.click(channelTab);
    const panel = screen.getByRole("tabpanel", { name: /Channel mapping/ });
    expect(within(panel).getByRole("button", { name: /Map channel names and units/ })).toHaveAttribute("aria-expanded", "true");
    await user.click(within(panel).getByRole("combobox", { name: "Source channel" }));
    await user.click(await screen.findByRole("option", { name: "Pressure" }));
    await user.click(within(panel).getByRole("button", { name: "Add mapping" }));
    const name = within(panel).getByRole("textbox", { name: "Canonical name for Pressure" });
    await user.clear(name);
    expect(screen.getByRole("button", { name: "Import 2 files" })).toBeDisabled();

    await user.click(timestampTab);
    expect(screen.getByRole("combobox", { name: "Timestamp column" })).toHaveTextContent("Timestamp");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a valid canonical name for every mapped channel.");
    expect(screen.getByRole("button", { name: "Import 2 files" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Review mapping" }));
    await user.type(screen.getByRole("textbox", { name: "Canonical name for Pressure" }), "Treating_Pressure");
    expect(channelTab).toHaveTextContent("1 mapped");

    await user.click(destinationTab);
    expect(treatmentName).toBeVisible();
    expect(treatmentName).toHaveValue("Reviewed treatment");
    await user.click(channelTab);
    expect(screen.getByRole("textbox", { name: "Canonical name for Pressure" })).toHaveValue("Treating_Pressure");

    await user.click(screen.getByRole("button", { name: "Import 2 files" }));
    expect(await screen.findByText("2 imported · 0 skipped · 0 failed")).toBeVisible();
    expect(imported).toHaveBeenCalledWith(first, { columnIndex: 0, format: "Iso8601" }, undefined,
      [{ sourceName: "Pressure", sourceUnit: "psi", name: "Treating_Pressure", unit: "psi", assumedSourceUnit: null }]);
    expect(assign).toHaveBeenCalledWith("id-Treatment01.csv", "well-a", expect.objectContaining({ treatmentName: "Reviewed treatment" }));
  }, 20_000);

  it("shows detected CSV identity and retains unidentified, conflicting and unmatched recordings without a well", async () => {
    const unknown = new File(["csv"], "Well Alpha 1H API 0112345678.csv", { type: "text/csv" });
    const conflict = new File(["csv"], "Conflict.csv", { type: "text/csv" });
    const noMatch = new File(["csv"], "NoMatch.csv", { type: "text/csv" });
    const unavailable = new File(["csv"], "Unavailable.csv", { type: "text/csv" });
    vi.spyOn(recordingApi, "previewTimestamp").mockImplementation(async file => {
      if (file === conflict) return { ...matching,
        metadata: [{ field: "apiUwi", source: "csvHeader", value: alpha.apiUwi! }, { field: "apiUwi", source: "csvHeader", value: beta.apiUwi! }],
        wellMatch: { ...unidentified, status: "ReviewRequired", issues: [{ code: "ConflictingApiUwis", message: "Multiple distinct API/UWI numbers." }] },
      };
      if (file === noMatch) return { ...matching,
        wellMatch: { ...unidentified, status: "NoMatch", detectedWellName: "Unknown 99H" },
      };
      if (file === unavailable) return matching;
      return { ...matching, wellMatch: unidentified };
    });
    const { imported, assign, close, create } = mockImports();
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId={null} onClose={vi.fn()} onImported={vi.fn()} />);
    await user.upload(screen.getByLabelText("Select CSV files"), [unknown, conflict, noMatch, unavailable]);
    const table = await screen.findByRole("table", { name: "CSV import review" });
    expect(within(table).getByText("No CSV identity")).toBeVisible();
    expect(within(table).getByText("Review required")).toBeVisible();
    expect(within(table).getByText("0112345678 · 0212345678")).toBeVisible();
    expect(within(table).getByText("Unknown 99H")).toBeVisible();
    expect(within(table).getByText("Identity unavailable")).toBeVisible();
    expect(screen.getByText(/0 to existing wells · 4 unassigned/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Import 4 files" }));
    expect(await screen.findByText("0 assigned · 4 unassigned · 0 assignment unconfirmed")).toBeVisible();
    expect(imported).toHaveBeenCalledTimes(4);
    expect(assign).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(4);
  }, 20_000);

  it("allows a verified match to be kept unassigned or restored to the matching well", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...matching, wellMatch: matched(alpha) });
    const { assign } = mockImports();
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId="well-a" onClose={vi.fn()} onImported={vi.fn()} />);
    await user.upload(screen.getByLabelText("Select CSV files"), first);
    const table = await screen.findByRole("table", { name: "CSV import review" });
    const destination = within(table).getByRole("combobox", { name: "Destination" });
    expect(destination).not.toHaveAttribute("aria-disabled", "true");
    expect(destination).toHaveTextContent("Alpha 1H");
    await user.click(destination);
    expect(screen.queryByRole("option", { name: /Beta 2H/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: "Unassigned (no well)" }));
    expect(destination).toHaveTextContent("Unassigned (no well)");
    await user.click(destination);
    await user.click(screen.getByRole("option", { name: /Alpha 1H/ }));
    expect(destination).toHaveTextContent("Alpha 1H");
    await user.click(screen.getByRole("button", { name: "Import 1 file" }));
    expect(await screen.findByText("1 assigned · 0 unassigned · 0 assignment unconfirmed")).toBeVisible();
    expect(assign).toHaveBeenCalledWith("id-Treatment01.csv", "well-a", expect.anything());
  });

  it.each([
    ["Ambiguous", "Resolve duplicate well identities before assigning."],
    ["ReviewRequired", "Review the CSV well name and API/UWI against the well identity before assigning."],
    ["Unavailable", "Well identity could not be verified."],
  ] as const)("explains unavailable destinations for %s rather than showing a disabled selector", async (status, explanation) => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({
      ...matching, wellMatch: { ...unidentified, status, detectedWellName: "Existing CSV well" },
    });
    const { assign } = mockImports();
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId="well-a" onClose={vi.fn()} onImported={vi.fn()} />);
    await user.upload(screen.getByLabelText("Select CSV files"), first);
    const table = await screen.findByRole("table", { name: "CSV import review" });
    expect(within(table).queryByRole("combobox", { name: "Destination" })).not.toBeInTheDocument();
    expect(within(table).getByText("Unassigned (no well)")).toBeVisible();
    expect(within(table).getByText(explanation, { exact: false })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Import 1 file" }));
    expect(await screen.findByText("0 assigned · 1 unassigned · 0 assignment unconfirmed")).toBeVisible();
    expect(assign).not.toHaveBeenCalled();
  });

  it("confirms one new well for a batch, defers creation until import, and preserves treatment labels", async () => {
    const files = Array.from({ length: 3 }, (_, index) =>
      new File(["csv"], `Treatment0${index + 1}.csv`, { type: "text/csv" }));
    const noMatch = new File(["csv"], "OtherWell.csv", { type: "text/csv" });
    vi.spyOn(recordingApi, "previewTimestamp").mockImplementation(async file => ({
      ...matching, wellMatch: file === noMatch ? unmatched("Other well", null) : unmatched(gamma.wellName, gamma.apiUwi),
    }));
    const { imported, assign, create, close } = mockImports();
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId="well-a" onClose={vi.fn()} onImported={vi.fn()} />);
    await user.upload(screen.getByLabelText("Select CSV files"), [...files, noMatch]);
    const firstRow = await screen.findByText(files[0].name, { exact: true });
    await confirmCreation(user, files[0]);
    expect(create).not.toHaveBeenCalled();
    expect(imported).not.toHaveBeenCalled();
    const table = screen.getByRole("table", { name: "CSV import review" });
    expect(within(table).getAllByRole("combobox", { name: "Destination" })).toHaveLength(3);
    expect(screen.getByText(/3 to 1 new well · 1 unassigned/)).toBeVisible();
    const label = within(firstRow.closest("tr")!).getByRole("textbox", { name: "Treatment name" });
    await user.clear(label);
    await user.type(label, "Reviewed Falcon treatment");
    await user.click(screen.getByRole("button", { name: "Import 4 files" }));
    expect(await screen.findByText("3 assigned · 1 unassigned · 0 assignment unconfirmed")).toBeVisible();
    expect(screen.getByText(/1 new well created/)).toBeVisible();
    expect(create).toHaveBeenCalledExactlyOnceWith("id-Treatment01.csv", {
      wellName: gamma.wellName, apiUwi: gamma.apiUwi, confirmed: true,
    });
    expect(imported.mock.invocationCallOrder[1]).toBeLessThan(create.mock.invocationCallOrder[0]);
    expect(create.mock.invocationCallOrder[0]).toBeLessThan(assign.mock.invocationCallOrder[0]);
    expect(assign).toHaveBeenCalledTimes(3);
    expect(assign).toHaveBeenCalledWith("id-Treatment01.csv", gamma.projectId, {
      treatmentName: "Reviewed Falcon treatment", stageNumber: "01",
      expectedWellName: gamma.wellName, expectedApiUwi: gamma.apiUwi,
    });
    expect(assign).toHaveBeenCalledWith("id-Treatment02.csv", gamma.projectId, expect.anything());
    expect(assign).toHaveBeenCalledWith("id-Treatment03.csv", gamma.projectId, expect.anything());
    expect(close).toHaveBeenCalledTimes(4);
  }, 30_000);

  it("creates independent wells only for individually confirmed non-overlapping identities", async () => {
    const delta = { ...gamma, projectId: "well-d", wellName: "Delta 2H", apiUwi: "42999000062", rootPath: "C:/wells/Delta" };
    vi.spyOn(recordingApi, "previewTimestamp").mockImplementation(async file => ({
      ...matching, wellMatch: file === first ? unmatched(gamma.wellName, gamma.apiUwi) : unmatched(delta.wellName, delta.apiUwi),
    }));
    const { create, assign } = mockImports();
    create.mockResolvedValueOnce(gamma).mockResolvedValueOnce(delta);
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId={null} onClose={vi.fn()} onImported={vi.fn()} />);
    await user.upload(screen.getByLabelText("Select CSV files"), [first, second]);
    await confirmCreation(user, first);
    expect(screen.getByText(/1 to 1 new well · 1 unassigned/)).toBeVisible();
    await confirmCreation(user, second);
    expect(screen.getByText(/2 to 2 new wells · 0 unassigned/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Import 2 files" }));
    expect(await screen.findByText("2 assigned · 0 unassigned · 0 assignment unconfirmed")).toBeVisible();
    expect(screen.getByText(/2 new wells created/)).toBeVisible();
    expect(create).toHaveBeenCalledTimes(2);
    expect(assign).toHaveBeenCalledWith("id-Treatment01.csv", gamma.projectId, expect.anything());
    expect(assign).toHaveBeenCalledWith("id-Treatment02.csv", delta.projectId, expect.anything());
  }, 20_000);

  it("can cancel the confirmation, undo a plan, and import without creating a well", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...matching, wellMatch: unmatched(gamma.wellName, gamma.apiUwi) });
    const { create, assign } = mockImports();
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId={null} onClose={vi.fn()} onImported={vi.fn()} />);
    await user.upload(screen.getByLabelText("Select CSV files"), [first, second]);
    await user.click(await screen.findByRole("button", { name: `Create well for ${first.name}` }));
    const dialog = screen.getByRole("dialog", { name: "Create well from CSV metadata" });
    expect(dialog).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "Create well from CSV metadata" })).not.toBeInTheDocument();
    await confirmCreation(user, first);
    await user.click(screen.getByRole("button", { name: "Undo well creation" }));
    expect(screen.getByText(/0 to existing wells · 2 unassigned/)).toBeVisible();
    expect(create).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Import 2 files" }));
    expect(await screen.findByText("0 assigned · 2 unassigned · 0 assignment unconfirmed")).toBeVisible();
    expect(create).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it("does not create from excluded or individually unassigned rows; requires the missing well name", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...matching, wellMatch: unmatched(null, gamma.apiUwi) });
    const third = new File(["csv"], "Treatment03.csv", { type: "text/csv" });
    const { create, assign, imported } = mockImports();
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId={null} onClose={vi.fn()} onImported={vi.fn()} />);
    await user.upload(screen.getByLabelText("Select CSV files"), [first, second, third]);
    await user.click(await screen.findByRole("checkbox", { name: `Include ${first.name}` }));
    await user.click(screen.getByRole("button", { name: `Create well for ${second.name}` }));
    const dialog = screen.getByRole("dialog", { name: "Create well from CSV metadata" });
    const confirm = within(dialog).getByRole("button", { name: "Create on import" });
    await user.click(within(dialog).getByRole("checkbox", { name: "I confirm this well identity" }));
    expect(confirm).toBeDisabled();
    const name = within(dialog).getByRole("textbox", { name: "Well name" });
    await user.type(name, gamma.wellName);
    expect(confirm).toBeDisabled(); // edits require a fresh explicit confirmation
    await user.click(within(dialog).getByRole("checkbox", { name: "I confirm this well identity" }));
    await user.click(confirm);
    const row = screen.getByText(second.name, { exact: true }).closest("tr")!;
    await user.click(within(row).getByRole("combobox", { name: "Destination" }));
    await user.click(screen.getByRole("option", { name: "Unassigned (no well)" }));
    await user.click(screen.getByRole("button", { name: "Import 2 files" }));
    expect(await screen.findByText("1 assigned · 1 unassigned · 0 assignment unconfirmed")).toBeVisible();
    expect(imported).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenCalledExactlyOnceWith("id-Treatment03.csv", {
      wellName: gamma.wellName, apiUwi: gamma.apiUwi, confirmed: true,
    });
    expect(assign).toHaveBeenCalledExactlyOnceWith("id-Treatment03.csv", gamma.projectId, expect.anything());
  }, 30_000);

  it("uses the first successful archived treatment as seed if an earlier import fails", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...matching, wellMatch: unmatched(gamma.wellName, gamma.apiUwi) });
    const { create, assign, imported } = mockImports();
    imported.mockRejectedValueOnce(new Error("Bad recording."));
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId={null} onClose={vi.fn()} onImported={vi.fn()} />);
    await user.upload(screen.getByLabelText("Select CSV files"), [first, second]);
    await confirmCreation(user, first);
    await user.click(screen.getByRole("button", { name: "Import 2 files" }));
    expect(await screen.findByText("1 imported · 0 skipped · 1 failed")).toBeVisible();
    expect(create).toHaveBeenCalledExactlyOnceWith("id-Treatment02.csv", expect.objectContaining({ confirmed: true }));
    expect(assign).toHaveBeenCalledExactlyOnceWith("id-Treatment02.csv", gamma.projectId, expect.anything());
  });

  it("preserves the archived treatments and never retries an uncertain creation response", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...matching, wellMatch: unmatched(gamma.wellName, gamma.apiUwi) });
    const { create, assign, imported, close } = mockImports();
    create.mockRejectedValueOnce(new Error("Catalog changed."));
    const onImported = vi.fn();
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId={null} onClose={vi.fn()} onImported={onImported} />);
    await user.upload(screen.getByLabelText("Select CSV files"), [first, second]);
    await confirmCreation(user, first);
    await user.click(screen.getByRole("button", { name: "Import 2 files" }));
    expect(await screen.findByText("0 assigned · 0 unassigned · 2 assignment unconfirmed")).toBeVisible();
    expect(screen.getAllByText(/Recording saved; well creation not confirmed/)).toHaveLength(2);
    expect(create).toHaveBeenCalledTimes(1);
    expect(imported).toHaveBeenCalledTimes(2);
    expect(assign).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(2);
    expect(onImported).toHaveBeenCalledOnce();
  });

  it("blocks well creation when two selected NoMatch identities conflict", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockImplementation(async file => ({
      ...matching, wellMatch: unmatched(gamma.wellName, file === first ? gamma.apiUwi : "42999000062"),
    }));
    const { create, assign } = mockImports();
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId={null} onClose={vi.fn()} onImported={vi.fn()} />);
    await user.upload(screen.getByLabelText("Select CSV files"), [first, second]);
    const table = await screen.findByRole("table", { name: "CSV import review" });
    expect(within(table).queryAllByRole("button", { name: /^Create well for/ })).toHaveLength(0);
    expect(within(table).getAllByText(/Conflicting identities share a well name/)).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Import 2 files" }));
    expect(await screen.findByText("0 assigned · 2 unassigned · 0 assignment unconfirmed")).toBeVisible();
    expect(create).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it("allows explicit no-identity assignment and preserves a successfully imported recording when assignment is rejected", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...matching, wellMatch: unidentified });
    const { imported, assign, close } = mockImports();
    assign.mockRejectedValueOnce(new Error("Well catalog changed."));
    const onImported = vi.fn();
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId="well-a" onClose={vi.fn()} onImported={onImported} />);
    await user.upload(screen.getByLabelText("Select CSV files"), [first, second]);
    await screen.findByRole("table", { name: "CSV import review" });
    const row = screen.getByText(first.name, { exact: true }).closest("tr")!;
    await user.click(within(row).getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: /Beta 2H/ }));
    const label = within(row).getByRole("textbox", { name: "Treatment name" });
    await user.clear(label);
    await user.type(label, "Reviewed treatment");
    await user.click(screen.getByRole("checkbox", { name: `Include ${second.name}` }));
    await user.click(screen.getByRole("button", { name: "Import 1 file" }));
    expect(await screen.findByText("1 imported · 1 skipped · 0 failed")).toBeVisible();
    expect(screen.getByText("0 assigned · 0 unassigned · 1 assignment unconfirmed")).toBeVisible();
    expect(screen.getByText(/Recording saved; assignment not confirmed/)).toBeVisible();
    expect(imported).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith("id-Treatment01.csv", "well-b", expect.objectContaining({ treatmentName: "Reviewed treatment" }));
    expect(close).toHaveBeenCalledTimes(1);
    expect(onImported).toHaveBeenCalledOnce();
  }, 20_000);

  it("defaults even matched files to unassigned when destinations cannot be verified", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...matching, wellMatch: matched(alpha) });
    const { imported, assign } = mockImports();
    vi.mocked(recordingCatalogApi.listWellDestinations).mockRejectedValueOnce(new Error("Catalog unavailable."));
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId="well-a" onClose={vi.fn()} onImported={vi.fn()} />);
    await user.upload(screen.getByLabelText("Select CSV files"), first);
    expect(await screen.findByText(/The local well catalog is unavailable/)).toBeVisible();
    expect(screen.getByText(/0 to existing wells · 1 unassigned/)).toBeVisible();
    expect(screen.getByText("Well catalog unavailable. Retry after checking well storage.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Import 1 file" }));
    expect(await screen.findByText("0 assigned · 1 unassigned · 0 assignment unconfirmed")).toBeVisible();
    expect(imported).toHaveBeenCalledOnce();
    expect(assign).not.toHaveBeenCalled();
  }, 20_000);

  it("explains when no existing wells are available for a CSV without identity", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...matching, wellMatch: unidentified });
    const { assign } = mockImports();
    vi.mocked(recordingCatalogApi.listWellDestinations).mockResolvedValue([]);
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId={null} onClose={vi.fn()} onImported={vi.fn()} />);
    await user.upload(screen.getByLabelText("Select CSV files"), first);
    const table = await screen.findByRole("table", { name: "CSV import review" });
    expect(within(table).getByText("No unique existing wells available. Create a well first or import unassigned.")).toBeVisible();
    expect(within(table).queryByRole("combobox", { name: "Destination" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Import 1 file" }));
    expect(await screen.findByText("0 assigned · 1 unassigned · 0 assignment unconfirmed")).toBeVisible();
    expect(assign).not.toHaveBeenCalled();
  });

  it("does not offer a matched well when its catalog ID is duplicated", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...matching, wellMatch: matched(alpha) });
    const { assign } = mockImports();
    vi.mocked(recordingCatalogApi.listWellDestinations).mockResolvedValue([alpha, { ...alpha, rootPath: "C:/wells/Alpha-copy" }]);
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId="well-a" onClose={vi.fn()} onImported={vi.fn()} />);
    await user.upload(screen.getByLabelText("Select CSV files"), first);
    const table = await screen.findByRole("table", { name: "CSV import review" });
    expect(within(table).getByText(/Catalog well: Alpha 1H/)).toBeVisible();
    expect(within(table).getByText(/Matching well could not be verified/)).toBeVisible();
    expect(within(table).queryByRole("combobox", { name: "Destination" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Import 1 file" }));
    expect(await screen.findByText("0 assigned · 1 unassigned · 0 assignment unconfirmed")).toBeVisible();
    expect(assign).not.toHaveBeenCalled();
  });

  it("reports an empty selection without importing", async () => {
    const imported = vi.spyOn(recordingApi, "importCsv");
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId="well-a" onClose={vi.fn()} onImported={vi.fn()} />);
    await user.upload(screen.getByLabelText("Select folder"), new File(["notes"], "notes.txt", { type: "text/plain" }));
    expect(await screen.findByText(/at least one \.csv/)).toBeVisible();
    expect(imported).not.toHaveBeenCalled();
  });
});
