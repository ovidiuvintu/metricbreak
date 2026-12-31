import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssignUnassignedRecordingDialog } from "./AssignUnassignedRecordingDialog";
import { recordingCatalogApi, type RecordingCatalogItem, type WellAssignmentDestination } from "./recordingCatalogApi";
import type { WellMatchResult } from "./recordingTypes";

const seed: RecordingCatalogItem = {
  recordingId: "seed", name: "Stage 28", sourceName: "28.csv",
  sourceContentHash: "hash", sourceSizeInBytes: 10, sampleCount: 2, importedAtUtc: "2026-12-30T00:00:00Z",
  metadata: [
    { field: "wellName", value: "Smith 12H", source: "csvHeader" },
    { field: "apiUwi", value: "01-123-45678", source: "csvHeader" },
  ],
};
const related = { ...seed, recordingId: "related", name: "Stage 29", sourceName: "29.csv" };
const well: WellAssignmentDestination = { projectId: "smith", wellName: "Smith 12H", apiUwi: "0112345678", rootPath: "C:/wells/Smith 12H" };
const noMatch: WellMatchResult = {
  status: "NoMatch", detectedWellName: "Smith 12H", normalizedApiUwi: "0112345678",
  suggestedWell: null, candidates: [], issues: [],
};

function mockReview(result = noMatch, destinations: WellAssignmentDestination[] = []) {
  vi.spyOn(recordingCatalogApi, "matchWell").mockResolvedValue(result);
  vi.spyOn(recordingCatalogApi, "listWellDestinations").mockResolvedValue(destinations);
  const create = vi.spyOn(recordingCatalogApi, "createWellFromRecording").mockResolvedValue(well);
  const list = vi.spyOn(recordingCatalogApi, "listRelatedUnassigned").mockResolvedValue({ recordings: [seed, related] });
  const assign = vi.spyOn(recordingCatalogApi, "assignUnassigned").mockResolvedValue(undefined);
  return { create, list, assign };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("AssignUnassignedRecordingDialog", () => {
  it("requires explicit creation confirmation and a separate related recording assignment review", async () => {
    const { create, list, assign } = mockReview();
    assign.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Destination changed.")).mockResolvedValueOnce(undefined);
    const changed = vi.fn();
    render(<AssignUnassignedRecordingDialog recording={seed} onClose={vi.fn()} onAssigned={changed} />);
    const createButton = await screen.findByRole("button", { name: "Create well from CSV metadata" });
    expect(screen.getByRole("textbox", { name: /Well name/ })).toHaveValue("Smith 12H");
    expect(screen.getByRole("textbox", { name: /Well name/ })).toHaveAttribute("readonly");
    expect(screen.getByRole("textbox", { name: /API \/ UWI/ })).toHaveValue("0112345678");
    expect(createButton).toBeDisabled();
    expect(create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: "I confirm this well identity" }));
    fireEvent.click(createButton);
    await screen.findByText("Well created. It remains closed until you open it.");
    expect(create).toHaveBeenCalledWith("seed", { wellName: "Smith 12H", apiUwi: "0112345678", confirmed: true });
    expect(list).toHaveBeenCalledWith("smith");
    expect(assign).not.toHaveBeenCalled();
    expect(await screen.findByRole("checkbox", { name: /Stage 28/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Stage 29/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: /Stage 29/ }));
    fireEvent.click(screen.getByRole("button", { name: "Assign selected (2)" }));
    expect(await screen.findByText("1 recording assigned.")).toBeVisible();
    expect(await screen.findByText("Destination changed.")).toBeVisible();
    expect(assign).toHaveBeenCalledWith("seed", "smith", expect.objectContaining({ expectedWellName: well.wellName, expectedApiUwi: well.apiUwi }));
    expect(assign).toHaveBeenCalledWith("related", "smith", expect.objectContaining({ expectedWellName: well.wellName, expectedApiUwi: well.apiUwi }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Assign selected (1)" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Assign selected (1)" }));
    await screen.findByText("2 recordings assigned.");
    expect(await screen.findByText("No remaining related unassigned recordings.")).toBeVisible();
    expect(create).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Close", exact: true }));
    expect(changed).toHaveBeenCalledOnce();
  });

  it("requires a user-entered name for API-only CSV identity and leaves the new well on closing review", async () => {
    const { create, assign } = mockReview({ ...noMatch, detectedWellName: null });
    const changed = vi.fn();
    render(<AssignUnassignedRecordingDialog recording={seed} onClose={vi.fn()} onAssigned={changed} />);
    const createButton = await screen.findByRole("button", { name: "Create well from CSV metadata" });
    fireEvent.click(screen.getByRole("checkbox", { name: "I confirm this well identity" }));
    expect(createButton).toBeDisabled();
    const name = screen.getByRole("textbox", { name: /Well name/ });
    expect(name).not.toHaveAttribute("readonly");
    fireEvent.change(name, { target: { value: "Smith 12H" } });
    expect(createButton).toBeDisabled(); // Editing requires reconfirmation.
    fireEvent.click(screen.getByRole("checkbox", { name: "I confirm this well identity" }));
    fireEvent.click(createButton);
    await screen.findByRole("checkbox", { name: /Stage 28/ });
    expect(create).toHaveBeenCalledWith("seed", { wellName: "Smith 12H", apiUwi: "0112345678", confirmed: true });
    await waitFor(() => expect(screen.getByRole("button", { name: "Close", exact: true })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Close", exact: true }));
    expect(assign).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalledOnce();
  });

  it("can retry related discovery after creation without creating another well", async () => {
    const { create, list, assign } = mockReview();
    list.mockRejectedValueOnce(new Error("Catalog unavailable."));
    render(<AssignUnassignedRecordingDialog recording={seed} onClose={vi.fn()} onAssigned={vi.fn()} />);
    const createButton = await screen.findByRole("button", { name: "Create well from CSV metadata" });
    fireEvent.click(screen.getByRole("checkbox", { name: "I confirm this well identity" }));
    fireEvent.click(createButton);
    await screen.findByText("Catalog unavailable.");
    const retry = await screen.findByRole("button", { name: "Retry related recordings" });
    fireEvent.click(retry);
    await screen.findByRole("checkbox", { name: /Stage 28/ });
    expect(create).toHaveBeenCalledOnce();
    expect(list).toHaveBeenCalledTimes(2);
    expect(assign).not.toHaveBeenCalled();
  });

  it.each(["Unassigned", "ReviewRequired", "Ambiguous", "Unavailable"] as const)(
    "does not offer creation when source match status is %s", async status => {
      const { create, assign } = mockReview({ ...noMatch, status });
      render(<AssignUnassignedRecordingDialog recording={seed} onClose={vi.fn()} onAssigned={vi.fn()} />);
      await screen.findByLabelText("Existing well");
      await waitFor(() => expect(screen.queryByRole("progressbar")).not.toBeInTheDocument());
      expect(screen.queryByRole("button", { name: "Create well from CSV metadata" })).not.toBeInTheDocument();
      expect(create).not.toHaveBeenCalled();
      expect(assign).not.toHaveBeenCalled();
    },
  );

  it("offers related review for an existing unique match without creating another well", async () => {
    const { create, list } = mockReview({
      ...noMatch, status: "Matched", suggestedWell: { ...well, matchesName: true, matchesApi: true },
    }, [well]);
    render(<AssignUnassignedRecordingDialog recording={seed} onClose={vi.fn()} onAssigned={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Find related recordings" }));
    expect(await screen.findByRole("checkbox", { name: /Stage 28/ })).toBeChecked();
    expect(list).toHaveBeenCalledWith(well.projectId);
    expect(create).not.toHaveBeenCalled();
  });
});
