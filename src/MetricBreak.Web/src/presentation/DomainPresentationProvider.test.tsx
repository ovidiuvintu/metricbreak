import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DomainPresentationProvider, useDomainPresentation } from "./DomainPresentationProvider";
import { DOMAIN_STORAGE_KEY } from "./domainPresentation";
import { CreateProjectDialog } from "../features/projects/CreateProjectDialog";
import { projectApi } from "../features/projects/projectApi";

afterEach(() => {
  localStorage.removeItem(DOMAIN_STORAGE_KEY);
  vi.restoreAllMocks();
});

function Preferences() {
  const { domain, setDomain, text } = useDomainPresentation();
  return <>
    <div>{text("Projects")} / {text("Recordings")} / {text("Stage")}</div>
    <button onClick={() => setDomain(domain === "frac" ? "general" : "frac")}>Switch terminology</button>
  </>;
}

describe("Engineering domain presentation", () => {
  it("switches terminology and persists the browser preference", async () => {
    const user = userEvent.setup();
    const view = render(<DomainPresentationProvider><Preferences /></DomainPresentationProvider>);
    expect(screen.getByText("Projects / Recordings / Stage")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Switch terminology" }));
    expect(screen.getByText("Wells / Treatments / Treatment stage")).toBeVisible();
    expect(localStorage.getItem(DOMAIN_STORAGE_KEY)).toBe("frac");
    view.unmount();
    render(<DomainPresentationProvider><Preferences /></DomainPresentationProvider>);
    expect(screen.getByText("Wells / Treatments / Treatment stage")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Switch terminology" }));
    expect(screen.getByText("Projects / Recordings / Stage")).toBeVisible();
  });

  it.each([
    ["Event or stage", "Treatment event or stage"],
    ["Events and stages load with the recording.", "Treatment events and stages load with the treatment."],
    ["No events or stages were imported with this recording.", "No treatment events or stages were imported with this treatment."],
  ])("uses stage terminology for %s", (label, expected) => {
    localStorage.setItem(DOMAIN_STORAGE_KEY, "frac");
    function Label() {
      const { text } = useDomainPresentation();
      return <div>{text(label)}</div>;
    }
    render(<DomainPresentationProvider><Label /></DomainPresentationProvider>);
    expect(screen.getByText(expected)).toBeVisible();
  });

  it("creates a well using the unchanged project API and preserves the entered name", async () => {
    localStorage.setItem(DOMAIN_STORAGE_KEY, "frac");
    const create = vi.spyOn(projectApi, "createProject").mockResolvedValue({
      projectId: "well-1", projectName: "Recording Stage Project", rootPath: "/well-1", investigationCount: 0,
    });
    render(<DomainPresentationProvider>
      <CreateProjectDialog open onClose={vi.fn()} onCreated={vi.fn()} />
    </DomainPresentationProvider>);
    fireEvent.change(screen.getByRole("textbox", { name: "Well Name" }), { target: { value: "Recording Stage Project" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Well" }));
    await waitFor(() => expect(create).toHaveBeenCalledWith({ projectName: "Recording Stage Project" }));
  });
});
