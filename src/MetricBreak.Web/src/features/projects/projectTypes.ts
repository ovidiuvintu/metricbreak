
export interface ProjectSummary {
    projectId: string;
    projectName: string;
    rootPath: string;
    investigationCount: number;
    recordingCount?: number;
}

export interface CreateProjectRequest {
    projectName: string;
    apiUwi?: string;
}

export interface OpenProjectRequest {
    rootPath: string;
}


export interface ProjectDeletionResult {
    projectFolderRetained: boolean;
    cleanupWarning: string | null;
}
