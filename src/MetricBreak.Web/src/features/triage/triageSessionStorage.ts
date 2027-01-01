import type { TriageFilters, TriageSort } from "./triageReview";
import type { TriageVerdict } from "./triageVerdict";
import type { TriageRuleDraft } from "./triageRules";

const STORAGE_KEY = "metricbreak-triage-session";
const SCHEMA_VERSION = 1;

export interface TriageScanReference {
  manifestId: string | null;
  scannedAtUtc: string;
  rulesVersion: string | null;
  parserVersion: string | null;
  folderPath: string | null;
}

export interface TriageSessionState {
  folderPath: string;
  rules: TriageRuleDraft[];
  filters: TriageFilters;
  sort: TriageSort;
  lastScan: TriageScanReference | null;
  removedFilePaths: string[];
  rulesChangedSinceScan?: boolean;
  verdictFilter?: "all" | TriageVerdict;
  pageIndex?: number;
}

interface StoredTriageSessionState extends TriageSessionState {
  schemaVersion: number;
}

export function loadTriageSessionState(projectId?: string | null): TriageSessionState | null {
  try {
    const raw = localStorage.getItem(projectId ? `${STORAGE_KEY}:${projectId}` : STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as StoredTriageSessionState;
    if (!parsed || parsed.schemaVersion !== SCHEMA_VERSION) {
      return null;
    }

    return {
      folderPath: typeof parsed.folderPath === "string" ? parsed.folderPath : "",
      rules: Array.isArray(parsed.rules) ? parsed.rules : [],
      filters: parsed.filters,
      sort: parsed.sort,
      lastScan: parsed.lastScan ?? null,
      ...(parsed.verdictFilter === "all" || parsed.verdictFilter === "matched" ||
        parsed.verdictFilter === "not-evaluated" || parsed.verdictFilter === "no-match"
        ? { verdictFilter: parsed.verdictFilter } : {}),
      ...(typeof parsed.pageIndex === "number" && Number.isSafeInteger(parsed.pageIndex) && parsed.pageIndex >= 0
        ? { pageIndex: parsed.pageIndex } : {}),
      ...(typeof parsed.rulesChangedSinceScan === "boolean" ? { rulesChangedSinceScan: parsed.rulesChangedSinceScan } : {}),
      removedFilePaths: Array.isArray(parsed.removedFilePaths)
        ? parsed.removedFilePaths.filter((path): path is string => typeof path === "string")
        : [],
    };
  } catch {
    return null;
  }
}

export function saveTriageSessionState(state: TriageSessionState, projectId?: string | null): void {
  try {
    localStorage.setItem(
      projectId ? `${STORAGE_KEY}:${projectId}` : STORAGE_KEY,
      JSON.stringify({
        schemaVersion: SCHEMA_VERSION,
        ...state,
      } satisfies StoredTriageSessionState),
    );
  } catch {
    // Storage may be unavailable.
  }
}
