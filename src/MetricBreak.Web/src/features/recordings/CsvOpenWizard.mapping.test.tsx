import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CsvOpenWizard } from "./CsvOpenWizard";
import { csvMappingApi } from "./csvMappingApi";
import { recordingApi, type TimestampPreview } from "./recordingApi";

const file = new File(["time,Pressure\n0,100\n1,101\n"], "test.csv", { type: "text/csv" });
const preview: TimestampPreview = {
  columns: [{ index: 0, name: "time", unit: null }, { index: 1, name: "Pressure", unit: "psi" }],
  suggestedColumnIndex: 0, suggestedColumnName: "time", suggestedFormat: "UnixEpochSeconds",
  ambiguous: false, appliedColumnIndex: 0, appliedFormat: "RelativeElapsedSeconds",
  timestampOrigin: "Elapsed", preview: [{ sampleIndex: 0, raw: "0", normalized: "00:00:00" }],
  note: null,
};
const saved = {
  id: "mapping-one", name: "Treatment logger",
  columns: [{ name: "time", unit: null }, { name: "Pressure", unit: "psi" }],
  timestampColumnIndex: 0, timestampFormat: "RelativeElapsedSeconds",
};
const created = { sessionId: "session", recordingId: "recording", recordingName: "test", sampleCount: 2, status: "Ready" };

function showWizard(confirmTimestamp: boolean) {
  const props = {
    initialFile: file, confirmTimestamp, sessionReady: true, channels: [], selectedChannelIds: [],
    onSelectionChange: vi.fn(), breakpoints: [], compositeBreakpoints: [], breakpointBusy: false,
    breakpointError: null, onAddBreakpoint: vi.fn(), onAddComposite: vi.fn(),
    onSetBreakpointEnabled: vi.fn(), onDeleteBreakpoint: vi.fn(), onImported: vi.fn().mockResolvedValue(true),
    onClose: vi.fn(), onFinish: vi.fn().mockResolvedValue(undefined),
  };
  const view = render(<CsvOpenWizard {...props} open={false} />);
  view.rerender(<CsvOpenWizard {...props} open />);
  return props;
}

afterEach(() => { vi.restoreAllMocks(); });

describe("Reusable CSV mapping in the import wizard", () => {
  it("prefills a matched mapping and requires review even with quick import", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...preview, savedMapping: saved });
    const imported = vi.spyOn(recordingApi, "importCsv").mockResolvedValue(created);
    const save = vi.spyOn(csvMappingApi, "save").mockResolvedValue(saved);
    const user = userEvent.setup();
    showWizard(false);
    expect(await screen.findByText(/Matching CSV mapping: Treatment logger/)).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Timestamp format" })).toHaveTextContent("Relative elapsed seconds");
    expect(imported).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(imported).toHaveBeenCalledWith(file, { columnIndex: 0, format: "RelativeElapsedSeconds" }, []));
    expect(save).not.toHaveBeenCalled();
  }, 15_000);

  it("saves the confirmed mapping only after the import succeeds", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue(preview);
    const imported = vi.spyOn(recordingApi, "importCsv").mockResolvedValue(created);
    const save = vi.spyOn(csvMappingApi, "save").mockResolvedValue(saved);
    const user = userEvent.setup();
    showWizard(true);
    await user.click(await screen.findByRole("checkbox", { name: "Save CSV mapping for matching files" }));
    await user.clear(screen.getByRole("textbox", { name: "Mapping name" }));
    await user.type(screen.getByRole("textbox", { name: "Mapping name" }), "Treatment logger");
    expect(save).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({
      name: "Treatment logger", columns: saved.columns, timestampColumnIndex: 0, timestampFormat: "RelativeElapsedSeconds",
    }));
    expect(imported.mock.invocationCallOrder[0]).toBeLessThan(save.mock.invocationCallOrder[0]);
  }, 15_000);

  it("reuses a confirmed canonical name and unit mapping", async () => {
    const channelMappings = [{ sourceName: "Pressure", sourceUnit: "psi", name: "Treating pressure", unit: "kPa", assumedSourceUnit: null }];
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...preview, savedMapping: { ...saved, channelMappings } });
    const imported = vi.spyOn(recordingApi, "importCsv").mockResolvedValue(created);
    const user = userEvent.setup();
    showWizard(false);
    expect(await screen.findByRole("textbox", { name: "Canonical name for Pressure" })).toHaveValue("Treating pressure");
    expect(screen.getByRole("textbox", { name: "Target unit for Pressure" })).toHaveValue("kPa");
    expect(imported).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(imported).toHaveBeenCalledWith(file, { columnIndex: 0, format: "RelativeElapsedSeconds" }, [], channelMappings));
  }, 15_000);

  it("edits a canonical mapping and saves it with the source signature only after import", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue(preview);
    const imported = vi.spyOn(recordingApi, "importCsv").mockResolvedValue(created);
    const save = vi.spyOn(csvMappingApi, "save").mockResolvedValue(saved);
    const user = userEvent.setup();
    showWizard(true);
    await user.click(await screen.findByRole("button", { name: /Map channel names and units/ }));
    await user.click(screen.getByRole("combobox", { name: "Source channel" }));
    await user.click(await screen.findByRole("option", { name: "Pressure" }));
    await user.click(screen.getByRole("button", { name: "Add mapping" }));
    const name = screen.getByRole("textbox", { name: "Canonical name for Pressure" });
    await user.clear(name);
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    await user.type(name, "Treating pressure");
    const unit = screen.getByRole("textbox", { name: "Target unit for Pressure" });
    await user.clear(unit);
    await user.type(unit, "kPa");
    await user.click(screen.getByRole("checkbox", { name: "Save CSV mapping for matching files" }));
    await user.click(screen.getByRole("button", { name: "Continue" }));
    const channelMappings = [{ sourceName: "Pressure", sourceUnit: "psi", name: "Treating pressure", unit: "kPa", assumedSourceUnit: null }];
    await waitFor(() => expect(imported).toHaveBeenCalledWith(file, { columnIndex: 0, format: "RelativeElapsedSeconds" }, [], channelMappings));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ channelMappings, columns: saved.columns })));
    expect(imported.mock.invocationCallOrder[0]).toBeLessThan(save.mock.invocationCallOrder[0]);
  }, 15_000);

  it("does not save a mapping when import fails", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue(preview);
    vi.spyOn(recordingApi, "importCsv").mockRejectedValue(new Error("Invalid sample"));
    const save = vi.spyOn(csvMappingApi, "save").mockResolvedValue(saved);
    const user = userEvent.setup();
    showWizard(true);
    await user.click(await screen.findByRole("checkbox", { name: "Save CSV mapping for matching files" }));
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Invalid sample")).toBeVisible();
    expect(save).not.toHaveBeenCalled();
  }, 15_000);
});
