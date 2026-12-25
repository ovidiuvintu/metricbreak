
import { apiRequest } from "../../shared/api/httpClient";
import type { SessionState } from "./sessionTypes";
import type { AnomalyScanNoiseFilters, AnomalyScanResult, AnomalySensitivity, AnomalyType } from "./anomalyScanTypes";

export interface SeekResponse {
  session: SessionState;
}

export interface StepForwardResponse {
  advanced: boolean;
  session: SessionState;
}

export interface StepBackwardResponse {
  movedBackward: boolean;
  session: SessionState;
}

export interface ResetResponse {
  session: SessionState;
}

export interface PlaybackStartResponse {
  generation: number;
}

export interface BreakpointStopDetails {
  sequence: number;
  timestampNanoseconds: number;
  hits: {
    breakpointId: string;
    channelId: string;
    operator: string;
    threshold: number;
    observedText?: string | null;
  }[];
}

export interface PlaybackAdvanceResponse {
  samplesAdvanced: number;
  endOfRecording: boolean;
  hitBreakpoint: boolean;
  stop: BreakpointStopDetails | null;
  session: SessionState;
}

export const replayApi = {
  seek(
    sessionId: string,
    sequenceNumber: number,
  ): Promise<SeekResponse> {
    if (
      !Number.isSafeInteger(sequenceNumber) ||
      sequenceNumber < 0
    ) {
      throw new Error("Invalid sequence number.");
    }

    return apiRequest<SeekResponse>(
      `/api/sessions/${encodeURIComponent(sessionId)}/seek`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ sequenceNumber }),
      },
    );
  },

  stepForward(
    sessionId: string,
  ): Promise<StepForwardResponse> {
    return apiRequest<StepForwardResponse>(
      `/api/sessions/${encodeURIComponent(sessionId)}/step-forward`,
      { method: "POST" },
    );
  },

  stepBackward(
    sessionId: string,
  ): Promise<StepBackwardResponse> {
    return apiRequest<StepBackwardResponse>(
      `/api/sessions/${encodeURIComponent(sessionId)}/step-backward`,
      { method: "POST" },
    );
  },

  nextChange(sessionId: string, channelId: string): Promise<ChangeNavigationResponse> {
    return changeNavigationRequest(sessionId, channelId, "next-change");
  },

  previousChange(sessionId: string, channelId: string): Promise<ChangeNavigationResponse> {
    return changeNavigationRequest(sessionId, channelId, "previous-change");
  },

  reset(sessionId: string): Promise<ResetResponse> {
    return apiRequest<ResetResponse>(
      `/api/sessions/${encodeURIComponent(sessionId)}/reset`,
      { method: "POST" },
    );
  },

  startPlayback(sessionId: string): Promise<PlaybackStartResponse> {
    return apiRequest<PlaybackStartResponse>(
      `/api/sessions/${encodeURIComponent(sessionId)}/playback/start`,
      { method: "POST" },
    );
  },

  advancePlayback(sessionId: string, generation: number, maxSamples: number): Promise<PlaybackAdvanceResponse> {
    if (!Number.isSafeInteger(generation) || generation < 0) {
      throw new Error("Invalid playback generation.");
    }
    if (!Number.isSafeInteger(maxSamples) || maxSamples < 1 || maxSamples > 5000) {
      throw new Error("MaxSamples must be between 1 and 5000.");
    }
    return apiRequest<PlaybackAdvanceResponse>(
      `/api/sessions/${encodeURIComponent(sessionId)}/playback/advance`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ generation, maxSamples }),
      },
    );
  },

  pausePlayback(sessionId: string): Promise<SessionState> {
    return apiRequest<SessionState>(
      `/api/sessions/${encodeURIComponent(sessionId)}/playback/pause`,
      { method: "POST" },
    );
  },

  scanAnomalies(
    sessionId: string,
    sensitivity: AnomalySensitivity,
    maximumSuggestions = 1000,
    signal?: AbortSignal,
    anomalyType?: AnomalyType,
    channelId?: string,
    noiseFilters?: AnomalyScanNoiseFilters,
  ): Promise<AnomalyScanResult> {
    if (!Number.isInteger(maximumSuggestions) || maximumSuggestions < 1 || maximumSuggestions > 10_000) {
      throw new Error("Maximum suggestions must be between 1 and 10,000.");
    }
    return apiRequest<AnomalyScanResult>(
      `/api/sessions/${encodeURIComponent(sessionId)}/anomaly-scan`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sensitivity, maximumSuggestions, anomalyType, channelId, includeEpisodes: true,
          ...noiseFilters,
        }),
        signal,
      },
    );
  },

  stopPlayback(sessionId: string): Promise<SessionState> {
    return apiRequest<SessionState>(
      `/api/sessions/${encodeURIComponent(sessionId)}/playback/stop`,
      { method: "POST" },
    );
  },

  continue(sessionId: string): Promise<ContinueResponse> {
    return apiRequest<ContinueResponse>(
      `/api/sessions/${encodeURIComponent(sessionId)}/continue`,
      { method: "POST" },
    );
  },
};

export interface ContinueResponse {
  executed: boolean;
  hitBreakpoint: boolean;
  reachedEndOfRecording: boolean;
  stop: BreakpointStopDetails | null;
  session: SessionState;
}

export interface ChangeNavigationResponse {
  foundChange: boolean;
  session: SessionState;
}

function changeNavigationRequest(
  sessionId: string,
  channelId: string,
  direction: "next-change" | "previous-change",
): Promise<ChangeNavigationResponse> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(channelId)) {
    throw new Error("Invalid channel ID.");
  }
  return apiRequest<ChangeNavigationResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/${direction}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId }),
    },
  );
}
