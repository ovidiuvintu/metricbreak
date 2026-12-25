import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
});
