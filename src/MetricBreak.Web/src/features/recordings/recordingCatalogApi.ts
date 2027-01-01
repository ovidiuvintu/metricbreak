import { apiRequest } from "../../shared/api/httpClient";
import type { SampleRangeItem } from "./sampleTypes";
import type { CreateSessionResponse, RecordingMetadataValue, WellMatchResult } from "./recordingTypes";
import type { CalculatedChannel } from "./calculatedChannels";
import type { RecordingTimeline } from "./recordingTimelineTypes";

export interface RecordingSampleChannel {
  channelId: string;
  name: string;
  unit: string | null;
  calculation?: CalculatedChannel | null;
}

export interface RecordingSampleWindow {
  recordingId: string;
  start: number;
  count: number;
  totalSamples: number;
  channels: RecordingSampleChannel[];
  samples: SampleRangeItem[];
}

export interface TreatmentMetadataRecord {
  treatmentName: string;
  stageNumber: string | null;
  wellName: string | null;
  apiUwi: string | null;
  detectionSource: string;
  wellConflictConfirmed: boolean;
  sourceContentHash: string;
  sourceSizeInBytes: number;
  confirmedAtUtc: string;
  detectedWellName?: string | null;
  detectedApiUwi?: string | null;
  overrideReason?: string | null;
  identityStatus?: "Verified" | "PartiallyVerified" | "Unverified" | "Conflict" | "Overridden" | null;
}

export interface RecordingCatalogItem {
  recordingId: string;
  name: string;
  sourceName: string;
  sourceContentHash: string;
  sourceSizeInBytes: number;
  sampleCount: number;
  importedAtUtc: string;
  treatmentMetadata?: TreatmentMetadataRecord | null;
  metadata?: RecordingMetadataValue[] | null;
}

export interface WellAssignmentDestination {
  projectId: string;
  wellName: string;
  apiUwi: string | null;
  rootPath: string;
}

export const recordingCatalogApi = {
  // A lightweight check, without loading or changing the recording catalog.
  async checkConnection(): Promise<void> {
    await apiRequest<unknown>("/api/about", { cache: "no-store", signal: AbortSignal.timeout(4000) });
  },

  list(projectId?: string | null): Promise<{ recordings: RecordingCatalogItem[] }> {
    return apiRequest<{ recordings: RecordingCatalogItem[] }>(projectId ? `/api/projects/${encodeURIComponent(projectId)}/recordings` : "/api/recordings");
  },

  listUnassigned(): Promise<{ recordings: RecordingCatalogItem[] }> {
    return apiRequest<{ recordings: RecordingCatalogItem[] }>("/api/recordings/unassigned");
  },

  listWellDestinations(): Promise<WellAssignmentDestination[]> {
    return apiRequest<WellAssignmentDestination[]>("/api/recordings/well-destinations");
  },

  createWellFromRecording(recordingId: string, review: { wellName: string; apiUwi: string | null; confirmed: boolean }): Promise<WellAssignmentDestination> {
    return apiRequest<WellAssignmentDestination>(`/api/recordings/${encodeURIComponent(recordingId)}/create-well`, {
      method: "POST", body: JSON.stringify(review),
    });
  },

  listRelatedUnassigned(projectId: string): Promise<{ recordings: RecordingCatalogItem[] }> {
    return apiRequest<{ recordings: RecordingCatalogItem[] }>(`/api/recordings/well-destinations/${encodeURIComponent(projectId)}/related`);
  },

  assignUnassigned(recordingId: string, projectId: string, labels?: {
    treatmentName: string; stageNumber: string | null; expectedWellName?: string; expectedApiUwi?: string | null;
  }): Promise<void> {
    return apiRequest<void>(`/api/recordings/${encodeURIComponent(recordingId)}/assign/${encodeURIComponent(projectId)}`, {
      method: "POST", ...(labels ? { body: JSON.stringify(labels) } : {}),
    });
  },

  matchWell(recordingId: string): Promise<WellMatchResult> {
    return apiRequest<WellMatchResult>(`/api/recordings/${encodeURIComponent(recordingId)}/well-match`);
  },

  attach(projectId: string, recordingId: string): Promise<void> {
    return apiRequest<void>(`/api/projects/${encodeURIComponent(projectId)}/recordings/${encodeURIComponent(recordingId)}`, { method: "POST" });
  },

  registerTreatment(projectId: string, recordingId: string, metadata: Omit<TreatmentMetadataRecord,
    "sourceContentHash" | "sourceSizeInBytes" | "confirmedAtUtc" | "identityStatus">): Promise<void> {
    return apiRequest<void>(`/api/projects/${encodeURIComponent(projectId)}/recordings/${encodeURIComponent(recordingId)}/treatment`, {
      method: "POST", body: JSON.stringify(metadata),
    });
  },

  updateMetadata(projectId: string, recordingId: string, metadata: {
    treatmentName: string;
    stageNumber: string | null;
    wellName: string | null;
    apiUwi: string | null;
    detectionSource: string;
    wellConflictConfirmed: boolean;
    overrideReason?: string | null;
    sourceContentHash: string;
    sourceSizeInBytes: number;
  }): Promise<void> {
    return apiRequest<void>(`/api/projects/${encodeURIComponent(projectId)}/recordings/${encodeURIComponent(recordingId)}/metadata`, {
      method: "PUT", body: JSON.stringify(metadata),
    });
  },

  open(recordingId: string, projectId?: string | null): Promise<CreateSessionResponse> {
    return apiRequest<CreateSessionResponse>(
      projectId ? `/api/projects/${encodeURIComponent(projectId)}/recordings/${encodeURIComponent(recordingId)}/open` : `/api/recordings/${encodeURIComponent(recordingId)}/open`,
      { method: "POST" },
    );
  },

  getTimeline(recordingId: string): Promise<RecordingTimeline> {
    return apiRequest<RecordingTimeline>(
      `/api/recordings/${encodeURIComponent(recordingId)}/timeline`,
    );
  },

  getSamples(
    recordingId: string,
    start: number,
    count: number,
  ): Promise<RecordingSampleWindow> {
    return apiRequest<RecordingSampleWindow>(
      `/api/recordings/${encodeURIComponent(recordingId)}/samples?start=${start}&count=${count}`,
    );
  },
};
