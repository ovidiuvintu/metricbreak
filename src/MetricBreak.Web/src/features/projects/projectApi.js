import { apiRequest } from "../../shared/api/httpClient";
export const projectApi = {
    getOpenProjects() {
        return apiRequest("/api/projects/open");
    },
    createProject(request) {
        return apiRequest("/api/projects", {
            method: "POST",
            body: JSON.stringify(request),
        });
    },
    openProject(request) {
        return apiRequest("/api/projects/open", {
            method: "POST",
            body: JSON.stringify(request),
        });
    },
    closeProject(projectId) {
        return apiRequest(`/api/projects/${encodeURIComponent(projectId)}/close`, { method: "POST" });
    },
};
