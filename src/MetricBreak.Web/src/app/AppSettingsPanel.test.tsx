import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { AppSettingsPanel } from "./AppSettingsPanel";
import { productBuildInfo } from "./productBuildInfo";
import { DomainPresentationProvider } from "../presentation/DomainPresentationProvider";

vi.mock("../features/projects/projectLocationApi", () => ({
  projectLocationApi: { get: vi.fn().mockResolvedValue({ folder: "C:\\workspace", defaultFolder: "C:\\workspace" }) },
}));

describe("AppSettingsPanel", () => {
  it("toggles the theme and saves the triage pin preference", async () => {
    const user = userEvent.setup();
    localStorage.clear();
    let toggled = 0;
    render(
      <AppSettingsPanel
        themeMode="light"
        onToggleTheme={() => { toggled += 1; }}
        tooltipsEnabled
        onToggleTooltips={vi.fn()}
        slidingWindow
        onSlidingWindowChange={() => {}}
      />,
    );

    await user.click(screen.getByRole("switch", { name: "Dark mode" }));
    expect(toggled).toBe(1);

    await user.click(screen.getByRole("switch", { name: "Open the rules drawer by default" }));
    expect(localStorage.getItem("metricbreak-triage-rules-pinned")).toBe("true");
    expect(screen.getByText("Danger zone")).toBeInTheDocument();
    expect(screen.getByText("About")).toBeInTheDocument();
    expect(screen.getByText(`MetricBreak v${productBuildInfo.version}`)).toBeInTheDocument();
    expect(screen.getByText(`Build: ${productBuildInfo.buildIdentifier}`)).toBeInTheDocument();
  });

  it.each(["general", "frac"] as const)("keeps the %s settings header outside the scrollable content", async (domain) => {
    localStorage.setItem("metricbreak-engineering-domain", domain);
    try {
      render(
        <DomainPresentationProvider>
          <AppSettingsPanel themeMode="light" onToggleTheme={vi.fn()} tooltipsEnabled onToggleTooltips={vi.fn()} slidingWindow onSlidingWindowChange={vi.fn()} />
        </DomainPresentationProvider>,
      );

      const content = screen.getByRole("region", { name: "Settings content" });
      const title = screen.getByRole("heading", { name: "Settings" });
      const description = screen.getByText(
        `Application preferences and the ${domain === "frac" ? "well" : "project"} storage location.`,
      );
      expect(content).toHaveStyle({ overflowY: "auto" });
      expect(content).not.toContainElement(title);
      expect(content).not.toContainElement(description);
      expect(content.parentElement).toHaveStyle({ overflow: "hidden" });
      expect(within(content).getByText("General")).toBeVisible();
      expect(within(content).getByText("About")).toBeVisible();
      expect(within(content).getByText("Danger zone")).toBeVisible();
      expect(await within(content).findByDisplayValue("C:\\workspace")).toBeVisible();
    } finally {
      localStorage.removeItem("metricbreak-engineering-domain");
    }
  });
});
