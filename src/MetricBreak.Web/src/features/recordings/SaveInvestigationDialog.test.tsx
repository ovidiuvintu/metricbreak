import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SaveInvestigationDialog } from "./SaveInvestigationDialog";

function props() {
  return {
    open: true,
    updating: false,
    busy: false,
    projects: [],
    projectId: "",
    newProjectDestination: "__new_project__",
    newProjectName: "",
    newProjectRoot: "",
    name: "",
    description: "",
    recordingName: "Pressure.csv",
    error: null,
    onProjectIdChange: vi.fn(),
    onNewProjectNameChange: vi.fn(),
    onNewProjectRootChange: vi.fn(),
    onNameChange: vi.fn(),
    onDescriptionChange: vi.fn(),
    onClose: vi.fn(),
    onSave: vi.fn(),
  };
}

describe("SaveInvestigationDialog", () => {
  it("preserves optional project selection, naming and save/cancel callbacks", async () => {
    const handlers = props();
    const user = userEvent.setup();
    render(<SaveInvestigationDialog {...handlers} />);
    expect(screen.getByPlaceholderText("Pressure")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Project name" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("combobox", { name: "Project" }));
    await user.click(screen.getByRole("option", { name: "New project…" }));
    expect(handlers.onProjectIdChange).toHaveBeenCalledWith("__new_project__");
    await user.type(screen.getByRole("textbox", { name: "Investigation name" }), "A");
    expect(handlers.onNameChange).toHaveBeenCalledWith("A");
    await user.type(screen.getByRole("textbox", { name: "Description (optional)" }), "B");
    expect(handlers.onDescriptionChange).toHaveBeenCalledWith("B");
    await user.click(screen.getByRole("button", { name: "Save as investigation" }));
    expect(handlers.onSave).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(handlers.onClose).toHaveBeenCalledOnce();
  });

  it("preserves new-project fields, error reporting and busy save state", async () => {
    const handlers = props();
    const user = userEvent.setup();
    const { rerender } = render(<SaveInvestigationDialog {...handlers} projectId="__new_project__" />);
    await user.type(screen.getByRole("textbox", { name: "Project name" }), "P");
    expect(handlers.onNewProjectNameChange).toHaveBeenCalledWith("P");
    await user.type(screen.getByRole("textbox", { name: "Root directory" }), "C");
    expect(handlers.onNewProjectRootChange).toHaveBeenCalledWith("C");
    rerender(<SaveInvestigationDialog {...handlers} projectId="__new_project__" updating busy error="Save failed" />);
    expect(screen.getByRole("heading", { name: "Save investigation" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Save failed");
    expect(screen.getByRole("textbox", { name: "Project name" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Root directory" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Saving..." })).toBeDisabled();
    expect(handlers.onSave).not.toHaveBeenCalled();
  });
});
