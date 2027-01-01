import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DomainPresentationProvider } from "../../presentation/DomainPresentationProvider";
import { DOMAIN_STORAGE_KEY } from "../../presentation/domainPresentation";
import { InvestigationExplorer } from "./InvestigationExplorer";
import { investigationApi } from "./investigationApi";
import { projectApi } from "../projects/projectApi";
import { apiRequest } from "../../shared/api/httpClient";
import type { ChartSelection } from "./InvestigationChannelCharts";

vi.mock("./InvestigationChartView", () => ({ InvestigationChartView: ({ selection }: { selection: ChartSelection }) =>
  <div>Chart: {selection.channelName ?? "All selected channels"}</div> }));
vi.mock("../../shared/api/httpClient", () => ({ apiRequest: vi.fn() }));
vi.mock("../projects/projectApi", () => ({ projectApi: { getOpenProjects: vi.fn(), getAvailableProjects: vi.fn(), createProject: vi.fn(), openProject: vi.fn() } }));
vi.mock("./investigationApi", () => ({ investigationApi: {
  listWorkspaceInvestigations: vi.fn(),
  listProjectInvestigations: vi.fn(),
  getInvestigation: vi.fn(), listBookmarks: vi.fn(),
  deleteProjectInvestigation: vi.fn(),
  downloadHtmlReport: vi.fn(), downloadBookmarkWorkbook: vi.fn(), downloadZip: vi.fn(), importZip: vi.fn(),
} }));

const workspaceItem = { investigationId: "w1", investigationName: "Pressure review", recordingName: "pressure.csv", relativePath: "", exportedAtUtc: "2026-01-01", sourceContentHash: "", sourceSizeInBytes: 1 };
const projectItem = { ...workspaceItem, investigationId: "p1", investigationName: "Flow review", recordingName: "flow.csv", exportedAtUtc: "2026-02-01" };

beforeEach(() => {
  localStorage.removeItem(DOMAIN_STORAGE_KEY);
  vi.resetAllMocks();
  vi.mocked(apiRequest).mockResolvedValue({ totalSamples: 1, channels: [], samples: [] });
  vi.mocked(projectApi.getOpenProjects).mockResolvedValue([{ projectId: "p", projectName: "Pump tests", rootPath: "C:\\Pump", investigationCount: 1 }]);
  vi.mocked(investigationApi.listWorkspaceInvestigations).mockResolvedValue({ investigations: [] });
  vi.mocked(investigationApi.listProjectInvestigations).mockResolvedValue({ investigations: [projectItem] });
  vi.mocked(investigationApi.getInvestigation).mockResolvedValue({ schemaVersion: 1, investigationId: "p1", metadata: { description: "Flow dropped" }, session: { sequenceNumber: 12 } });
  vi.mocked(investigationApi.listBookmarks).mockResolvedValue({ bookmarks: [{ bookmarkId: "b", investigationId: "p1", sampleSequence: 10, timestampNanoseconds: 0, title: "Before drop", annotation: "Check flow", createdAtUtc: "", modifiedAtUtc: "" }] });
});

function renderExplorer(overrides: Partial<Parameters<typeof InvestigationExplorer>[0]> = {}) {
  const onOpen = vi.fn().mockResolvedValue(undefined);
  const onOpenBreakpoints = vi.fn();
  const onOpenBookmarks = vi.fn();
  const onListChanged = vi.fn();
  const onProjectOpened = vi.fn();
  const result = render(<InvestigationExplorer hasSession activeInvestigationId={null} activeProjectId={null} busy={false} revision={0}
    projectListRevision={0} onProjectOpened={onProjectOpened}
    breakpointPanel={<div>Breakpoint editor</div>} onOpenBreakpoints={onOpenBreakpoints} onOpenBookmarks={onOpenBookmarks}
    onOpen={onOpen} onListChanged={onListChanged} {...overrides}>
    {overrides.children ?? <div>Active editor draft</div>}
  </InvestigationExplorer>, { wrapper: DomainPresentationProvider });
  return { ...result, onOpen, onOpenBreakpoints, onOpenBookmarks, onListChanged, onProjectOpened };
}

describe("investigation explorer", () => {
  it("groups investigations under exact treatment IDs and shows only the active well, including treatments without investigations", async () => {
    localStorage.setItem(DOMAIN_STORAGE_KEY, "frac");
    vi.mocked(projectApi.getOpenProjects).mockResolvedValue([
      { projectId: "p", projectName: "Pump tests", rootPath: "/A", investigationCount: 1 },
      { projectId: "other", projectName: "Other well", rootPath: "/B", investigationCount: 0 },
    ]);
    vi.mocked(investigationApi.listProjectInvestigations).mockResolvedValue({
      investigations: [{ ...projectItem, recordingId: "r1" }],
    });
    vi.mocked(apiRequest).mockResolvedValue({ recordings: [
      { recordingId: "r1", name: "Treatment 01", sourceName: "same.csv", sampleCount: 20 },
      { recordingId: "r2", name: "Treatment 02", sourceName: "same.csv", sampleCount: 20 },
    ] });
    const onOpenTreatment = vi.fn().mockResolvedValue(undefined);
    renderExplorer({ activeProjectId: "p", hasSession: false, onOpenTreatment });
    const well = await screen.findByRole("region", { name: /^Pump tests$/ });
    expect(screen.queryByRole("region", { name: "Other well" })).not.toBeInTheDocument();
    await userEvent.click(within(well).getByRole("button", { name: "Expand treatment Treatment 01" }));
    expect(within(well).getByRole("button", { name: "Flow review" })).toBeVisible();
    await userEvent.click(within(well).getByRole("button", { name: "Expand treatment Treatment 02" }));
    expect(within(well).getByText("Investigations (0)")).toBeVisible();
    await userEvent.click(within(well).getByRole("button", { name: /^Treatment 02$/ }));
    expect(onOpenTreatment).toHaveBeenCalledWith("r2");
    expect(investigationApi.listProjectInvestigations).not.toHaveBeenCalledWith("other");
    localStorage.removeItem(DOMAIN_STORAGE_KEY);
  }, 15_000);

  it("keeps the header outside the scrollable tree items", async () => {
    renderExplorer();
    const project = await screen.findByRole("region", { name: "Pump tests" });
    const navigation = screen.getByRole("navigation", { name: "Investigation explorer" });
    const tree = within(navigation).getByRole("region", { name: "Investigation tree items" });
    expect(navigation).toHaveStyle({ display: "flex", flexDirection: "column", overflow: "hidden" });
    expect(tree).toHaveStyle({ minHeight: "0", overflowY: "auto" });
    expect(tree).toContainElement(project);
    expect(within(tree).getByRole("button", { name: "Current investigation / draft" })).toBeVisible();
    const offline = within(navigation).getByRole("button", { name: "Offline" });
    expect(offline).toHaveAttribute("aria-expanded", "true");
    expect(within(navigation).getByRole("textbox", { name: "Search Projects" })).toBeVisible();
    for (const control of [offline]) {
      expect(tree).not.toContainElement(control);
    }
    expect(within(navigation).queryByRole("button", { name: "Open or manage projects" })).not.toBeInTheDocument();
    expect(within(navigation).queryByRole("button", { name: "Refresh" })).not.toBeInTheDocument();
    expect(within(navigation).queryByText(/Only open projects are shown/)).not.toBeInTheDocument();
  });

  it("pins the project name above its scrolling investigation items", async () => {
    renderExplorer();
    const project = await screen.findByRole("region", { name: "Pump tests" });
    const heading = within(project).getByRole("button", { name: /^Pump tests \(/ });
    expect(project).toHaveStyle({ flexShrink: "0" });
    expect(heading.parentElement).toHaveStyle({ position: "sticky", top: "0", zIndex: "1" });
    expect(getComputedStyle(heading.parentElement!).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  });

  it("shows only open projects", async () => {
    renderExplorer();
    expect(await screen.findByRole("region", { name: "Pump tests" })).toBeVisible();
    expect(screen.queryByRole("region", { name: "Workspace — no project" })).not.toBeInTheDocument();
  });

  it("lists investigations saved without a project when no projects are open", async () => {
    vi.mocked(projectApi.getOpenProjects).mockResolvedValue([]);
    vi.mocked(investigationApi.listWorkspaceInvestigations).mockResolvedValue({ investigations: [workspaceItem] });
    renderExplorer({ hasSession: false });
    const group = await screen.findByRole("region", { name: "No project" });
    expect(group).toBeVisible();
    expect(screen.queryByText("No saved investigations yet.")).not.toBeInTheDocument();
  });

  it("offers project creation and opening when there are no open projects", async () => {
    vi.mocked(projectApi.getOpenProjects).mockResolvedValue([]);
    const project = { projectId: "new", projectName: "New project", rootPath: "C:\\New", investigationCount: 0 };
    vi.mocked(projectApi.createProject).mockResolvedValue(project);
    vi.mocked(projectApi.getAvailableProjects).mockResolvedValue([project]);
    vi.mocked(projectApi.openProject).mockResolvedValue(project);
    const user = userEvent.setup();
    const { onProjectOpened } = renderExplorer();

    expect(await screen.findByText("No saved investigations yet.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "New project" }));
    await user.type(screen.getByRole("textbox", { name: "Project Name" }), "New project");
    await user.click(screen.getByRole("button", { name: "Create Project" }));
    await waitFor(() => expect(onProjectOpened).toHaveBeenCalledWith(project));
    await user.click(await screen.findByRole("button", { name: "Open project" }));
    await user.click(await screen.findByText("C:\\New"));
    await waitFor(() => expect(projectApi.openProject).toHaveBeenCalledWith({ rootPath: "C:\\New" }));
    expect(onProjectOpened).toHaveBeenCalledTimes(2);
  });

  it("does not show an empty state when loading projects fails", async () => {
    vi.mocked(projectApi.getOpenProjects).mockRejectedValue(new Error("Projects unavailable"));
    renderExplorer();
    expect(await screen.findByText("Projects unavailable")).toBeVisible();
    expect(screen.queryByText("No saved investigations yet.")).not.toBeInTheDocument();
  });

  it("refreshes the tree and clears previews when a project closes", async () => {
    const user = userEvent.setup();
    const props = {
      hasSession: false, activeInvestigationId: null, activeProjectId: null, busy: false, revision: 0,
      onProjectOpened: vi.fn(), breakpointPanel: null, onOpenBreakpoints: vi.fn(), onOpenBookmarks: vi.fn(),
      onOpen: vi.fn(), onListChanged: vi.fn(), children: <div>Editor</div>,
    };
    const { rerender } = render(<InvestigationExplorer {...props} projectListRevision={0} />);
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: /Pump tests/ }));
    await user.click(within(project).getByRole("button", { name: /Flow review/ }));
    expect(await screen.findByText("Flow dropped")).toBeVisible();
    vi.mocked(projectApi.getOpenProjects).mockResolvedValue([]);
    rerender(<InvestigationExplorer {...props} projectListRevision={1} />);
    expect(await screen.findByText("No saved investigations yet.")).toBeVisible();
    await waitFor(() => expect(screen.queryByText("Flow dropped")).not.toBeInTheDocument());
  });

  it("expands the active investigation into folders and shows the source", async () => {
    const user = userEvent.setup();
    const { onOpen } = renderExplorer({ activeInvestigationId: "p1", activeProjectId: "p", activeInvestigationName: "Flow review", sessionId: "session" });
    const project = await screen.findByRole("region", { name: "Pump tests" });
    expect(within(project).getByRole("button", { name: "Collapse investigation" })).toBeVisible();
    for (const name of ["Analysis", "Bookmarks", "Breakpoints"]) {
      expect(within(project).getByRole("button", { name }).parentElement).toHaveStyle({ paddingLeft: "56px" });
    }
    for (const name of ["Charts", "Source"]) {
      const folder = within(project).getByRole("button", { name });
      expect(folder).toHaveAttribute("aria-expanded", "false");
      expect(folder.parentElement).toHaveStyle({ paddingLeft: "32px" });
    }
    await user.click(within(project).getByRole("button", { name: "Source" }));
    expect(within(project).getByRole("button", { name: "Source" })).toHaveAttribute("aria-current", "true");
    expect(within(project).getByRole("button", { name: "Source" })).toHaveStyle({ borderLeftWidth: "3px" });
    expect(await screen.findByRole("table", { name: "Source recording data" })).toBeVisible();
    const source = within(project).getByRole("button", { name: "flow.csv" });
    expect(source.parentElement).toHaveStyle({ paddingLeft: "64px" });
    await user.click(source);
    expect(screen.getByRole("heading", { name: "Source recording" })).toBeVisible();
    expect(screen.getByText("flow.csv · Read only")).toBeVisible();
    expect(onOpen).not.toHaveBeenCalled();
    await user.click(within(project).getByRole("button", { name: "Analysis" }));
    expect(within(project).getByRole("button", { name: "Analysis" })).toHaveAttribute("aria-current", "true");
    expect(within(project).getByRole("button", { name: "Analysis" })).toHaveStyle({ borderLeftWidth: "3px" });
    expect(screen.getByText("Active editor draft")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Investigation details" })).not.toBeInTheDocument();
    expect(screen.queryByText(/^Preview ·/)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Investigation - Flow review");
  });

  it("shows saved bookmarks and opens their investigation for editing", async () => {
    const user = userEvent.setup();
    const { onOpenBookmarks } = renderExplorer({ activeProjectId: "p" });
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: "Expand investigation" }));
    await user.click(within(project).getByRole("button", { name: "Bookmarks" }));
    expect(within(project).getByRole("button", { name: "Bookmarks" })).toHaveAttribute("aria-current", "true");
    expect(within(project).getByRole("button", { name: "Bookmarks" })).toHaveStyle({ borderLeftWidth: "3px" });
    expect(await screen.findByText("Before drop")).toBeVisible();
    expect(screen.getByText("Sample 10 · Check flow")).toBeVisible();
    expect(screen.getByText("Active editor draft")).not.toBeVisible();
    expect(investigationApi.listBookmarks).toHaveBeenCalledWith("p1", "p");
    await user.click(screen.getByRole("button", { name: "Open investigation to add or edit bookmarks" }));
    expect(onOpenBookmarks).toHaveBeenCalledWith("p1", "p");
  });

  it("shows the existing bookmark controls for the active investigation", async () => {
    const user = userEvent.setup();
    const { onOpenBookmarks } = renderExplorer({ activeInvestigationId: "p1", activeProjectId: "p", sessionId: "session" });
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: "Bookmarks" }));
    expect(screen.getByText("Active editor draft")).toBeVisible();
    expect(onOpenBookmarks).not.toHaveBeenCalled();
  });

  it.each([false, true])("reports empty bookmarks or loading errors (failure: %s)", async failure => {
    if (failure) vi.mocked(investigationApi.listBookmarks).mockRejectedValue(new Error("Bookmarks unavailable"));
    else vi.mocked(investigationApi.listBookmarks).mockResolvedValue({ bookmarks: [] });
    const user = userEvent.setup();
    renderExplorer({ activeProjectId: "p" });
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: "Expand investigation" }));
    await user.click(within(project).getByRole("button", { name: "Bookmarks" }));
    expect(await screen.findByText(failure ? "Bookmarks unavailable" : "Bookmark an interesting sample to return to it later and preserve investigation evidence.")).toBeVisible();
  });

  it("shows the live breakpoint editor without reopening the active investigation", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    const { onOpen, onOpenBreakpoints } = renderExplorer({
      activeInvestigationId: "p1", activeProjectId: "p", sessionId: "session",
      breakpointPanel: <><div>Pressure &gt; 150</div><button onClick={onAdd}>Add breakpoint</button></>,
    });
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: "Breakpoints" }));
    expect(screen.queryByRole("heading", { name: "Flow review" })).not.toBeInTheDocument();
    expect(screen.getByText("Pressure > 150")).toBeVisible();
    expect(screen.getByText("Active editor draft")).not.toBeVisible();
    await user.click(screen.getByRole("button", { name: "Add breakpoint" }));
    expect(onAdd).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
    expect(onOpenBreakpoints).not.toHaveBeenCalled();
  });

  it("opens inactive investigation breakpoints without exposing another investigation's editor", async () => {
    vi.mocked(apiRequest).mockResolvedValue({ totalSamples: 1, channels: [
      { channelId: "flow", name: "Flow", unit: null, valueType: "Numeric", values: [1] },
    ] });
    const user = userEvent.setup();
    const { onOpenBreakpoints } = renderExplorer({ activeInvestigationId: "other", activeProjectId: "p", sessionId: "session" });
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: "Expand investigation" }));
    await user.click(within(project).getByRole("button", { name: "Breakpoints" }));
    expect(within(project).getByRole("button", { name: "Breakpoints" })).toHaveAttribute("aria-current", "true");
    await user.click(within(project).getByRole("button", { name: "Charts" }));
    expect(within(project).getByRole("button", { name: "Breakpoints" })).toHaveAttribute("aria-current", "true");
    await user.click(await within(project).findByRole("button", { name: "Flow" }));
    expect(within(project).getByRole("button", { name: "Breakpoints" })).not.toHaveAttribute("aria-current");
    expect(within(project).getByRole("button", { name: "Breakpoints" })).toHaveStyle({ borderLeftWidth: "0px" });
    expect(within(project).getByRole("button", { name: "Charts" })).toHaveAttribute("aria-current", "true");
    expect(within(project).getByRole("button", { name: "Charts" })).toHaveStyle({ borderLeftWidth: "3px" });
    await user.click(within(project).getByRole("button", { name: "Breakpoints" }));
    expect(within(project).getByRole("button", { name: "Charts" })).not.toHaveAttribute("aria-current");
    expect(within(project).getByRole("button", { name: "Breakpoints" })).toHaveAttribute("aria-current", "true");
    expect(onOpenBreakpoints).not.toHaveBeenCalled();
    expect(screen.queryByText("Breakpoint editor")).not.toBeInTheDocument();
    expect(await screen.findByText("No breakpoints configured.")).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Flow review" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Investigation - Current investigation / draft");
    await user.click(screen.getByRole("button", { name: "Open investigation to add or edit breakpoints" }));
    expect(onOpenBreakpoints).toHaveBeenCalledWith("p1", "p");
  });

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

  it("always highlights the active project", async () => {
    const user = userEvent.setup();
    vi.mocked(projectApi.getOpenProjects).mockResolvedValue([
      { projectId: "p", projectName: "Pump tests", rootPath: "C:\\Pump", investigationCount: 1 },
      { projectId: "q", projectName: "Another project", rootPath: "C:\\Other", investigationCount: 0 },
    ]);
    vi.mocked(investigationApi.listProjectInvestigations).mockImplementation(async (projectId) =>
      ({ investigations: projectId === "p" ? [projectItem] : [] }));

    renderExplorer({ activeProjectId: "p" });
    await screen.findByRole("region", { name: "Pump tests" });
    const pumpButton = screen.getByRole("button", { name: /^Pump tests \(/ });
    expect(pumpButton).toHaveAttribute("aria-current", "true");

    await user.click(screen.getByRole("button", { name: /^Another project \(/ }));
    const anotherButton = screen.getByRole("button", { name: /^Another project \(/ });
    expect(anotherButton).toHaveAttribute("aria-current", "true");
    expect(pumpButton).not.toHaveAttribute("aria-current");
  });

  it("filters projects by name", async () => {
    const user = userEvent.setup();
    renderExplorer();
    await screen.findByRole("region", { name: "Pump tests" });
    await user.type(screen.getByRole("textbox", { name: "Search Projects" }), "missing");
    expect(screen.queryByRole("region", { name: "Pump tests" })).not.toBeInTheDocument();
    expect(screen.getByText("No matching projects.")).toBeVisible();
  });

  it("previews a project entry and exports the selected saved version", async () => {
    const user = userEvent.setup();
    renderExplorer();
    await screen.findByRole("region", { name: "Pump tests" });
    const project = screen.getByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: /^Pump tests \(/ }));
    await user.click(within(project).getByRole("button", { name: /Flow review/ }));
    await screen.findByText("Before drop");
    await user.click(screen.getByRole("button", { name: "HTML report" }));
    expect(investigationApi.downloadHtmlReport).toHaveBeenCalledWith("p1", "p");
    await user.click(screen.getByRole("button", { name: "Excel" }));
    expect(investigationApi.downloadBookmarkWorkbook).toHaveBeenCalledWith("p1", "p");
    expect(screen.queryByRole("button", { name: "Job" })).not.toBeInTheDocument();
  });

  it.each([true, false])("enables saved Excel export only when a hit or bookmark exists (hit=%s)", async (hasHit) => {
    const user = userEvent.setup();
    vi.mocked(investigationApi.listBookmarks).mockResolvedValue({ bookmarks: [] });
    vi.mocked(investigationApi.getInvestigation).mockResolvedValue({
      schemaVersion: 1, investigationId: "p1", metadata: { description: "Flow dropped" },
      session: { sequenceNumber: 12, breakpointHit: hasHit ? { sequenceNumber: 10, label: "Pump interruption" } : null },
    });
    renderExplorer();
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: /^Pump tests / }));
    await user.click(within(project).getByRole("button", { name: /Flow review/ }));
    await screen.findByText("Flow dropped");
    const excel = screen.getByRole("button", { name: "Excel" });
    if (hasHit) {
      expect(excel).toBeEnabled();
      await user.click(excel);
      expect(investigationApi.downloadBookmarkWorkbook).toHaveBeenCalledWith("p1", "p");
    } else {
      expect(excel).toBeDisabled();
    }
  });

  it("confirms that a ZIP includes the original CSV and exports the selected saved investigation", async () => {
    const user = userEvent.setup();
    renderExplorer({ hasSession: false });
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: /^Pump tests/ }));
    await user.click(within(project).getByRole("button", { name: /Flow review/ }));
    await user.click(screen.getByRole("button", { name: "Export selected ZIP" }));
    const dialog = screen.getByRole("dialog", { name: "Export investigation ZIP" });
    expect(within(dialog).getByText(/entire original CSV recording/)).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Download ZIP" }));
    expect(investigationApi.downloadZip).toHaveBeenCalledWith("p1", "p");
  });

  it("imports a ZIP into a selected project without opening or replacing the active replay", async () => {
    const user = userEvent.setup();
    vi.mocked(investigationApi.importZip).mockResolvedValue({
      investigationId: "new-copy", projectId: "p", investigationName: "Shared review",
    });
    const { onListChanged, onOpen } = renderExplorer({ activeProjectId: "p" });
    await screen.findByRole("region", { name: "Pump tests" });
    await user.click(screen.getByRole("button", { name: "Import investigation ZIP" }));
    const dialog = screen.getByRole("dialog", { name: "Import investigation ZIP" });
    const file = new File(["zip bytes"], "investigation.zip", { type: "application/zip" });
    await user.upload(within(dialog).getByLabelText("Investigation ZIP file"), file);
    await user.click(within(dialog).getByRole("button", { name: "Import ZIP" }));
    expect(investigationApi.importZip).toHaveBeenCalledWith(file, "p");
    expect(await screen.findByText(/Imported "Shared review"/)).toBeVisible();
    expect(onListChanged).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("keeps an invalid ZIP import open and reports the error", async () => {
    const user = userEvent.setup();
    vi.mocked(investigationApi.importZip).mockRejectedValue(new Error("The CSV content does not match."));
    const { onListChanged } = renderExplorer({ hasSession: false });
    await screen.findByRole("region", { name: "Pump tests" });
    await user.click(screen.getByRole("button", { name: "Import investigation ZIP" }));
    const dialog = screen.getByRole("dialog", { name: "Import investigation ZIP" });
    await user.upload(within(dialog).getByLabelText("Investigation ZIP file"),
      new File(["bad zip"], "bad.zip", { type: "application/zip" }));
    await user.click(within(dialog).getByRole("button", { name: "Import ZIP" }));
    expect(await within(dialog).findByText("The CSV content does not match.")).toBeVisible();
    expect(onListChanged).not.toHaveBeenCalled();
  });

  it("confirms deletion in the correct project", async () => {
    const user = userEvent.setup();
    const { onListChanged } = renderExplorer();
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: /Pump tests/ }));
    await user.click(within(project).getByRole("button", { name: /Flow review/ }));
    await user.click(screen.getByRole("button", { name: "Delete investigation" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(investigationApi.deleteProjectInvestigation).toHaveBeenCalledWith("p1", "p");
    expect(onListChanged).toHaveBeenCalledOnce();
  });

  it("deletes from the tree after confirmation without selecting the investigation", async () => {
    const user = userEvent.setup();
    const { onListChanged } = renderExplorer();
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: /Pump tests/ }));
    const remove = within(project).getByRole("button", { name: "Delete investigation from tree" });
    await user.click(remove);
    expect(screen.getByRole("dialog")).toHaveTextContent('Remove "Flow review" from Pump tests.');
    expect(investigationApi.deleteProjectInvestigation).not.toHaveBeenCalled();
    expect(screen.queryByText("Flow dropped")).not.toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(investigationApi.deleteProjectInvestigation).not.toHaveBeenCalled();
    await user.click(remove);
    vi.mocked(investigationApi.listProjectInvestigations).mockResolvedValue({ investigations: [] });
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(investigationApi.deleteProjectInvestigation).toHaveBeenCalledWith("p1", "p");
    expect(onListChanged).toHaveBeenCalledOnce();
    expect(await within(project).findByText("No saved investigations.")).toBeVisible();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("shows tree deletion failures in the confirmation dialog and allows retry", async () => {
    const user = userEvent.setup();
    vi.mocked(investigationApi.deleteProjectInvestigation).mockRejectedValueOnce(new Error("Delete failed"))
      .mockResolvedValueOnce(undefined);
    const { onListChanged } = renderExplorer();
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: /Pump tests/ }));
    await user.click(within(project).getByRole("button", { name: "Delete investigation from tree" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent("Delete failed");
    expect(onListChanged).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(onListChanged).toHaveBeenCalledOnce();
  });

  it("blocks deleting the active investigation", async () => {
    const user = userEvent.setup();
    renderExplorer({ activeInvestigationId: "p1", activeProjectId: "p" });
    const project = await screen.findByRole("region", { name: "Pump tests" });
    expect(within(project).getByRole("button", { name: "Delete investigation from tree" })).toBeDisabled();
    await user.click(within(project).getByRole("button", { name: /Flow review/ }));
    expect(screen.queryByRole("button", { name: "Delete investigation" })).not.toBeInTheDocument();
  });

  it("keeps unsaved work and saving visible while previewing and returns to the mounted editor", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    renderExplorer({ activeInvestigationName: "Pressure draft", unsavedChanges: true, onSave,
      children: <input aria-label="Draft notes" defaultValue="" /> });
    await user.type(screen.getByRole("textbox", { name: "Draft notes" }), "Keep my changes");
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: /Pump tests/ }));
    await user.click(within(project).getByRole("button", { name: /Flow review/ }));
    expect(await screen.findByText("Flow dropped")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("Investigation - Pressure draft");
    expect(screen.queryByRole("button", { name: "Save investigation" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Return to active investigation" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Current investigation / draft" }));
    expect(screen.getByRole("textbox", { name: "Draft notes" })).toHaveValue("Keep my changes");
    expect(screen.getByRole("status")).toHaveTextContent("Investigation - Pressure draft");
  });

  it("switches the active editor directly between Analysis and Bookmarks", async () => {
    const user = userEvent.setup();
    renderExplorer({ activeInvestigationId: "p1", activeProjectId: "p", sessionId: "session",
      children: (view) => <div>Editor mode: {view}</div> });
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: "Bookmarks" }));
    expect(screen.getByText("Editor mode: bookmarks")).toBeVisible();
    await user.click(within(project).getByRole("button", { name: "Analysis" }));
    expect(screen.getByText("Editor mode: analysis")).toBeVisible();
  });

  it("selects a channel chart in the owning investigation's preview", async () => {
    vi.mocked(apiRequest).mockResolvedValue({ totalSamples: 1, channels: [
      { channelId: "flow", name: "Flow", unit: null, valueType: "Numeric", values: [1] },
    ] });
    const user = userEvent.setup();
    renderExplorer({ activeInvestigationName: "Pressure draft", activeProjectId: "p", unsavedChanges: true });
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: "Expand investigation" }));
    await user.click(within(project).getByRole("button", { name: "Charts" }));
    expect(screen.queryByText(/^Chart:/)).not.toBeInTheDocument();
    await user.click(await within(project).findByRole("button", { name: "Flow" }));
    expect(await screen.findByText("Chart: Flow")).toBeVisible();
    expect(screen.queryByText(/^Read-only chart ·/)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Investigation - Pressure draft");
    expect(screen.queryByText("Unsaved changes · Pressure draft")).not.toBeInTheDocument();
  });

  it("previews saved breakpoint rules without opening another investigation", async () => {
    vi.mocked(investigationApi.getInvestigation).mockResolvedValue({ schemaVersion: 1, investigationId: "p1",
      session: { sequenceNumber: 12 }, breakpoints: [
        { breakpointId: "rule", channelName: "Flow", operator: "GreaterThan", threshold: 150, isEnabled: false },
      ] });
    const user = userEvent.setup();
    const { onOpenBreakpoints } = renderExplorer({ activeProjectId: "p" });
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: "Expand investigation" }));
    await user.click(within(project).getByRole("button", { name: "Breakpoints" }));
    expect(await screen.findByText("Flow · Greater Than · 150")).toBeVisible();
    expect(screen.getByText("Disabled")).toBeVisible();
    expect(onOpenBreakpoints).not.toHaveBeenCalled();
  });

  it("does not show a secondary draft status toolbar", () => {
    renderExplorer();
    expect(screen.queryByText("Draft · Current investigation / draft")).not.toBeInTheDocument();
    expect(screen.queryByText(/^Saved ·/)).not.toBeInTheDocument();
  });

  it("reports a failed project listing", async () => {
    vi.mocked(investigationApi.listProjectInvestigations).mockRejectedValue(new Error("Project unavailable"));
    const user = userEvent.setup();
    renderExplorer();
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: /Pump tests/ }));
    expect(await within(project).findByText("Project unavailable")).toBeVisible();
  });

  it("does not replace the current preview with a late response from another selection", async () => {
    const user = userEvent.setup();
    let resolveFirst!: (value: Awaited<ReturnType<typeof investigationApi.getInvestigation>>) => void;
    vi.mocked(investigationApi.getInvestigation).mockImplementation((id) => id === "w1"
      ? new Promise((resolve) => { resolveFirst = resolve; })
      : Promise.resolve({ schemaVersion: 1, investigationId: id, metadata: { description: "Current selection" }, session: { sequenceNumber: 12 } }));
    vi.mocked(investigationApi.listProjectInvestigations).mockResolvedValue({ investigations: [workspaceItem, projectItem] });
    renderExplorer();
    const project = await screen.findByRole("region", { name: "Pump tests" });
    await user.click(within(project).getByRole("button", { name: /Pump tests/ }));
    await user.click(within(project).getByRole("button", { name: /Pressure review/ }));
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
