import { apiRequest } from "../../shared/api/httpClient";
import type { SampleRangeItem } from "./sampleTypes";
import type { CreateSessionResponse } from "./recordingTypes";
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

export interface RecordingCatalogItem {
  recordingId: string;
  name: string;
  sourceName: string;
  sourceContentHash: string;
  sourceSizeInBytes: number;
  sampleCount: number;
  importedAtUtc: string;
}

export const recordingCatalogApi = {
  list(): Promise<{ recordings: RecordingCatalogItem[] }> {
    return apiRequest<{ recordings: RecordingCatalogItem[] }>("/api/recordings");
  },

  open(recordingId: string): Promise<CreateSessionResponse> {
    return apiRequest<CreateSessionResponse>(
      `/api/recordings/${encodeURIComponent(recordingId)}/open`,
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
