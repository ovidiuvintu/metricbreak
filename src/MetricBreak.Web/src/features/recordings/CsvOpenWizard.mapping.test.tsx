import { projectApi } from "../projects/projectApi";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CsvOpenWizard } from "./CsvOpenWizard";
import { recordingCatalogApi } from "./recordingCatalogApi";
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

function showWizard(confirmTimestamp: boolean, initialFile = file, treatmentWell?: { projectId: string; name: string }, quick = false) {
  const props = {
    initialFile, confirmTimestamp, treatmentWell, sessionReady: true, channels: [], selectedChannelIds: [],
    onSelectionChange: vi.fn(), breakpoints: [], compositeBreakpoints: [], breakpointBusy: false,
    breakpointError: null, onAddBreakpoint: vi.fn(), onAddComposite: vi.fn(),
    onSetBreakpointEnabled: vi.fn(), onDeleteBreakpoint: vi.fn(), onImported: vi.fn().mockResolvedValue(true),
    onQuickOpened: quick ? vi.fn() : undefined,
    onClose: vi.fn(), onFinish: vi.fn().mockResolvedValue(undefined),
  };
  const view = render(<CsvOpenWizard {...props} open={false} />);
  view.rerender(<CsvOpenWizard {...props} open />);
  return props;
}

afterEach(() => { vi.restoreAllMocks(); });

describe("Reusable CSV mapping in the import wizard", () => {
  it("lets the user select separate time and date order and saves both columns", async () => {
    const raw = new File(["Log day,Clock,Pressure\n05/06/2026,09:05:00,10\n"], "split.csv", { type: "text/csv" });
    const columns = [{ index: 0, name: "Log day", unit: null }, { index: 1, name: "Clock", unit: null },
      { index: 2, name: "Pressure", unit: null }];
    const unresolved: TimestampPreview = {
      ...preview, columns, suggestedFormat: "", appliedFormat: "", ambiguous: true, timestampOrigin: null, preview: [],
      note: "Choose the timestamp column and format.",
    };
    const chosen: TimestampPreview = {
      ...unresolved, appliedFormat: "CalendarDayFirst", appliedTimeColumnIndex: 1, timestampOrigin: "Unix",
      preview: [{ sampleIndex: 0, raw: "05/06/2026 09:05:00", normalized: "2026-06-05T09:05:00Z" }],
    };
    const inspect = vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValueOnce(unresolved).mockResolvedValue(chosen);
    const imported = vi.spyOn(recordingApi, "importCsv").mockResolvedValue(created);
    const save = vi.spyOn(csvMappingApi, "save").mockResolvedValue({
      ...saved, timestampFormat: "CalendarDayFirst", timestampTimeColumnIndex: 1,
    });
    const user = userEvent.setup();
    showWizard(true, raw);
    await user.click(await screen.findByRole("combobox", { name: "Time column (optional)" }));
    await user.click(screen.getByRole("option", { name: "Clock" }));
    expect(screen.getByRole("combobox", { name: "Date column" })).toHaveTextContent("Log day");
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    await user.click(screen.getByRole("combobox", { name: "Timestamp format" }));
    expect(screen.queryByRole("option", { name: "Unix epoch seconds" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: /Day-first date/ }));
    const mapping = { columnIndex: 0, format: "CalendarDayFirst", timeColumnIndex: 1 };
    await waitFor(() => expect(inspect).toHaveBeenLastCalledWith(raw, mapping));
    expect(await screen.findByText(/2026-06-05T09:05:00Z/)).toBeVisible();
    await user.click(screen.getByRole("checkbox", { name: "Save CSV mapping for matching files" }));
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(imported).toHaveBeenCalledWith(raw, mapping, []));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({
      timestampColumnIndex: 0, timestampTimeColumnIndex: 1, timestampFormat: "CalendarDayFirst",
    })));
  }, 15_000);

  it("requires explicit date order before importing ambiguous dates", async () => {
    const raw = new File(["Timestamp,Pressure\n05/06/2026 09:05:00,10\n"], "ambiguous.csv", { type: "text/csv" });
    const unresolved: TimestampPreview = {
      ...preview, suggestedFormat: "", appliedFormat: "", ambiguous: true, timestampOrigin: null,
      preview: [], note: "Choose the timestamp format explicitly.",
    };
    const chosen: TimestampPreview = {
      ...unresolved, appliedFormat: "CalendarDayFirst", timestampOrigin: "Unix",
      preview: [{ sampleIndex: 0, raw: "05/06/2026 09:05:00", normalized: "2026-06-05T09:05:00Z" }],
    };
    const inspect = vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValueOnce(unresolved).mockResolvedValue(chosen);
    const imported = vi.spyOn(recordingApi, "importCsv").mockResolvedValue(created);
    const user = userEvent.setup();
    showWizard(false, raw);
    const format = await screen.findByRole("combobox", { name: "Timestamp format" });
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(imported).not.toHaveBeenCalled();
    await user.click(format);
    await user.click(screen.getByRole("option", { name: /Day-first date/ }));
    await waitFor(() => expect(inspect).toHaveBeenLastCalledWith(raw, { columnIndex: 0, format: "CalendarDayFirst" }));
    expect(await screen.findByText("2026-06-05T09:05:00Z", { exact: false })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(imported).toHaveBeenCalledWith(raw, { columnIndex: 0, format: "CalendarDayFirst" }, []));
  }, 15_000);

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

  it("offers built-in alias suggestions without applying or saving them until confirmed", async () => {
    const aliasFile = new File(["time,TR_PRESS\n,[kPa]\n0,689.4757293168\n1,700\n"], "alias.csv", { type: "text/csv" });
    const aliasPreview = { ...preview, columns: [
      preview.columns[0], { index: 1, name: "TR_PRESS", unit: "kPa" },
    ] };
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue(aliasPreview);
    const imported = vi.spyOn(recordingApi, "importCsv").mockResolvedValue(created);
    const save = vi.spyOn(csvMappingApi, "save").mockResolvedValue(saved);
    const user = userEvent.setup();
    showWizard(true, aliasFile);
    await user.click(await screen.findByRole("button", { name: /Map channel names and units.*1 suggested/ }));
    expect(screen.getByText("TR_PRESS [kPa] → Treating_Pressure [psi]")).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "Canonical name for TR_PRESS" })).not.toBeInTheDocument();
    expect(imported).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Apply suggested mappings (1)" }));
    expect(screen.getByRole("textbox", { name: "Canonical name for TR_PRESS" })).toHaveValue("Treating_Pressure");
    expect(screen.getByRole("textbox", { name: "Target unit for TR_PRESS" })).toHaveValue("psi");
    await user.click(screen.getByRole("checkbox", { name: "Save CSV mapping for matching files" }));
    expect(save).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    const channelMappings = [{ sourceName: "TR_PRESS", sourceUnit: "kPa", name: "Treating_Pressure", unit: "psi", assumedSourceUnit: null }];
    await waitFor(() => expect(imported).toHaveBeenCalledWith(aliasFile, { columnIndex: 0, format: "RelativeElapsedSeconds" }, [], channelMappings));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({
      columns: aliasPreview.columns.map(({ name, unit }) => ({ name, unit })), channelMappings,
    })));
    expect(imported.mock.invocationCallOrder[0]).toBeLessThan(save.mock.invocationCallOrder[0]);
  }, 20_000);

  it("accepts a local custom template without modifying a mapping until applied", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue(preview);
    const imported = vi.spyOn(recordingApi, "importCsv").mockResolvedValue(created);
    const user = userEvent.setup();
    showWizard(true);
    await user.click(await screen.findByRole("button", { name: /Map channel names and units/ }));
    const json = JSON.stringify({ version: 1, name: "Field logger", rules: [
      { canonicalName: "Logger pressure", targetUnit: "kPa", aliases: ["Pressure"] },
    ] });
    const template = new File([json], "field.json", { type: "application/json" });
    Object.defineProperty(template, "text", { value: async () => json });
    await user.upload(screen.getByLabelText("Choose channel alias template"), template);
    expect(await screen.findByText("Pressure [psi] → Logger pressure [kPa]")).toBeVisible();
    expect(imported).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(imported).toHaveBeenCalledWith(file, { columnIndex: 0, format: "RelativeElapsedSeconds" }, []));
  }, 20_000);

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

 it("requires treatment review and persists edited metadata using archived source identity", async () => {
  vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({
    ...preview, wellMatch: { status: "Matched", detectedWellName: "Smith1H", normalizedApiUwi: null,
      suggestedWell: { projectId: "well-a", wellName: "Smith1H", apiUwi: null,
        rootPath: "C:/wells/smith", matchesName: true, matchesApi: false },
      candidates: [], issues: [] },
  });
  const imported = vi.spyOn(recordingApi, "importCsv").mockResolvedValue(created);
  vi.spyOn(projectApi, "getWellIdentity").mockResolvedValue({ wellName: "Smith1H", apiUwi: null });
  const save = vi.spyOn(recordingCatalogApi, "registerTreatment").mockResolvedValue(undefined);
  const user = userEvent.setup();
  showWizard(false, file, { projectId: "well-a", name: "Smith1H" });
  const name = await screen.findByRole("textbox", { name: "Treatment name" });
  expect(imported).not.toHaveBeenCalled();
  await user.clear(name);
  await user.type(name, "Stage 004");
  await user.type(screen.getByRole("textbox", { name: "Frac stage number" }), "004");
  const well = screen.getByRole("textbox", { name: "Well name" });
  await user.clear(well);
  await user.type(well, "Smith2H");
  expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  await user.type(screen.getByRole("textbox", { name: "Override reason" }), "Reviewed source");
  await user.click(screen.getByRole("checkbox", { name: "Confirm import into the active well despite the mismatch" }));
  await user.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() => expect(save).toHaveBeenCalledWith("well-a", "recording", expect.objectContaining({
    treatmentName: "Stage 004", stageNumber: "004", wellName: "Smith2H", wellConflictConfirmed: true,
  })));
 }, 15_000);

it("defaults a CSV with no well identity to unassigned even with an active well", async () => {
  vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({
    ...preview, wellMatch: { status: "Unassigned", detectedWellName: null, normalizedApiUwi: null,
      suggestedWell: null, candidates: [], issues: [] },
  });
  vi.spyOn(recordingApi, "importCsv").mockResolvedValue(created);
  vi.spyOn(projectApi, "getWellIdentity").mockResolvedValue({ wellName: "Smith1H", apiUwi: null });
  const save = vi.spyOn(recordingCatalogApi, "registerTreatment").mockResolvedValue(undefined);
  const user = userEvent.setup();
  const props = showWizard(false, file, { projectId: "well-a", name: "Smith1H" });
  expect(await screen.findByRole("checkbox", { name: "Keep recording unassigned (no well)" })).toBeChecked();
  expect(screen.queryByRole("textbox", { name: "Treatment name" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() => expect(props.onImported).toHaveBeenCalledWith(created, true));
  expect(save).not.toHaveBeenCalled();
}, 15_000);

it("does not permit an active-well assignment when the detected identity is ambiguous", async () => {
  vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({
    ...preview, wellMatch: { status: "Ambiguous", detectedWellName: "Smith1H", normalizedApiUwi: null,
      suggestedWell: null, candidates: [], issues: [{ code: "MultipleNameMatches", message: "More than one well matches." }] },
  });
  vi.spyOn(recordingApi, "importCsv").mockResolvedValue(created);
  vi.spyOn(projectApi, "getWellIdentity").mockResolvedValue({ wellName: "Smith1H", apiUwi: null });
  const save = vi.spyOn(recordingCatalogApi, "registerTreatment").mockResolvedValue(undefined);
  const user = userEvent.setup();
  const props = showWizard(false, file, { projectId: "well-a", name: "Smith1H" });
  const checkbox = await screen.findByRole("checkbox", { name: "Keep recording unassigned (no well)" });
  expect(checkbox).toBeChecked();
  expect(checkbox).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() => expect(props.onImported).toHaveBeenCalledWith(created, true));
  expect(save).not.toHaveBeenCalled();
}, 15_000);

describe("Investigate-first treatment quick-open", () => {
  it("adopts a clear CSV as unassigned, returns detected identity and warnings, and skips setup", async () => {
    const wellMatch = {
      status: "Matched" as const, detectedWellName: "Falcon 61H", normalizedApiUwi: null,
      candidates: [], issues: [], suggestedWell: {
        projectId: "well", wellName: "Falcon 61H", apiUwi: null, rootPath: "well",
        matchesName: true, matchesApi: false,
      },
    };
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...preview, wellMatch });
    const imported = { ...created, warnings: ["A trailing empty value was recovered."] };
    vi.spyOn(recordingApi, "importCsv").mockResolvedValue(imported);
    const register = vi.spyOn(recordingCatalogApi, "registerTreatment");
    const props = showWizard(false, file, undefined, true);
    await waitFor(() => expect(props.onQuickOpened).toHaveBeenCalledWith(imported, imported.warnings, wellMatch, false));
    expect(props.onImported).toHaveBeenCalledWith(imported, true);
    expect(register).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Configure breakpoints" })).not.toBeInTheDocument();
    expect(props.onFinish).not.toHaveBeenCalled();
  });

  it("still requires confirmation for a saved mapping, then opens directly", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({ ...preview, savedMapping: saved });
    const imported = vi.spyOn(recordingApi, "importCsv").mockResolvedValue(created);
    const user = userEvent.setup();
    const props = showWizard(false, file, undefined, true);
    expect(await screen.findByText(/Matching CSV mapping: Treatment logger/)).toBeVisible();
    expect(imported).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Open treatment" }));
    await waitFor(() => expect(props.onQuickOpened).toHaveBeenCalledWith(created, [], null, false));
    expect(props.onImported).toHaveBeenCalledWith(created, true);
  });

  it("never auto-opens a CSV whose date order needs review", async () => {
    vi.spyOn(recordingApi, "previewTimestamp").mockResolvedValue({
      ...preview, ambiguous: true, appliedFormat: "", suggestedFormat: "",
      timestampOrigin: null, preview: [], note: "Choose the timestamp format explicitly.",
    });
    const imported = vi.spyOn(recordingApi, "importCsv").mockResolvedValue(created);
    const props = showWizard(false, file, undefined, true);
    expect(await screen.findByRole("button", { name: "Open treatment" })).toBeDisabled();
    expect(imported).not.toHaveBeenCalled();
    expect(props.onQuickOpened).not.toHaveBeenCalled();
  });
});
