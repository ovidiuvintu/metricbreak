import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { AppSettingsPanel } from "./AppSettingsPanel";
import { productBuildInfo } from "./productBuildInfo";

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

  it("scrolls the header and settings content together", () => {
    render(<AppSettingsPanel themeMode="light" onToggleTheme={vi.fn()} tooltipsEnabled onToggleTooltips={vi.fn()} slidingWindow onSlidingWindowChange={vi.fn()} />);

    const scrollContainer = screen.getByRole("heading", { name: "Settings" }).parentElement?.parentElement;
    expect(scrollContainer).toHaveStyle({ overflowY: "auto" });
    expect(scrollContainer).toContainElement(screen.getByText("Application preferences and the project storage location."));
    expect(scrollContainer).toContainElement(screen.getByText("General"));
    expect(scrollContainer).toContainElement(screen.getByText("Danger zone"));
  });
});
