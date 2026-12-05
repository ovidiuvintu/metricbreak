import { apiRequest } from "../../shared/api/httpClient";
export const recordingTimelineApi = {
    getForSession(sessionId) {
        return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/timeline`);
    },
};
