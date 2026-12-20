import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChooseProjectDialog } from "./ChooseProjectDialog";
import { projectApi } from "./projectApi";

vi.mock("./projectApi", () => ({
  projectApi: { getAvailableProjects: vi.fn(), getOpenProjects: vi.fn(), openProject: vi.fn(), createProject: vi.fn() },
}));

const project = { projectId: "1", projectName: "Existing project", rootPath: "C:\\workspace\\existing", investigationCount: 2 };
const other = { projectId: "2", projectName: "Open elsewhere", rootPath: "D:\\projects\\other", investigationCount: 0 };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(projectApi.getAvailableProjects).mockResolvedValue([project]);
  vi.mocked(projectApi.getOpenProjects).mockResolvedValue([project, other]);
});

describe("ChooseProjectDialog", () => {
  it.each([
    { role: "combobox", name: "Existing project", explanation: "Search projects in the configured projects folder and currently open projects. Change the projects folder in Settings to find projects elsewhere." },
    { role: "group", name: "Open selected project unavailable. Select an existing project first.", explanation: "Select an existing project first." },
    { role: "group", name: "Create project unavailable. Enter a project name first.", explanation: "Enter a project name first." },
    { role: "textbox", name: "New project name", explanation: "Enter a name for a new project in the configured projects folder." },
  ])("explains $name in a tooltip", async ({ role, name, explanation }) => {
    const user = userEvent.setup();
    render(<ChooseProjectDialog open onClose={vi.fn()} onSelected={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Existing project" })).toBeEnabled());

    await user.hover(screen.getByRole(role, { name }));
    expect(await screen.findByRole("tooltip", { name: explanation })).toHaveTextContent(explanation);
  });

  it("explains the enabled create action after entering a name", async () => {
    const user = userEvent.setup();
    render(<ChooseProjectDialog open onClose={vi.fn()} onSelected={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Existing project" })).toBeEnabled());
    await user.type(screen.getByRole("textbox", { name: "New project name" }), "New project");
    const create = screen.getByRole("button", { name: "Create project" });
    expect(create).toBeEnabled();
    await user.hover(create);
    const explanation = "Create the project and use it for this investigation.";
    expect(await screen.findByRole("tooltip", { name: explanation })).toHaveTextContent(explanation);
  });

  it("offers the disabled open action explanation by keyboard", async () => {
    const user = userEvent.setup();
    render(<ChooseProjectDialog open onClose={vi.fn()} onSelected={vi.fn()} />);
    const input = screen.getByRole("combobox", { name: "Existing project" });
    await waitFor(() => expect(input).toBeEnabled());
    await user.tab();
    expect(input).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("group", { name: "Open selected project unavailable. Select an existing project first." })).toHaveFocus();
  });

  it("searches available and open projects and opens the selected project", async () => {
    const user = userEvent.setup();
    const onSelected = vi.fn();
    const onClose = vi.fn();
    vi.mocked(projectApi.openProject).mockResolvedValue(other);
    render(<ChooseProjectDialog open onClose={onClose} onSelected={onSelected} />);
    const input = screen.getByRole("combobox", { name: "Existing project" });
    await waitFor(() => expect(input).toBeEnabled());
    await user.click(input);
    expect(screen.getAllByRole("option")).toHaveLength(2);
    await user.type(input, "elsewhere");
    await user.click(screen.getByRole("option", { name: /Open elsewhere/ }));
    await user.hover(screen.getByRole("button", { name: "Open selected project" }));
    expect(await screen.findByRole("tooltip", { name: "Open the selected project for this investigation." })).toHaveTextContent("Open the selected project for this investigation.");
    await user.click(screen.getByRole("button", { name: "Open selected project" }));
    await waitFor(() => expect(onSelected).toHaveBeenCalledWith(other));
    expect(projectApi.openProject).toHaveBeenCalledWith({ rootPath: other.rootPath });
    expect(onClose).toHaveBeenCalledOnce();
    expect(projectApi.createProject).not.toHaveBeenCalled();
  });

  it("allows creating a project even when listing fails", async () => {
    const user = userEvent.setup();
    const onSelected = vi.fn();
    vi.mocked(projectApi.getAvailableProjects).mockRejectedValue(new Error("List failed"));
    vi.mocked(projectApi.createProject).mockResolvedValue(project);
    render(<ChooseProjectDialog open onClose={vi.fn()} onSelected={onSelected} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("List failed");
    await user.type(screen.getByRole("textbox", { name: "New project name" }), " New project ");
    await user.click(screen.getByRole("button", { name: "Create project" }));
    await waitFor(() => expect(onSelected).toHaveBeenCalledWith(project));
    expect(projectApi.createProject).toHaveBeenCalledWith({ projectName: "New project" });
  });

  it("retries a failed project list and cancels without selecting", async () => {
    const user = userEvent.setup();
    const onSelected = vi.fn();
    const onClose = vi.fn();
    vi.mocked(projectApi.getAvailableProjects).mockRejectedValueOnce(new Error("List failed")).mockResolvedValue([project]);
    render(<ChooseProjectDialog open onClose={onClose} onSelected={onSelected} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("List failed");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    const input = screen.getByRole("combobox", { name: "Existing project" });
    await waitFor(() => expect(input).toBeEnabled());
    await user.click(input);
    expect(screen.getByRole("option", { name: /Existing project/ })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSelected).not.toHaveBeenCalled();
  });

  it("reports open failures and leaves the selection available for retry", async () => {
    const user = userEvent.setup();
    const onSelected = vi.fn();
    const onClose = vi.fn();
    vi.mocked(projectApi.openProject).mockRejectedValue(new Error("Open failed"));
    render(<ChooseProjectDialog open onClose={onClose} onSelected={onSelected} />);
    const input = screen.getByRole("combobox", { name: "Existing project" });
    await waitFor(() => expect(input).toBeEnabled());
    await user.click(input);
    await user.click(screen.getByRole("option", { name: /Existing project/ }));
    await user.click(screen.getByRole("button", { name: "Open selected project" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Open failed");
    expect(screen.getByRole("button", { name: "Open selected project" })).toBeEnabled();
    expect(onSelected).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
