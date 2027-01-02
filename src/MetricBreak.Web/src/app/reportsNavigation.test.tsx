import { ThemeProvider } from "@mui/material/styles";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DomainPresentationProvider } from "../presentation/DomainPresentationProvider";
import { DOMAIN_STORAGE_KEY } from "../presentation/domainPresentation";
import { createMetricBreakTheme } from "../theme/theme";
import { AppSidebar } from "./AppSidebar";
import { readAppUrlState, writeAppUrlState } from "./appNavigationUrl";

vi.mock("../workspace/WorkspaceProvider", () => ({
  useWorkspace: () => ({ activeProject: null, activateProject: vi.fn(), confirmProjectChange: vi.fn() }),
}));

afterEach(() => {
  localStorage.removeItem(DOMAIN_STORAGE_KEY);
  window.history.replaceState(null, "", "/");
});

it("makes Reports independently accessible from the well sidebar and preserves the section in the URL", () => {
  localStorage.setItem(DOMAIN_STORAGE_KEY, "frac");
  const onSelect = vi.fn();
  render(<ThemeProvider theme={createMetricBreakTheme("dark")}>
    <DomainPresentationProvider>
      <AppSidebar selected="reports" onSelect={onSelect} mobileOpen={false} onMobileClose={vi.fn()} />
    </DomainPresentationProvider>
  </ThemeProvider>);
  const investigations = screen.getByRole("button", { name: "Stage investigations" });
  const reports = screen.getByRole("button", { name: "Reports" });
  expect(investigations.compareDocumentPosition(reports) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(reports).toHaveClass("Mui-selected");
  fireEvent.click(reports);
  expect(onSelect).toHaveBeenCalledWith("reports");
  writeAppUrlState({ section: "reports", projectId: "well-a" });
  expect(readAppUrlState()).toEqual({ section: "reports", projectId: "well-a", investigationId: null });
});
