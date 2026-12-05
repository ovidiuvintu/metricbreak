import { apiRequest } from "../../shared/api/httpClient";
export const recordingCatalogApi = {
    list() {
        return apiRequest("/api/recordings");
    },
    open(recordingId) {
        return apiRequest(`/api/recordings/${encodeURIComponent(recordingId)}/open`, { method: "POST" });
    },
};
