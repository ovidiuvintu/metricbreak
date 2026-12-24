import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { OpenProjectDialog } from "./OpenProjectDialog";
import { projectApi } from "./projectApi";

vi.mock("./projectApi", () => ({
  projectApi: { getAvailableProjects: vi.fn(), openProject: vi.fn() },
}));

it("opens an existing project by path even when the default folder cannot be listed", async () => {
  const user = userEvent.setup();
  const project = {
    projectId: "review-project",
    projectName: "Review",
    rootPath: "D:\\Archive\\Review",
    investigationCount: 2,
  };
  vi.mocked(projectApi.getAvailableProjects).mockRejectedValue(new Error("Default folder unavailable."));
  vi.mocked(projectApi.openProject)
    .mockRejectedValueOnce(new Error("Project not found."))
    .mockResolvedValueOnce(project);
  const onOpened = vi.fn();
  const onClose = vi.fn();
  render(<OpenProjectDialog open onClose={onClose} onOpened={onOpened} />);

  await screen.findByText("Default folder unavailable.");
  await user.click(screen.getByRole("button", { name: "Open from another folder" }));
  const folder = screen.getByRole("textbox", { name: "Project folder path" });
  expect(folder).toHaveFocus();
  expect(screen.getByRole("button", { name: "Open project" })).toBeDisabled();

  await user.type(folder, "D:\\Missing{Enter}");
  await screen.findByText("Project not found.");
  expect(onClose).not.toHaveBeenCalled();

  await user.clear(folder);
  await user.type(folder, " " + project.rootPath + " {Enter}");
  expect(projectApi.openProject).toHaveBeenLastCalledWith({ rootPath: project.rootPath });
  expect(onOpened).toHaveBeenCalledWith(project);
  expect(onClose).toHaveBeenCalledOnce();
});

it("does not open a different well when the workspace change guard declines", async () => {
  vi.mocked(projectApi.openProject).mockClear();
  vi.mocked(projectApi.getAvailableProjects).mockResolvedValue([{
    projectId: "other", projectName: "Other well", rootPath: "/other", investigationCount: 0,
  }]);
  const beforeChange = vi.fn().mockResolvedValue(false);
  const onOpened = vi.fn();
  render(<OpenProjectDialog open onClose={vi.fn()} beforeChange={beforeChange} onOpened={onOpened} />);
  await userEvent.click(await screen.findByText("Other well", { exact: true }));
  expect(beforeChange).toHaveBeenCalledOnce();
  expect(projectApi.openProject).not.toHaveBeenCalled();
  expect(onOpened).not.toHaveBeenCalled();
});
