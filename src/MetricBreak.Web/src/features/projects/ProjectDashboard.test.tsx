import { ThemeProvider } from "@mui/material/styles";
import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DomainPresentationProvider } from "../../presentation/DomainPresentationProvider";
import { DOMAIN_STORAGE_KEY } from "../../presentation/domainPresentation";
import { createMetricBreakTheme } from "../../theme/theme";
import { projectApi } from "./projectApi";
import { ProjectDashboard } from "./ProjectDashboard";

const wells = vi.hoisted(() => [
  { projectId: "one", projectName: "Falcon 61H", rootPath: "/wells/falcon", recordingCount: 18, investigationCount: 0 },
  { projectId: "two", projectName: "Osprey 72H", rootPath: "/wells/osprey", recordingCount: 2, investigationCount: 1 },
]);

vi.mock("./projectApi", () => ({
  projectApi: { getOpenProjects: vi.fn(), getAvailableProjects: vi.fn() },
}));
vi.mock("../../workspace/WorkspaceProvider", () => ({
  useWorkspace: () => ({ activeProject: wells[0], projectListRevision: 0 }),
}));

afterEach(() => localStorage.removeItem(DOMAIN_STORAGE_KEY));

it.each(["dark", "light"] as const)("highlights only the active well status in the %s theme", async (mode) => {
  localStorage.setItem(DOMAIN_STORAGE_KEY, "frac");
  vi.mocked(projectApi.getOpenProjects).mockResolvedValue([wells[0]]);
  vi.mocked(projectApi.getAvailableProjects).mockResolvedValue(wells);

  const theme = createMetricBreakTheme(mode);
  render(
    <ThemeProvider theme={theme}>
      <DomainPresentationProvider>
        <ProjectDashboard />
      </DomainPresentationProvider>
    </ThemeProvider>,
  );

  const status = await screen.findByText("Active well", { exact: true });
  expect(status).toHaveStyle({ color: theme.palette.success.main });
  expect(status.parentElement).toHaveTextContent("Treatments: 18 · Investigations: 0 · Active well");
  expect(status.parentElement).not.toHaveStyle({ color: theme.palette.success.main });
  expect(screen.getAllByText("Active well", { exact: true })).toHaveLength(1);
  expect(screen.getByText("Treatments: 2 · Investigations: 1", { exact: true })).toBeVisible();
});
