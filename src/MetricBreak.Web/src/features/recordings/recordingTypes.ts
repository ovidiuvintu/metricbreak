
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
