import { apiRequest } from "../../shared/api/httpClient";
export const analysisApi = {
    getWindow(sessionId, start, end, channelIds, cadenceNanoseconds) {
        const params = new URLSearchParams({
            start: String(start),
            end: String(end),
        });
        for (const channelId of channelIds ?? []) {
            params.append("channelId", channelId);
        }
        if (cadenceNanoseconds) {
            params.set("cadenceNanoseconds", cadenceNanoseconds);
        }
        return apiRequest(`/api/sessions/${sessionId}/analysis?${params.toString()}`);
    },
    getEvent(sessionId, sequence, lookbackSamples) {
        const params = new URLSearchParams({
            sequence: String(sequence),
            lookback: String(lookbackSamples),
        });
        return apiRequest(`/api/sessions/${sessionId}/analysis/event?${params.toString()}`);
    },
    compareRecording(sessionId, recordingId) {
        const params = new URLSearchParams({ recordingId });
        return apiRequest(`/api/sessions/${sessionId}/analysis/compare?${params.toString()}`);
    },
};
