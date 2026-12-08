import { afterEach, describe, expect, it } from "vitest";
import { clearWorkspaceBrowserData } from "./workspaceStorage";

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("clearWorkspaceBrowserData", () => {
  it("removes all MetricBreak browser state while preserving unrelated origin data", () => {
    localStorage.setItem("metricbreak-theme", "dark");
    localStorage.setItem("metricbreak-triage-rules-pinned", "true");
    localStorage.setItem("unrelated-app-preference", "keep");
    sessionStorage.setItem("metricbreak-workspace-context", "{}");
    sessionStorage.setItem("unrelated-session", "keep");

    clearWorkspaceBrowserData();

    expect(localStorage.getItem("metricbreak-theme")).toBeNull();
    expect(localStorage.getItem("metricbreak-triage-rules-pinned")).toBeNull();
    expect(localStorage.getItem("unrelated-app-preference")).toBe("keep");
    expect(sessionStorage.getItem("metricbreak-workspace-context")).toBeNull();
    expect(sessionStorage.getItem("unrelated-session")).toBe("keep");
  });
});
