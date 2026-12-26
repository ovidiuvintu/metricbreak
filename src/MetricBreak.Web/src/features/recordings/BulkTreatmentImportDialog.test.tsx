import { projectApi } from "../projects/projectApi";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BulkTreatmentImportDialog } from "./BulkTreatmentImportDialog";
import { csvMappingApi } from "./csvMappingApi";
import { recordingApi, type TimestampPreview } from "./recordingApi";
import { recordingCatalogApi } from "./recordingCatalogApi";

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

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("BulkTreatmentImportDialog", () => {
  it("confirms one mapping, imports matching files, and skips a different header", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockImplementation(async (file) => {
      if (file.name === "Other.csv") {
        return { ...matching, columns: [{ index: 0, name: "Time", unit: null }, { index: 1, name: "Rate", unit: null }] };
      }
      return matching;
    });
    const imported = vi.spyOn(recordingApi, "importCsv").mockImplementation(async (file) => ({
      sessionId: `session-${file.name}`, recordingId: `id-${file.name}`, recordingName: file.name,
      sampleCount: 1, status: "Ready",
    }));
    vi.spyOn(projectApi, "getWellIdentity").mockResolvedValue({ wellName: "", apiUwi: null });
    const attach = vi.spyOn(recordingCatalogApi, "registerTreatment").mockResolvedValue(undefined);
    vi.spyOn(recordingApi, "closeSession").mockResolvedValue(undefined);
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
    await user.click(screen.getByRole("checkbox", { name: "Save CSV mapping for matching files" }));
    await user.type(screen.getByRole("textbox", { name: "Mapping name" }), "Logger");
    await user.click(screen.getByRole("button", { name: "Import 3 files" }));

    expect(await screen.findByText("2 imported · 1 skipped · 0 failed")).toBeVisible();
    expect(screen.getByText(/Other.csv: skipped/)).toBeVisible();
    expect(imported).toHaveBeenCalledTimes(2);
    expect(imported).toHaveBeenCalledWith(first, { columnIndex: 0, format: "Iso8601" });
    expect(imported).toHaveBeenCalledWith(second, { columnIndex: 0, format: "Iso8601" });
    expect(attach).toHaveBeenCalledWith("well-a", "id-Treatment01.csv", expect.objectContaining({ treatmentName: expect.any(String) }));
    expect(attach).toHaveBeenCalledWith("well-a", "id-Treatment02.csv", expect.objectContaining({ treatmentName: expect.any(String) }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ name: "Logger", timestampFormat: "Iso8601" }));
    expect(onImported).toHaveBeenCalledOnce();
  }, 20_000);

  it("reports an empty selection without importing", async () => {
    const imported = vi.spyOn(recordingApi, "importCsv");
    const user = userEvent.setup();
    render(<BulkTreatmentImportDialog open projectId="well-a" onClose={vi.fn()} onImported={vi.fn()} />);
    await user.upload(screen.getByLabelText("Select folder"), new File(["notes"], "notes.txt", { type: "text/plain" }));
    expect(await screen.findByText(/at least one \.csv/)).toBeVisible();
    expect(imported).not.toHaveBeenCalled();
  });
});
