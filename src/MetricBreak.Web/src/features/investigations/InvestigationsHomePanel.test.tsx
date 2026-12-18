import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { investigationApi } from "./investigationApi";
import { InvestigationsHomePanel } from "./InvestigationsHomePanel";

vi.mock("./investigationApi", () => ({
  investigationApi: {
    listProjectInvestigations: vi.fn(),
    listWorkspaceInvestigations: vi.fn(),
    deleteProjectInvestigation: vi.fn(),
  },
}));

const workspaceItem = {
  investigationId: "w1",
  investigationName: "Ad hoc pressure",
  recordingName: "pressure.csv",
  relativePath: "",
  exportedAtUtc: "2026-01-02",
  sourceContentHash: "",
  sourceSizeInBytes: 1,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(investigationApi.listProjectInvestigations).mockResolvedValue({ investigations: [] });
  vi.mocked(investigationApi.listWorkspaceInvestigations).mockResolvedValue({ investigations: [workspaceItem] });
});

describe("InvestigationsHomePanel", () => {
  it("lists workspace investigations when no project is selected", async () => {
    const onOpen = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<InvestigationsHomePanel title="Recent investigations" onOpen={onOpen} />);

    expect(await screen.findByText("Ad hoc pressure")).toBeVisible();
    expect(investigationApi.listWorkspaceInvestigations).toHaveBeenCalledOnce();
    expect(investigationApi.listProjectInvestigations).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith("w1", "");
  });

  it("explains the empty workspace list without requiring a project", async () => {
    vi.mocked(investigationApi.listWorkspaceInvestigations).mockResolvedValue({ investigations: [] });
    render(<InvestigationsHomePanel onOpen={vi.fn()} />);
    expect(await screen.findByText("No saved investigations yet. Import a CSV and use Save as investigation.")).toBeVisible();
  });

  it("reports a failed workspace listing", async () => {
    vi.mocked(investigationApi.listWorkspaceInvestigations).mockRejectedValue(new Error("Catalog unavailable"));
    render(<InvestigationsHomePanel onOpen={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Catalog unavailable");
  });
});
