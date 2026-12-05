const STORAGE_KEY = "metricbreak-last-investigation";
export function loadLastInvestigation() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw)
            return null;
        const parsed = JSON.parse(raw);
        if (!parsed.investigationId)
            return null;
        return {
            investigationId: parsed.investigationId,
            projectId: parsed.projectId ?? "",
            projectRootPath: parsed.projectRootPath ?? null,
        };
    }
    catch {
        return null;
    }
}
export function saveLastInvestigation(investigation) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(investigation));
    }
    catch {
        // Storage may be unavailable.
    }
}
export function clearLastInvestigation() {
    try {
        localStorage.removeItem(STORAGE_KEY);
    }
    catch {
        // Storage may be unavailable.
    }
}
