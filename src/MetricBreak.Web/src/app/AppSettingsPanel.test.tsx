import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { AppSettingsPanel } from "./AppSettingsPanel";

describe("AppSettingsPanel", () => {
  it("toggles the theme and saves the triage pin preference", async () => {
    const user = userEvent.setup();
    localStorage.clear();
    let toggled = 0;
    render(
      <AppSettingsPanel
        themeMode="light"
        onToggleTheme={() => { toggled += 1; }}
        slidingWindow
        onSlidingWindowChange={() => {}}
      />,
    );

    await user.click(screen.getByRole("switch", { name: "Dark mode" }));
    expect(toggled).toBe(1);

    await user.click(screen.getByRole("switch", { name: "Pin the rules panel beside the charts" }));
    expect(localStorage.getItem("metricbreak-triage-rules-pinned")).toBe("true");
    expect(screen.getByText("Danger zone")).toBeInTheDocument();
  });
});
