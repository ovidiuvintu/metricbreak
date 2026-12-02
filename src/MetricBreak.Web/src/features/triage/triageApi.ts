import { apiRequest } from "../../shared/api/httpClient";

export interface TriageChannel {
  name: string;
  unit: string | null;
  valueType: string;
  missingCount: number;
}

export interface TriageTimestampQuality {
  cadenceSource: string | null;
  cadenceNanoseconds: number | null;
  duplicateGroupCount: number;
  gapCount: number;
  missingTimestampCount: number | null;
  intervalMinimumNanoseconds: number | null;
  intervalMaximumNanoseconds: number | null;
}

export interface TriageMissingData {
  missingValueCount: number;
  channelsWithMissingValues: number;
}

export type TriageRuleKind =
  | "Condition"
  | "MissingData"
  | "RequiredChannel"
  | "AbsentChannel"
  | "MinimumSamples"
  | "MaximumSamples"
  | "MinimumDuration"
  | "MaximumDuration";

export interface TriageRuleRequest {
  kind: TriageRuleKind;
  channelName?: string;
  operator?: string;
  threshold?: number;
  value?: string;
  minimumSeconds?: number;
  sampleCount?: number;
  durationSeconds?: number;
}

export interface TriageRuleResult {
  ruleIndex: number;
  summary: string;
  status: string;
  matchCount: number;
  firstSampleSequence: number | null;
  firstTimestamp: string | null;
  detail: string | null;
}

export interface TriageFile {
  fileName: string;
  filePath: string;
  sizeInBytes: number;
  lastWriteTimeUtc: string | null;
  status: string;
  error: string | null;
  sampleCount: number | null;
  startTimestampNanoseconds: number | null;
  endTimestampNanoseconds: number | null;
  timestampStart: string | null;
  timestampEnd: string | null;
  timestampOrigin: string | null;
  channels: TriageChannel[];
  timestampQuality: TriageTimestampQuality | null;
  missingData: TriageMissingData | null;
  importIssues: string[];
  ruleResults: TriageRuleResult[] | null;
  matchedRuleCount: number | null;
  firstRuleSampleSequence: number | null;
  firstRuleTimestamp: string | null;
}

export interface TriageScan {
  folderPath: string | null;
  scannedAtUtc: string;
  files: TriageFile[];
  truncated: boolean;
  omittedFileCount: number;
}

export const triageApi = {
  scanFolder(folderPath: string, rules: TriageRuleRequest[]): Promise<TriageScan> {
    return apiRequest<TriageScan>("/api/triage/scans", {
      method: "POST",
      body: JSON.stringify({ folderPath, rules }),
    });
  },

  scanFiles(files: FormData): Promise<TriageScan> {
    return apiRequest<TriageScan>("/api/triage/scans/files", {
      method: "POST",
      body: files,
    });
  },
};
