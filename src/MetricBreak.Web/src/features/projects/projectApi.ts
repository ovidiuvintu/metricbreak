
import { apiRequest } from "../../shared/api/httpClient";
import type {
    CreateProjectRequest,
    OpenProjectRequest,
    ProjectSummary,
    ProjectDeletionResult,
} from "./projectTypes";

export const projectApi = {
    getOpenProjects(): Promise<ProjectSummary[]> {
        return apiRequest<ProjectSummary[]>("/api/projects/open");
    },

    getAvailableProjects(): Promise<ProjectSummary[]> {
        return apiRequest<ProjectSummary[]>("/api/projects/available");
    },

    createProject(request: CreateProjectRequest): Promise<ProjectSummary> {
        return apiRequest<ProjectSummary>("/api/projects", {
            method: "POST",
            body: JSON.stringify(request),
        });
    },

    openProject(request: OpenProjectRequest): Promise<ProjectSummary> {
        return apiRequest<ProjectSummary>("/api/projects/open", {
            method: "POST",
            body: JSON.stringify(request),
        });
    },

    deleteProject(project: ProjectSummary, confirmation: string): Promise<ProjectDeletionResult> {
        return apiRequest<ProjectDeletionResult>(
            `/api/projects/${encodeURIComponent(project.projectId)}/delete`,
            { method: "POST", body: JSON.stringify({ confirmation, rootPath: project.rootPath }) },
        );
    },
    activateProject(projectId: string): Promise<void> {
        return apiRequest<void>(`/api/projects/${encodeURIComponent(projectId)}/activate`, { method: "POST" });
    },
    closeProject(projectId: string): Promise<void> {
        return apiRequest<void>(
            `/api/projects/${encodeURIComponent(projectId)}/close`,
            { method: "POST" },
        );
    },
};
