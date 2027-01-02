import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RecordingsCatalogPanel } from "./RecordingsCatalogPanel";
import { ApiError } from "../../shared/api/httpClient";
import { recordingCatalogApi } from "./recordingCatalogApi";

beforeEach(() => { vi.spyOn(recordingCatalogApi, "checkConnection").mockResolvedValue(undefined); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const unavailable = new ApiError(0, "NetworkError", "Cannot connect to the MetricBreak API.");
const proxyUnavailable = new ApiError(500, "RequestFailed", "Request failed (500).");
const treatment = { recordingId: "retained", name: "Treatment 1", sourceName: "1.csv",
  sourceContentHash: "hash", sourceSizeInBytes: 10, sampleCount: 2, importedAtUtc: "2026-12-30T00:00:00Z" };

function actions() {
  return ["Try the sample", "Import recording", "Bulk import treatments"].map(name => screen.getByRole("button", { name }));
}


describe("RecordingsCatalogPanel", () => {
  it.each([unavailable, proxyUnavailable])("keeps one connection warning during a disconnected retry", async (failure) => {
    let resolveRetry: (response: { recordings: (typeof treatment)[] }) => void = () => {};
    const list = vi.spyOn(recordingCatalogApi, "listUnassigned").mockRejectedValueOnce(failure)
      .mockImplementationOnce(() => new Promise(resolve => { resolveRetry = resolve; }));
    const onImport = vi.fn(), onBulkImport = vi.fn(), onTrySample = vi.fn();
    render(<RecordingsCatalogPanel unassignedOnly onImport={onImport} onBulkImport={onBulkImport}
      onTrySample={onTrySample} onOpened={vi.fn()}><span>Recent investigations</span></RecordingsCatalogPanel>);
    const warning = await screen.findByRole("alert");
    expect(warning).toHaveTextContent("MetricBreak API is unavailable");
    expect(screen.queryByText("Recent investigations")).not.toBeInTheDocument();
    for (const button of actions()) {
      expect(button).toBeDisabled();
      fireEvent.click(button);
    }
    expect(onImport).not.toHaveBeenCalled();
    expect(onBulkImport).not.toHaveBeenCalled();
    expect(onTrySample).not.toHaveBeenCalled();
    fireEvent.click(within(warning).getByRole("button", { name: "Retry" }));
    expect(list).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("alert")).toBe(warning);
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(within(warning).getByRole("button", { name: "Retry" })).toBeDisabled();
    await act(async () => resolveRetry({ recordings: [treatment] }));
    expect(await screen.findByText(treatment.name)).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Recent investigations")).toBeVisible();
    for (const button of actions()) expect(button).toBeEnabled();
  });

  it("checks connectivity before launching a workflow, retaining loaded treatments on failure", async () => {
    vi.spyOn(recordingCatalogApi, "listUnassigned").mockResolvedValue({ recordings: [treatment] });
    vi.mocked(recordingCatalogApi.checkConnection).mockRejectedValueOnce(unavailable);
    const onImport = vi.fn(), onBulkImport = vi.fn(), onTrySample = vi.fn();
    const open = vi.spyOn(recordingCatalogApi, "open");
    render(<RecordingsCatalogPanel unassignedOnly onImport={onImport} onBulkImport={onBulkImport}
      onTrySample={onTrySample} onOpened={vi.fn()} />);
    const row = await screen.findByText(treatment.name);
    fireEvent.click(screen.getByRole("button", { name: "Import recording" }));
    const warning = await screen.findByRole("alert");
    expect(warning).toHaveTextContent("MetricBreak API is unavailable");
    expect(row).toBeVisible();
    expect(onImport).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Assign Treatment 1 to well" })).toBeDisabled();
    fireEvent.click(row);
    expect(open).not.toHaveBeenCalled();
    for (const button of actions()) expect(button).toBeDisabled();
  });

  it("automatically checks the catalog again after a disconnect and re-enables actions", async () => {
    vi.useFakeTimers();
    const list = vi.spyOn(recordingCatalogApi, "listUnassigned")
      .mockRejectedValueOnce(unavailable).mockResolvedValue({ recordings: [treatment] });
    await act(async () => {
      render(<RecordingsCatalogPanel unassignedOnly onImport={vi.fn()} onBulkImport={vi.fn()}
        onTrySample={vi.fn()} onOpened={vi.fn()} />);
    });
    expect(screen.getByRole("alert")).toHaveTextContent("MetricBreak API is unavailable");
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(list).toHaveBeenCalledTimes(2);
    expect(screen.getByText(treatment.name)).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    for (const button of actions()) expect(button).toBeEnabled();

    vi.mocked(recordingCatalogApi.checkConnection).mockRejectedValueOnce(unavailable);
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(screen.getByRole("alert")).toHaveTextContent("MetricBreak API is unavailable");
    expect(screen.getByText(treatment.name)).toBeVisible();
    for (const button of actions()) expect(button).toBeDisabled();
  });

  it("does not mislabel normal catalog errors or display an empty catalog", async () => {
    vi.spyOn(recordingCatalogApi, "list").mockRejectedValue(new ApiError(400, "BadRequest", "Catalog could not be read."));
    render(<RecordingsCatalogPanel onImport={vi.fn()} onOpened={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Catalog could not be read.");
    expect(screen.getByRole("button", { name: "Import recording" })).toBeDisabled();
    expect(screen.queryByText(/No recordings in the catalog/)).not.toBeInTheDocument();
  });

  it("keeps the catalog usable after an ordinary record-open error", async () => {
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings: [treatment] });
    vi.spyOn(recordingCatalogApi, "open").mockRejectedValue(new ApiError(404, "NotFound", "Recording not found."));
    render(<RecordingsCatalogPanel onImport={vi.fn()} onOpened={vi.fn()} />);
    fireEvent.click(await screen.findByText(treatment.name));
    expect(await screen.findByRole("alert")).toHaveTextContent("Recording not found.");
    expect(screen.getByText(treatment.name)).toBeVisible();
    expect(screen.getByRole("button", { name: "Import recording" })).toBeEnabled();
  });

  it("offers the supplied bulk import action and respects busy state", async () => {
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings: [] });
    const onBulkImport = vi.fn();
    const props = { projectId: "well-a", onImport: vi.fn(), onOpened: vi.fn(), onBulkImport };
    const view = render(<RecordingsCatalogPanel {...props} />);
    await screen.findByText(/No recordings in the catalog/);

    fireEvent.click(screen.getByRole("button", { name: "Bulk import treatments" }));
    await waitFor(() => expect(onBulkImport).toHaveBeenCalledOnce());

    view.rerender(<RecordingsCatalogPanel {...props} busy />);
    expect(screen.getByRole("button", { name: "Bulk import treatments" })).toBeDisabled();
    view.rerender(<RecordingsCatalogPanel {...props} onBulkImport={undefined} />);
    expect(screen.queryByRole("button", { name: "Bulk import treatments" })).not.toBeInTheDocument();
  });

  it("keeps the title and actions outside the scrollable catalog content", async () => {
    vi.spyOn(recordingCatalogApi, "listUnassigned").mockResolvedValue({ recordings: [
      { recordingId: "first", name: "Treatment 1", sourceName: "1.csv",
        sourceContentHash: "hash", sourceSizeInBytes: 10, sampleCount: 10800, importedAtUtc: "2026-12-30T00:00:00Z" },
    ] });
    render(<RecordingsCatalogPanel unassignedOnly onImport={vi.fn()} onOpened={vi.fn()}
      onTrySample={vi.fn()} onBulkImport={vi.fn()}>
      <span>Recent investigations</span>
    </RecordingsCatalogPanel>);

    const content = screen.getByRole("region", { name: "Recording catalog content" });
    expect(await within(content).findByText("Treatment 1")).toBeVisible();
    expect(within(content).getByText("Recent investigations")).toBeVisible();
    expect(content).not.toContainElement(screen.getByRole("heading", { name: "Unassigned recordings" }));
    for (const name of ["Try the sample", "Import recording", "Bulk import treatments"]) {
      expect(content).not.toContainElement(screen.getByRole("button", { name }));
    }
  });

  it("lists only unassigned recordings and assigns a matched recording without reimporting", async () => {
    const item = { recordingId: "unassigned", name: "Treatment 28", sourceName: "28.csv",
      sourceContentHash: "hash", sourceSizeInBytes: 10, sampleCount: 2, importedAtUtc: "2026-12-30T00:00:00Z" };
    const well = { projectId: "well-a", wellName: "Smith 12H", apiUwi: "0112345678", rootPath: "C:/wells/smith" };
    const list = vi.spyOn(recordingCatalogApi, "listUnassigned")
      .mockResolvedValueOnce({ recordings: [item] }).mockResolvedValue({ recordings: [] });
    const all = vi.spyOn(recordingCatalogApi, "list");
    vi.spyOn(recordingCatalogApi, "listWellDestinations").mockResolvedValue([well]);
    vi.spyOn(recordingCatalogApi, "matchWell").mockResolvedValue({
      status: "Matched", detectedWellName: "Smith 12H", normalizedApiUwi: "0112345678",
      suggestedWell: { ...well, matchesName: true, matchesApi: true },
      candidates: [{ ...well, matchesName: true, matchesApi: true }], issues: [],
    });
    const assign = vi.spyOn(recordingCatalogApi, "assignUnassigned").mockResolvedValue(undefined);
    const onAssignmentChanged = vi.fn();
    render(<RecordingsCatalogPanel unassignedOnly onImport={vi.fn()} onOpened={vi.fn()} onAssignmentChanged={onAssignmentChanged} />);

    expect(await screen.findByText("Treatment 28")).toBeVisible();
    expect(all).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Assign Treatment 28 to well" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Assign" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Assign" }));
    await screen.findByText("No unassigned recordings.");
    expect(screen.getByText("Open a well to view its assigned treatments.")).toBeVisible();
    expect(assign).toHaveBeenCalledWith("unassigned", "well-a", expect.objectContaining({ expectedWellName: well.wellName, expectedApiUwi: well.apiUwi }));
    expect(list).toHaveBeenCalledTimes(2);
    expect(onAssignmentChanged).toHaveBeenCalledOnce();
  });
});
