import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BulkCsvImportDialog } from "./BulkCsvImportDialog";
import { csvMappingApi } from "./csvMappingApi";
import { recordingApi } from "./recordingApi";
import { recordingCatalogApi } from "./recordingCatalogApi";

const profile = {
  id: "mapping-1",
  name: "Treatment logger",
  columns: [{ name: "time", unit: null }, { name: "Pressure", unit: "psi" }],
  timestampColumnIndex: 0,
  timestampFormat: "RelativeElapsedSeconds",
  channelMappings: [{ sourceName: "Pressure", sourceUnit: "psi", name: "Treating pressure", unit: "kPa", assumedSourceUnit: null }],
};

afterEach(() => vi.restoreAllMocks());

describe("BulkCsvImportDialog", () => {
  it("imports compatible CSV files, registers them in the project, and closes replay sessions", async () => {
    vi.spyOn(csvMappingApi, "list").mockResolvedValue([profile]);
    vi.spyOn(recordingApi, "previewTimestamp").mockImplementation(async () => ({
      columns: [], suggestedColumnIndex: 0, suggestedColumnName: "time", suggestedFormat: "",
      ambiguous: false, appliedColumnIndex: 0, appliedFormat: "RelativeElapsedSeconds",
      timestampOrigin: "Elapsed", preview: [], note: null, savedMapping: profile,
    }));
    vi.spyOn(recordingApi, "importCsv").mockResolvedValue({
      sessionId: "session-1", recordingId: "recording-1", recordingName: "stage", sampleCount: 3600, status: "Ready",
    });
    const attach = vi.spyOn(recordingCatalogApi, "attach").mockResolvedValue(undefined);
    const close = vi.spyOn(recordingApi, "closeSession").mockResolvedValue(undefined);
    const imported = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();

    render(<BulkCsvImportDialog open projectId="project-1" onClose={vi.fn()} onImported={imported} />);
    const file = new File(["time,Pressure\n0,100\n"], "stage-01.csv", { type: "text/csv" });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, file);

    await user.click(await screen.findByRole("button", { name: "Import 1 treatments" }));

    await waitFor(() => expect(attach).toHaveBeenCalledWith("project-1", "recording-1"));
    expect(close).toHaveBeenCalledWith("session-1");
    expect(screen.getByText(/1 imported; 0 skipped; 0 failed/)).toBeVisible();
    expect(imported).toHaveBeenCalled();
  }, 15_000);

  it("skips a file whose header does not match the selected mapping", async () => {
    vi.spyOn(csvMappingApi, "list").mockResolvedValue([profile]);
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({
      columns: [], suggestedColumnIndex: 0, suggestedColumnName: "time", suggestedFormat: "",
      ambiguous: false, appliedColumnIndex: 0, appliedFormat: "RelativeElapsedSeconds",
      timestampOrigin: "Elapsed", preview: [], note: null, savedMapping: null,
    });
    const imported = vi.spyOn(recordingApi, "importCsv");
    const user = userEvent.setup();

    render(<BulkCsvImportDialog open projectId="project-1" onClose={vi.fn()} onImported={vi.fn()} />);
    const file = new File(["timestamp,Rate\n0,10\n"], "different.csv", { type: "text/csv" });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, file);

    await user.click(await screen.findByRole("button", { name: "Import 1 treatments" }));

    expect(await screen.findByText(/0 imported; 1 skipped; 0 failed/)).toBeVisible();
    expect(imported).not.toHaveBeenCalled();
  }, 15_000);
});
