
// Metadata values remain individual entries so conflicting source rows are not lost.
export interface RecordingMetadataValue {
  field: string;
  value: string;
  source: string;
}

export interface CreateSessionResponse {
  sessionId: string;
  recordingId: string;
  recordingName: string;
  sampleCount: number;
  status: string;
  warnings?: string[] | null;
  metadata?: RecordingMetadataValue[] | null;
}

export interface WellMatchCandidate {
  projectId: string;
  wellName: string;
  apiUwi: string | null;
  rootPath: string;
  matchesName: boolean;
  matchesApi: boolean;
}

export interface WellMatchResult {
  status: "Matched" | "ReviewRequired" | "Ambiguous" | "NoMatch" | "Unassigned" | "Unavailable";
  detectedWellName: string | null;
  normalizedApiUwi: string | null;
  suggestedWell: WellMatchCandidate | null;
  candidates: WellMatchCandidate[];
  issues: { code: string; message: string }[];
}
