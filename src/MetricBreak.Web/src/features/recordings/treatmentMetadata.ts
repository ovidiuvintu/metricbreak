export interface TreatmentMetadataDraft {
  fileName: string;
  included: boolean;
  treatmentName: string;
  stageNumber: string;
  wellName: string;
  apiUwi: string;
  detectionSource: string;
  wellConflictConfirmed: boolean;
  detectedWellName: string;
  detectedApiUwi: string;
  overrideReason: string;
}

function parseFilename(fileName: string) {
  const raw = fileName.replace(/\.csv$/i, "").trim();
  const base = raw.replace(/[_-]+/g, " ").trim();
  const stage = raw.match(/\b(?:stage|treatment)\s*[-#:.]?\s*(\d+)\b/i)?.[1] ?? "";
  const apiUwi = raw.match(/\b(?:api|uwi)\s*[-#:.]?\s*([A-Za-z0-9.-]+)\b/i)?.[1] ?? "";
  const detectedWell = raw.match(/\bwell\s*[-#:.]?\s*([A-Za-z0-9]+(?:[ _-][A-Za-z0-9]+)*)/i)?.[1] ?? "";
  return {
    treatmentName: stage ? `Stage ${stage}` : base,
    stageNumber: stage,
    apiUwi,
    detectedWell,
  };
}

export function createTreatmentMetadata(fileName: string, activeWellName: string): TreatmentMetadataDraft {
  const detected = parseFilename(fileName);
  const detectedWell = detected.detectedWell;
  return {
    fileName,
    included: true,
    treatmentName: detected.treatmentName,
    stageNumber: detected.stageNumber,
    wellName: detectedWell || activeWellName,
    apiUwi: detected.apiUwi,
    detectionSource: detected.treatmentName || detected.stageNumber || detected.apiUwi
      ? "Filename"
      : "Manual",
    wellConflictConfirmed: false,
    detectedWellName: detectedWell,
    detectedApiUwi: detected.apiUwi,
    overrideReason: "",
  };
}

export function updateTreatmentMetadata(
  rows: TreatmentMetadataDraft[],
  fileName: string,
  patch: Partial<TreatmentMetadataDraft>,
): TreatmentMetadataDraft[] {
  return rows.map(row => row.fileName === fileName ? { ...row, ...patch, ...((patch.wellName !== undefined || patch.apiUwi !== undefined) ? { wellConflictConfirmed: false, overrideReason: "" } : {}) } : row);
}

export function identityConflict(row: TreatmentMetadataDraft, name: string, api: string | null): boolean {
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  const digits = (s: string) => s.replace(/[-\s]/g, "");
  return [row.wellName, row.detectedWellName].some(value => !!value.trim() && norm(value) !== norm(name)) ||
    (!!api && [row.apiUwi, row.detectedApiUwi].some(value => !!value.trim() && digits(value) !== digits(api)));
}
export function identityReady(row: TreatmentMetadataDraft, name: string, api: string | null): boolean {
  return (!api || !row.apiUwi.trim() || /^[0-9]{10,14}$/.test(row.apiUwi.replace(/[-\s]/g, ""))) &&
    (!identityConflict(row, name, api) || (row.wellConflictConfirmed && !!row.overrideReason.trim()));
}
