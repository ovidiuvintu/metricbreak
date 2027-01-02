import type { StatefulBreakpointOptions } from "../recordings/breakpointApi";
import { ApiError, apiRequest } from "../../shared/api/httpClient";
import { downloadReportFile, type ReportFile } from "../../shared/reportFile";
import type { CreateSessionResponse } from "../recordings/recordingTypes";

export interface TriageChannelSchema {
  name: string;
  unit: string | null;
  valueType: string;
}

export interface TriageChannel extends TriageChannelSchema {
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
  | "MaximumDuration"
  | "MissingRows"
  | "DuplicateTimestamps"
  | "FrozenChannel"
  | "FrozenRow";

export interface TriageRuleRequest {
  kind: TriageRuleKind;
  name?: string;
  channelName?: string;
  operator?: string;
  threshold?: number;
  value?: string;
  minimumSeconds?: number;
  sampleCount?: number;
  durationSeconds?: number;
  stateful?: StatefulBreakpointOptions;
  expectedUnit?: string;
  gate?: TriageRuleRequest;
}

export interface TriageRuleResult {
  ruleIndex: number;
  name?: string | null;
  summary: string;
  status: string;
  matchCount: number;
  firstSampleSequence: number | null;
  firstTimestamp: string | null;
  detail: string | null;
}

export interface TriagePreviewSeries {
  name: string;
  values: Array<number | null>;
  points?: Array<{ sequence: number; value: number | null; breakBefore?: boolean }> | null;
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
  isStale?: boolean;
  staleReason?: string | null;
  preview?: TriagePreviewSeries[] | null;
  auditReceiptId?: string | null;
}

export interface TriageScan {
  folderPath: string | null;
  scannedAtUtc: string;
  files: TriageFile[];
  truncated: boolean;
  omittedFileCount: number;
  manifestId: string | null;
  rulesVersion: string | null;
  parserVersion: string | null;
}

export interface TriageStaleFile {
  filePath: string;
  isStale: boolean;
  reason: string | null;
}

export interface TriageStaleReport {
  manifestId: string;
  scannedAtUtc: string;
  files: TriageStaleFile[];
}

export const triageApi = {
  getProjectRecordingChannels(projectId: string, recordingId: string, signal?: AbortSignal): Promise<TriageChannelSchema[]> {
    return apiRequest<TriageChannelSchema[]>(`/api/projects/${encodeURIComponent(projectId)}/recordings/${encodeURIComponent(recordingId)}/triage-channels`, { signal });
  },

  scanProjectRecording(projectId: string, recordingId: string, rules: TriageRuleRequest[], signal?: AbortSignal, auditBatchId?: string): Promise<TriageFile> {
    return apiRequest<TriageFile>(`/api/projects/${encodeURIComponent(projectId)}/recordings/${encodeURIComponent(recordingId)}/triage`, {
      method: "POST",
      body: JSON.stringify({ rules, auditBatchId }),
      signal,
    });
  },

  getWellAuditReport(projectId: string, batchId: string, receiptIds: string[], recordingIds: string[]): Promise<ReportFile> {
    return fetchWellReport(projectId, batchId, receiptIds, recordingIds);
  },

  async downloadWellAuditReport(projectId: string, batchId: string, receiptIds: string[], recordingIds: string[]): Promise<void> {
    downloadReportFile(await fetchWellReport(projectId, batchId, receiptIds, recordingIds));
  },

  getBatchAuditReport(manifestId: string): Promise<ReportFile> {
    return fetchBatchReport(manifestId);
  },

  async downloadBatchAuditReport(manifestId: string): Promise<void> {
    downloadReportFile(await fetchBatchReport(manifestId));
  },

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

  openUpload(
    manifestId: string,
    filePath: string,
    initialSequence: number | null,
  ): Promise<CreateSessionResponse> {
    return apiRequest<CreateSessionResponse>("/api/triage/uploads/open", {
      method: "POST",
      body: JSON.stringify({
        manifestId,
        filePath,
        initialSequence,
      }),
    });
  },

  checkStale(manifestId: string): Promise<TriageStaleReport> {
    return apiRequest<TriageStaleReport>("/api/triage/stale-check", {
      method: "POST",
      body: JSON.stringify({ manifestId }),
    });
  },

  getManifestScan(manifestId: string): Promise<TriageScan> {
    return apiRequest<TriageScan>(`/api/triage/manifests/${encodeURIComponent(manifestId)}`);
  },
};


function fetchWellReport(projectId: string, batchId: string, receiptIds: string[], recordingIds: string[]): Promise<ReportFile> {
  return fetchAuditFile(`/api/projects/${encodeURIComponent(projectId)}/triage/report.html`,
    "MetricBreak-well-qaqc-report.html", { method: "POST", body: JSON.stringify({ batchId, receiptIds, recordingIds }) });
}

function fetchBatchReport(manifestId: string): Promise<ReportFile> {
  return fetchAuditFile(`/api/triage/manifests/${encodeURIComponent(manifestId)}/report.html`, "MetricBreak-batch-qaqc-report.html");
}

async function fetchAuditFile(path: string, fileName: string, options?: RequestInit): Promise<ReportFile> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...options,
      headers: { "X-MetricBreak-Browser-Session": "1", ...(options?.body ? { "Content-Type": "application/json" } : {}) },
    });
  } catch {
    throw new ApiError(0, "NetworkError", "Cannot connect to the MetricBreak API.");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string; Error?: string; code?: string } | null;
    throw new ApiError(response.status, body?.code ?? "AuditExportFailed", body?.error ?? body?.Error ?? `Report export failed (${response.status}).`);
  }
  return { blob: await response.blob(), fileName };
}
