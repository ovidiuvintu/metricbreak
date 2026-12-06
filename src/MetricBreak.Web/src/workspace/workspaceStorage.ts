import type { WorkspaceContextState } from "./workspaceTypes";

const STORAGE_KEY = "metricbreak-workspace-context";

export function loadWorkspaceContext(): WorkspaceContextState | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as WorkspaceContextState;
  } catch {
    return null;
  }
}

export function saveWorkspaceContext(state: WorkspaceContextState): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage may be unavailable.
  }
}
export function clearWorkspaceBrowserData(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage may be unavailable.
  }

  try {
    localStorage.removeItem("metricbreak-last-investigation");
    localStorage.removeItem("metricbreak-investigation-selection");
    localStorage.removeItem("metricbreak-triage-session");
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index);
      if (key?.startsWith("metricbreak-replay-resume:") || key?.startsWith("metricbreak-triage-reviews:"))
        localStorage.removeItem(key);
    }
  } catch {
    // Storage may be unavailable.
  }
}
