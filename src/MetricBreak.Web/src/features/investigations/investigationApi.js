import { apiRequest } from "../../shared/api/httpClient";
export const investigationApi = {
    listProjectInvestigations(projectId) {
        return apiRequest(`/api/projects/${encodeURIComponent(projectId)}/investigations`);
    },
    deleteWorkspaceInvestigation(investigationId) {
        return apiRequest(`/api/investigations/${encodeURIComponent(investigationId)}`, { method: "DELETE" });
    },
    deleteProjectInvestigation(investigationId, projectId) {
        const query = `?projectId=${encodeURIComponent(projectId)}`;
        return apiRequest(`/api/investigations/${encodeURIComponent(investigationId)}${query}`, { method: "DELETE" });
    },
    listWorkspaceInvestigations(recordingName) {
        const query = recordingName?.trim()
            ? `?recordingName=${encodeURIComponent(recordingName.trim())}`
            : "";
        return apiRequest(`/api/investigations${query}`);
    },
    exportSession(sessionId, request) {
        const projectId = request?.projectId?.trim();
        const query = projectId
            ? `?projectId=${encodeURIComponent(projectId)}`
            : "";
        return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/export${query}`, {
            method: "POST",
            body: JSON.stringify(request ?? {}),
        });
    },
    openInvestigation(investigationId, options) {
        const params = new URLSearchParams();
        if (options?.projectId?.trim()) {
            params.set("projectId", options.projectId.trim());
        }
        if (options?.closeSessionId?.trim()) {
            params.set("closeSessionId", options.closeSessionId.trim());
        }
        const query = params.size > 0 ? `?${params.toString()}` : "";
        return apiRequest(`/api/investigations/${encodeURIComponent(investigationId)}/open${query}`, { method: "POST" });
    },
    getInvestigation(investigationId, projectId) {
        const query = projectId?.trim()
            ? `?projectId=${encodeURIComponent(projectId.trim())}`
            : "";
        return apiRequest(`/api/investigations/${encodeURIComponent(investigationId)}${query}`);
    },
    listBookmarks(investigationId, projectId) {
        const query = projectId
            ? `?projectId=${encodeURIComponent(projectId)}`
            : "";
        return apiRequest(`/api/investigations/${encodeURIComponent(investigationId)}/bookmarks${query}`);
    },
    createBookmark(investigationId, request, projectId) {
        const query = projectId
            ? `?projectId=${encodeURIComponent(projectId)}`
            : "";
        return apiRequest(`/api/investigations/${encodeURIComponent(investigationId)}/bookmarks${query}`, {
            method: "POST",
            body: JSON.stringify(request),
        });
    },
    updateBookmark(investigationId, bookmarkId, request, projectId) {
        const query = projectId
            ? `?projectId=${encodeURIComponent(projectId)}`
            : "";
        return apiRequest(`/api/investigations/${encodeURIComponent(investigationId)}/bookmarks/${encodeURIComponent(bookmarkId)}${query}`, {
            method: "PUT",
            body: JSON.stringify(request),
        });
    },
    deleteBookmark(investigationId, bookmarkId, projectId) {
        const query = projectId
            ? `?projectId=${encodeURIComponent(projectId)}`
            : "";
        return apiRequest(`/api/investigations/${encodeURIComponent(investigationId)}/bookmarks/${encodeURIComponent(bookmarkId)}${query}`, { method: "DELETE" });
    },
};
