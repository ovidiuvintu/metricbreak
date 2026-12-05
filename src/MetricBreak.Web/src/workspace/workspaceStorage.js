const STORAGE_KEY = "metricbreak-workspace-context";
export function loadWorkspaceContext() {
    try {
        const raw = sessionStorage.getItem(STORAGE_KEY);
        if (!raw)
            return null;
        return JSON.parse(raw);
    }
    catch {
        return null;
    }
}
export function saveWorkspaceContext(state) {
    try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
    catch {
        // Storage may be unavailable.
    }
}
