const STORAGE_KEY = "metricbreak-triage-session";
const SCHEMA_VERSION = 1;
export function loadTriageSessionState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw)
            return null;
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.schemaVersion !== SCHEMA_VERSION) {
            return null;
        }
        return {
            folderPath: typeof parsed.folderPath === "string" ? parsed.folderPath : "",
            rules: Array.isArray(parsed.rules) ? parsed.rules : [],
            filters: parsed.filters,
            sort: parsed.sort,
            lastScan: parsed.lastScan ?? null,
        };
    }
    catch {
        return null;
    }
}
export function saveTriageSessionState(state) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
            schemaVersion: SCHEMA_VERSION,
            ...state,
        }));
    }
    catch {
        // Storage may be unavailable.
    }
}
