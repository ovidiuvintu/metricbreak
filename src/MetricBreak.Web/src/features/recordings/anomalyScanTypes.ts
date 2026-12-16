export type AnomalySensitivity = "Conservative" | "Balanced" | "Sensitive";
export type AnomalyType = "Spike" | "Flatline" | "StepChange" | "Dropout";

export interface AnomalySuggestion {
  id: string;
  scope: "Channel" | "Recording";
  channelId: string | null;
  channelName: string | null;
  type: "Spike" | "Flatline" | "StepChange" | "Dropout" | string;
  startSequence: number;
  endSequence: number;
  triggerSequence: number;
  startTimestampNanoseconds: number;
  endTimestampNanoseconds: number;
  triggerTimestampNanoseconds: number;
  severityScore: number;
  confidence: number;
  summary: string;
  evidenceType: string;
  evidence: Record<string, unknown>;
  suggestedBreakpointType: string | null;
  suggestedBreakpoint: Record<string, unknown> | null;
}

export interface AnomalyScanResult {
  recordingId: string;
  algorithmVersion: string;
  sensitivity: AnomalySensitivity;
  samplesAnalyzed: number;
  numericChannelsAnalyzed: number;
  suggestions: AnomalySuggestion[];
  totalSuggestionCount: number;
  maximumSeverity: number | null;
  truncated: boolean;
  eligibleSuggestionCount: number;
  omittedSuggestionCount: number;
  countsByType: { type: AnomalyType; eligibleCount: number; returnedCount: number }[];
  recordingLevelSuggestionCount: number;
  returnedRecordingLevelSuggestionCount: number;
  detectedSuggestionCount: number;
  channelCountsByType: { type: AnomalyType; count: number }[];
  episodeGrouping?: AnomalyEpisodeGrouping;
}

export interface AnomalyEpisode {
  id: string;
  startSequence: number;
  endSequence: number;
  startTimestampNanoseconds: number;
  endTimestampNanoseconds: number;
  maximumSeverity: number;
  channels: { channelId: string; channelName: string }[];
  containsRecordingLevelFinding: boolean;
  findingCount: number;
  findings: AnomalySuggestion[];
}

export interface AnomalyEpisodeGrouping {
  policyVersion: string;
  processingLimit: number;
  eligibleFindingCount: number;
  processedFindingCount: number;
  processingOmittedFindingCount: number;
  totalEpisodeCount: number;
  returnedEpisodeCount: number;
  displayOmittedEpisodeCount: number;
  returnedFindingCount: number;
  displayOmittedFindingCount: number;
  episodes: AnomalyEpisode[];
}
