import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { csvMappingApi } from "../features/recordings/csvMappingApi";
import { CsvMappingSettings } from "./CsvMappingSettings";

afterEach(() => { vi.restoreAllMocks(); });

describe("CSV mapping settings", () => {
  it("loads on demand and confirms removal without touching recordings", async () => {
    const list = vi.spyOn(csvMappingApi, "list").mockResolvedValue([{
      id: "one", name: "Treatment logger", columns: [{ name: "time", unit: null }, { name: "Pressure", unit: "psi" }],
      timestampColumnIndex: 0, timestampFormat: "RelativeElapsedSeconds",
    }]);
    const remove = vi.spyOn(csvMappingApi, "remove").mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<CsvMappingSettings />);
    expect(list).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Manage CSV mappings" }));
    expect(await screen.findByText("Treatment logger")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Remove mapping Treatment logger" }));
    expect(remove).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Remove mapping" }));
    expect(remove).toHaveBeenCalledWith("one");
    expect(await screen.findByText("No mappings saved yet.")).toBeVisible();
  }, 15_000);
});
