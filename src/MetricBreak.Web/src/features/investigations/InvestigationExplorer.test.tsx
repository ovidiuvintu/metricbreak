import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InvestigationExplorer } from "./InvestigationExplorer";
import { investigationApi } from "./investigationApi";
import { projectApi } from "../projects/projectApi";

vi.mock("../projects/projectApi", () => ({ projectApi: { getOpenProjects: vi.fn() } }));
vi.mock("./investigationApi", () => ({ investigationApi: {
  listWorkspaceInvestigations: vi.fn(), listProjectInvestigations: vi.fn(),
  getInvestigation: vi.fn(), listBookmarks: vi.fn(),
  deleteWorkspaceInvestigation: vi.fn(), deleteProjectInvestigation: vi.fn(),
  downloadHtmlReport: vi.fn(), downloadBookmarkWorkbook: vi.fn(), downloadChannelWorkbook: vi.fn(),
} }));

const workspaceItem = { investigationId: "w1", investigationName: "Pressure review", recordingName: "pressure.csv", relativePath: "", exportedAtUtc: "2026-01-01", sourceContentHash: "", sourceSizeInBytes: 1 };
const projectItem = { ...workspaceItem, investigationId: "p1", investigationName: "Flow review", recordingName: "flow.csv", exportedAtUtc: "2026-02-01" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(projectApi.getOpenProjects).mockResolvedValue([{ projectId: "p", projectName: "Pump tests", rootPath: "C:\\Pump", investigationCount: 1 }]);
  vi.mocked(investigationApi.listWorkspaceInvestigations).mockResolvedValue({ investigations: [workspaceItem] });
  vi.mocked(investigationApi.listProjectInvestigations).mockResolvedValue({ investigations: [projectItem] });
  vi.mocked(investigationApi.getInvestigation).mockResolvedValue({ schemaVersion: 1, investigationId: "p1", metadata: { description: "Flow dropped" }, session: { sequenceNumber: 12 } });
  vi.mocked(investigationApi.listBookmarks).mockResolvedValue({ bookmarks: [{ bookmarkId: "b", investigationId: "p1", sampleSequence: 10, timestampNanoseconds: 0, title: "Before drop", annotation: "Check flow", createdAtUtc: "", modifiedAtUtc: "" }] });
});

function renderExplorer(overrides: Partial<Parameters<typeof InvestigationExplorer>[0]> = {}) {
  const onOpen = vi.fn().mockResolvedValue(undefined);
  const onOpenProjects = vi.fn();
  const onListChanged = vi.fn();
  render(<InvestigationExplorer hasSession activeInvestigationId={null} activeProjectId={null} busy={false} revision={0}
    onOpen={onOpen} onOpenProjects={onOpenProjects} onListChanged={onListChanged} {...overrides}>
    <div>Active editor draft</div>
  </InvestigationExplorer>);
  return { onOpen, onOpenProjects, onListChanged };
}

describe("investigation explorer", () => {
  it("previews an open-project investigation without opening it and preserves the draft editor", async () => {
    const user = userEvent.setup();
    const { onOpen } = renderExplorer();
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: /Pump tests/ }));
    await user.click(within(project).getByRole("button", { name: /Flow review/ }));
    expect(await screen.findByText("Flow dropped")).toBeVisible();
    expect(screen.getByText("Before drop")).toBeVisible();
    expect(screen.getByText("Active editor draft")).not.toBeVisible();
    expect(onOpen).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Open investigation" }));
    expect(onOpen).toHaveBeenCalledWith("p1", "p");
    await user.click(screen.getByRole("button", { name: "Current investigation / draft" }));
    expect(screen.getByText("Active editor draft")).toBeVisible();
  });

  it("searches workspace and project entries and exports the selected saved version", async () => {
    const user = userEvent.setup();
    renderExplorer();
    await screen.findByRole("region", { name: "Pump tests" });
    await user.type(screen.getByRole("textbox", { name: "Search investigations" }), "flow");
    const workspace = screen.getByRole("region", { name: "Workspace — no project" });
    expect(within(workspace).getByText("No matching investigations.")).toBeVisible();
    const project = screen.getByRole("region", { name: "Pump tests" });
    const groupButton = within(project).getByRole("button", { name: /^Pump tests \(/ });
    await user.click(groupButton);
    expect(groupButton).toHaveAttribute("aria-expanded", "false");
    await user.click(groupButton);
    await user.click(within(project).getByRole("button", { name: /Flow review/ }));
    await screen.findByText("Before drop");
    await user.click(screen.getByRole("button", { name: "Excel" }));
    expect(investigationApi.downloadBookmarkWorkbook).toHaveBeenCalledWith("p1", "p");
  });

  it("confirms deletion in the correct project and blocks deleting the active investigation", async () => {
    const user = userEvent.setup();
    const { onListChanged } = renderExplorer({ activeInvestigationId: "w1" });
    const workspace = await screen.findByRole("region", { name: "Workspace — no project" });
    await user.click(within(workspace).getByRole("button", { name: /Pressure review/ }));
    expect(screen.getByRole("button", { name: "Delete investigation" })).toBeDisabled();
    const project = screen.getByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: /Pump tests/ }));
    await user.click(within(project).getByRole("button", { name: /Flow review/ }));
    await user.click(screen.getByRole("button", { name: "Delete investigation" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(investigationApi.deleteProjectInvestigation).toHaveBeenCalledWith("p1", "p");
    expect(onListChanged).toHaveBeenCalledOnce();
  });

  it("reports a failed project listing while leaving workspace investigations available", async () => {
    vi.mocked(investigationApi.listProjectInvestigations).mockRejectedValue(new Error("Project unavailable"));
    const user = userEvent.setup();
    renderExplorer();
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: /Pump tests/ }));
    expect(await within(project).findByText("Project unavailable")).toBeVisible();
    expect(within(screen.getByRole("region", { name: "Workspace — no project" })).getByRole("button", { name: /Pressure review/ })).toBeVisible();
    vi.mocked(investigationApi.listProjectInvestigations).mockResolvedValue({ investigations: [projectItem] });
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await within(project).findByRole("button", { name: /Flow review/ })).toBeVisible();
  });

  it("does not replace the current preview with a late response from another selection", async () => {
    const user = userEvent.setup();
    let resolveFirst!: (value: Awaited<ReturnType<typeof investigationApi.getInvestigation>>) => void;
    vi.mocked(investigationApi.getInvestigation).mockImplementation((id) => id === "w1"
      ? new Promise((resolve) => { resolveFirst = resolve; })
      : Promise.resolve({ schemaVersion: 1, investigationId: id, metadata: { description: "Current selection" }, session: { sequenceNumber: 12 } }));
    renderExplorer();
    const workspace = await screen.findByRole("region", { name: "Workspace — no project" });
    await user.click(within(workspace).getByRole("button", { name: /Pressure review/ }));
    const project = screen.getByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: /Pump tests/ }));
    await user.click(within(project).getByRole("button", { name: /Flow review/ }));
    expect(await screen.findByText("Current selection")).toBeVisible();
    await act(async () => resolveFirst({ schemaVersion: 1, investigationId: "w1", metadata: { description: "Old selection" }, session: { sequenceNumber: 1 } }));
    expect(screen.queryByText("Old selection")).not.toBeInTheDocument();
    expect(screen.getByText("Current selection")).toBeVisible();
  });

  it("loads project names from saved metadata and reports unavailable names", async () => {
    const user = userEvent.setup();
    vi.mocked(investigationApi.listProjectInvestigations).mockResolvedValue({ investigations: [
      { ...projectItem, investigationName: undefined },
      { ...projectItem, investigationId: "missing", investigationName: undefined, recordingName: "missing.csv" },
    ] });
    vi.mocked(investigationApi.getInvestigation).mockImplementation(async (id) => {
      if (id === "missing") throw new Error("Unavailable");
      return { schemaVersion: 1, investigationId: id, metadata: { name: "Actual saved name" }, session: { sequenceNumber: 0 } };
    });
    renderExplorer();
    const project = await screen.findByRole("region", { name: "Pump tests" });
    expect(within(project).getByText(/Could not load names for 1 investigation/)).toBeVisible();
    await user.click(within(project).getByRole("button", { name: /^Pump tests \(/ }));
    expect(within(project).getByRole("button", { name: /Actual saved name/ })).toBeVisible();
    expect(within(project).getByRole("button", { name: /missing.csv/ })).toBeVisible();
    expect(investigationApi.getInvestigation).toHaveBeenCalledWith("p1", "p");
  });
});
