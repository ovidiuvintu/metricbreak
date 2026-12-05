import { fileKey } from "./triageReview";
const STORAGE_PREFIX = "metricbreak-triage-reviews:";
const SCHEMA_VERSION = 1;
export function loadTriageReviews(scan) {
    const key = storageKey(scan);
    if (!key)
        return {};
    try {
        const raw = localStorage.getItem(key);
        if (!raw)
            return {};
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.schemaVersion !== SCHEMA_VERSION || typeof parsed.reviews !== "object") {
            return {};
        }
        const allowed = new Set(scan.files.map((file) => fileKey(file)));
        const filtered = {};
        for (const [reviewKey, review] of Object.entries(parsed.reviews)) {
            if (allowed.has(reviewKey)) {
                filtered[reviewKey] = review;
            }
        }
        return filtered;
    }
    catch {
        return {};
    }
}
export function saveTriageReviews(scan, reviews) {
    const key = storageKey(scan);
    if (!key)
        return;
    const allowed = new Set(scan.files.map((file) => fileKey(file)));
    const filtered = {};
    for (const [reviewKey, review] of Object.entries(reviews)) {
        if (allowed.has(reviewKey)) {
            filtered[reviewKey] = review;
        }
    }
    try {
        localStorage.setItem(key, JSON.stringify({
            schemaVersion: SCHEMA_VERSION,
            scan: {
                manifestId: scan.manifestId,
                folderPath: scan.folderPath,
                scannedAtUtc: scan.scannedAtUtc,
                rulesVersion: scan.rulesVersion,
                parserVersion: scan.parserVersion,
            },
            reviews: filtered,
        }));
    }
    catch {
        // Storage may be unavailable.
    }
}
function storageKey(scan) {
    if (scan.manifestId) {
        return `${STORAGE_PREFIX}${scan.manifestId}`;
    }
    if (scan.folderPath) {
        return `${STORAGE_PREFIX}folder:${scan.folderPath.toLowerCase()}`;
    }
    return null;
}
