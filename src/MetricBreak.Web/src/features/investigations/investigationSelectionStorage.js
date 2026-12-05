const STORAGE_KEY = "metricbreak-investigation-selection";
export function loadInvestigationSelection(recordingName) {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw)
            return null;
        const parsed = JSON.parse(raw);
        if (parsed.recordingName !== recordingName)
            return null;
        if (!parsed.investigationId)
            return null;
        return parsed;
    }
    catch {
        return null;
    }
}
export function saveInvestigationSelection(selection) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(selection));
    }
    catch {
        // Storage may be unavailable.
    }
}
