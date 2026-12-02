
export interface CreateSessionResponse {
  sessionId: string;
  recordingId: string;
  recordingName: string;
  sampleCount: number;
  status: string;
  warnings?: string[] | null;
}
