import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { projectApi } from "../features/projects/projectApi";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { emptyWorkspaceContext } from "../workspace/workspaceTypes";
import { AppToolbar } from "./AppToolbar";

vi.mock("../features/projects/projectApi", () => ({ projectApi: { getOpenProjects: vi.fn(), closeProject: vi.fn() } }));
vi.mock("../workspace/WorkspaceProvider", () => ({ useWorkspace: vi.fn() }));

const projects = [
  { projectId: "one", projectName: "First", rootPath: "C:\\First", investigationCount: 1 },
  { projectId: "two", projectName: "Second", rootPath: "D:\\Second", investigationCount: 0 },
];
const setActiveProject = vi.fn();
const notifyProjectsChanged = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(projectApi.getOpenProjects).mockResolvedValue(projects);
  vi.mocked(projectApi.closeProject).mockResolvedValue(undefined);
  vi.mocked(useWorkspace).mockReturnValue({
    context: { ...emptyWorkspaceContext(), projectId: "one", sessionId: "session" },
    activeProject: projects[0],
    projectInvestigations: [],
    projectInvestigationsLoading: false,
    projectListRevision: 0,
    notifyProjectsChanged,
    investigationRequest: null,
    setRecordingSession: vi.fn(),
    setActiveInvestigation: vi.fn(),
    clearInvestigation: vi.fn(),
    setActiveProject,
    activateProject: async (project) => { setActiveProject(project); },
    confirmProjectChange: async () => true,
    registerProjectChangeGuard: vi.fn(),
    refreshProjectInvestigations: vi.fn(),
    requestOpenInvestigation: vi.fn(),
    setMode: vi.fn(),
    registerSaveRecordingAsProject: vi.fn(),
    saveRecordingAsProject: vi.fn(),
  });
});

async function openCloseDialog() {
  const user = userEvent.setup();
  render(<AppToolbar onToggleTheme={vi.fn()} onOpenSidebar={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: "Project - First" }));
  expect(await screen.findByText("C:\\First")).toBeVisible();
  expect(screen.getByText("D:\\Second")).toBeVisible();
  await user.click(screen.getByRole("menuitem", { name: "Close project…" }));
  return user;
}

describe("project menu", () => {
  it("confirms before closing the active project and warns about unsaved work", async () => {
    const user = await openCloseDialog();
    await user.click(screen.getByRole("button", { name: "Close First" }));
    const dialog = screen.getByRole("dialog", { name: "Close project?" });
    expect(dialog).toHaveTextContent("any unsaved investigation changes will be lost");
    expect(projectApi.closeProject).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Close project" }));
    await waitFor(() => expect(setActiveProject).toHaveBeenCalledWith(null));
    expect(projectApi.closeProject).toHaveBeenCalledWith("one");
  });

  it("does not close a project when confirmation is cancelled", async () => {
    const user = await openCloseDialog();
    await user.click(screen.getByRole("button", { name: "Close First" }));
    await user.click(within(screen.getByRole("dialog", { name: "Close project?" })).getByRole("button", { name: "Back" }));
    expect(screen.getByRole("dialog", { name: "Close a project" })).toBeVisible();
    expect(projectApi.closeProject).not.toHaveBeenCalled();
    expect(setActiveProject).not.toHaveBeenCalled();
  });

  it("closes a non-active project and notifies other project views", async () => {
    const user = await openCloseDialog();
    await user.click(screen.getByRole("button", { name: "Close Second" }));
    const dialog = screen.getByRole("dialog", { name: "Close project?" });
    expect(dialog).toHaveTextContent("project files will not be deleted");
    await user.click(within(dialog).getByRole("button", { name: "Close project" }));
    await waitFor(() => expect(notifyProjectsChanged).toHaveBeenCalledOnce());
    expect(projectApi.closeProject).toHaveBeenCalledWith("two");
    expect(setActiveProject).not.toHaveBeenCalled();
  });

  it("shows close errors without changing the workspace", async () => {
    vi.mocked(projectApi.closeProject).mockRejectedValue(new Error("Close failed"));
    const user = await openCloseDialog();
    await user.click(screen.getByRole("button", { name: "Close First" }));
    await user.click(within(screen.getByRole("dialog", { name: "Close project?" })).getByRole("button", { name: "Close project" }));
    expect(await screen.findByText("Close failed")).toBeVisible();
    expect(setActiveProject).not.toHaveBeenCalled();
    expect(notifyProjectsChanged).not.toHaveBeenCalled();
  });
});
