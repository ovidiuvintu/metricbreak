import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectFolderSettings } from "./ProjectFolderSettings";
import { projectLocationApi } from "../features/projects/projectLocationApi";

vi.mock("../features/projects/projectLocationApi", () => ({ projectLocationApi: { get: vi.fn(), save: vi.fn() } }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(projectLocationApi.get).mockResolvedValue({ folder: "C:\\metricbreak\\workspace", defaultFolder: "C:\\metricbreak\\workspace" });
});

describe("project folder settings", () => {
  it("loads, saves, and resets the API project location", async () => {
    const user = userEvent.setup();
    vi.mocked(projectLocationApi.save).mockResolvedValueOnce({ folder: "D:\\projects", defaultFolder: "C:\\metricbreak\\workspace" });
    vi.mocked(projectLocationApi.save).mockResolvedValueOnce({ folder: "C:\\metricbreak\\workspace", defaultFolder: "C:\\metricbreak\\workspace" });
    render(<ProjectFolderSettings />);
    const input = screen.getByRole("textbox", { name: "Projects folder" });
    await waitFor(() => expect(input).toHaveValue("C:\\metricbreak\\workspace"));
    await user.clear(input);
    await user.type(input, "D:\\projects");
    await user.click(screen.getByRole("button", { name: "Save folder" }));
    expect(projectLocationApi.save).toHaveBeenCalledWith("D:\\projects");
    expect(await screen.findByText(/Existing projects are not moved/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Reset to default" }));
    expect(projectLocationApi.save).toHaveBeenCalledWith(null);
    await waitFor(() => expect(input).toHaveValue("C:\\metricbreak\\workspace"));
  });

  it("shows server errors without pretending the folder was saved", async () => {
    const user = userEvent.setup();
    vi.mocked(projectLocationApi.save).mockRejectedValue(new Error("Folder is invalid"));
    render(<ProjectFolderSettings />);
    const input = screen.getByRole("textbox", { name: "Projects folder" });
    await waitFor(() => expect(input).toHaveValue("C:\\metricbreak\\workspace"));
    await user.clear(input);
    await user.type(input, "relative");
    await user.click(screen.getByRole("button", { name: "Save folder" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Folder is invalid");
    expect(input).toHaveValue("relative");
  });
});
