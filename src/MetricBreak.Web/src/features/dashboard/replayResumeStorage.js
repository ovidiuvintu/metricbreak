const STORAGE_PREFIX = "metricbreak-replay-resume:";
export function getResumeSequence(recordingId) {
    try {
        const raw = localStorage.getItem(`${STORAGE_PREFIX}${recordingId}`);
        if (raw === null)
            return null;
        const parsed = Number.parseInt(raw, 10);
        return Number.isFinite(parsed) ? parsed : null;
    }
    catch {
        return null;
    }
}
export function saveResumeSequence(recordingId, sequence) {
    try {
        localStorage.setItem(`${STORAGE_PREFIX}${recordingId}`, String(sequence));
    }
    catch {
        // Storage may be unavailable.
    }
}
