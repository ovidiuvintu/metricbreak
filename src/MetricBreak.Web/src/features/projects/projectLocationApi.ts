import { apiRequest } from "../../shared/api/httpClient";

export interface ProjectLocation {
  folder: string;
  defaultFolder: string;
}

export const projectLocationApi = {
  get(): Promise<ProjectLocation> {
    return apiRequest<ProjectLocation>("/api/projects/location");
  },
  save(folder: string | null): Promise<ProjectLocation> {
    return apiRequest<ProjectLocation>("/api/projects/location", {
      method: "PUT",
      body: JSON.stringify({ folder }),
    });
  },
};
