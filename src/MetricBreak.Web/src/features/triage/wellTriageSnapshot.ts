import type { RecordingCatalogItem } from "../recordings/recordingCatalogApi";
import type { TriageFile } from "./triageApi";
import type { TriageRuleDraft } from "./triageRules";
import type { ConfirmedRuleChannel } from "./wellRuleChannelMapping";

export interface WellRow {
  recordingId: string;
  file?: TriageFile;
  error?: string;
}

export interface WellTriageCache {
  projectId: string;
  catalogKey: string;
  rows: WellRow[];
  rules: TriageRuleDraft[];
  scannedAt: string;
  channelMappings?: ConfirmedRuleChannel[];
  auditBatchId?: string;
  // Draft edits remain separate from the rules captured in the audit receipts.
  draftRules?: TriageRuleDraft[];
  draftChannelMappings?: ConfirmedRuleChannel[];
}

export function catalogKey(recordings: RecordingCatalogItem[]) {
  return JSON.stringify(recordings.map(r => [r.recordingId, r.sourceContentHash, r.sourceSizeInBytes]).sort());
}

export function scanKey(rules: TriageRuleDraft[], channelMappings: ConfirmedRuleChannel[]) {
  return JSON.stringify({ rules, channelMappings });
}

export function ordered(recordings: RecordingCatalogItem[]) {
  return [...recordings].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })
    || a.recordingId.localeCompare(b.recordingId));
}
