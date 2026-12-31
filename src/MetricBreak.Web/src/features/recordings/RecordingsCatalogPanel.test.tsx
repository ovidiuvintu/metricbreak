import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecordingsCatalogPanel } from "./RecordingsCatalogPanel";
import { recordingCatalogApi } from "./recordingCatalogApi";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("RecordingsCatalogPanel", () => {
  it("offers the supplied bulk import action and respects busy state", async () => {
    vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings: [] });
    const onBulkImport = vi.fn();
    const props = { projectId: "well-a", onImport: vi.fn(), onOpened: vi.fn(), onBulkImport };
    const view = render(<RecordingsCatalogPanel {...props} />);
    await screen.findByText(/No recordings in the catalog/);

    fireEvent.click(screen.getByRole("button", { name: "Bulk import treatments" }));
    expect(onBulkImport).toHaveBeenCalledOnce();

    view.rerender(<RecordingsCatalogPanel {...props} busy />);
    expect(screen.getByRole("button", { name: "Bulk import treatments" })).toBeDisabled();
    view.rerender(<RecordingsCatalogPanel {...props} onBulkImport={undefined} />);
    expect(screen.queryByRole("button", { name: "Bulk import treatments" })).not.toBeInTheDocument();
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
    await waitFor(() => expect(screen.getByRole("button", { name: "Assign", exact: true })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Assign", exact: true }));
    await screen.findByText("No unassigned recordings.");
    expect(assign).toHaveBeenCalledWith("unassigned", "well-a", expect.objectContaining({ expectedWellName: well.wellName, expectedApiUwi: well.apiUwi }));
    expect(list).toHaveBeenCalledTimes(2);
    expect(onAssignmentChanged).toHaveBeenCalledOnce();
  });
});
