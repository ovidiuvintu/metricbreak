import { ApiError, apiRequest } from "../../shared/api/httpClient";
export function isCsvFile(file) {
    const csvName = file.name.toLowerCase().endsWith(".csv");
    const csvType = file.type === "text/csv" || file.type === "application/vnd.ms-excel";
    return csvName || csvType;
}
export const TIMESTAMP_FORMATS = [
    { value: "Iso8601", label: "ISO-8601" },
    { value: "UnixEpochSeconds", label: "Unix epoch seconds" },
    { value: "UnixEpochMilliseconds", label: "Unix epoch milliseconds" },
    { value: "UnixEpochMicroseconds", label: "Unix epoch microseconds" },
    { value: "UnixEpochNanoseconds", label: "Unix epoch nanoseconds" },
    { value: "RelativeElapsedSeconds", label: "Relative elapsed seconds" },
];
async function postCsv(path, file, mapping) {
    const formData = new FormData();
    formData.append("file", file);
    if (mapping) {
        formData.append("timestampColumn", String(mapping.columnIndex));
        formData.append("timestampFormat", mapping.format);
    }
    try {
        return await fetch(path, { method: "POST", body: formData });
    }
    catch {
        throw new ApiError(0, "NetworkError", "Cannot connect to the MetricBreak API.");
    }
}
async function readError(response, fallback) {
    const body = await response.json().catch(() => null);
    const error = body !== null && typeof body === "object"
        ? body
        : {};
    return typeof error.error === "string"
        ? error.error
        : typeof error.message === "string"
            ? error.message
            : fallback;
}
export const recordingApi = {
    /**
     * Imports a CSV recording and creates a replay session.
     *
     * POST /api/sessions
     */
    async importCsv(file, mapping) {
        const response = await postCsv("/api/sessions", file, mapping);
        if (!response.ok) {
            throw new ApiError(response.status, "ImportFailed", await readError(response, `CSV import failed (${response.status}).`));
        }
        return (await response.json());
    },
    async previewTimestamp(file, mapping) {
        const response = await postCsv("/api/sessions/timestamp-preview", file, mapping);
        if (!response.ok) {
            throw new ApiError(response.status, "PreviewFailed", await readError(response, `Timestamp preview failed (${response.status}).`));
        }
        return (await response.json());
    },
    getSamples(sessionId, start, count) {
        if (!Number.isSafeInteger(start) ||
            start < 0 ||
            !Number.isInteger(count) ||
            count < 1 ||
            count > 5000) {
            throw new Error("Invalid sample range.");
        }
        return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/samples` +
            `?start=${start}&count=${count}`);
    },
    /**
     * Retrieves the current state of an existing replay session.
     *
     * GET /api/sessions/{sessionId}
     */
    getSession(sessionId) {
        return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}`);
    },
    getChannels(sessionId) {
        return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/channels`);
    },
    closeSession(sessionId) {
        return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" });
    },
};
