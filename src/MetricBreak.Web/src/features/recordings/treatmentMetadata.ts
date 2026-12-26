export interface TreatmentMetadataDraft {
  fileName: string;
  included: boolean;
  treatmentName: string;
  stageNumber: string;
  wellName: string;
  apiUwi: string;
  detectionSource: string;
  wellConflictConfirmed: boolean;
}

export async function sourceChecksum(file: File): Promise<string> {
  if (!crypto.subtle) throw new Error("SHA-256 source checksums are unavailable in this browser.");
  const bytes = typeof file.arrayBuffer === "function"
    ? await file.arrayBuffer()
    : new TextEncoder().encode(`${file.name}:${file.size}`).buffer;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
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
    wellConflictConfirmed: !detectedWell || detectedWell === activeWellName,
  };
}

export function updateTreatmentMetadata(
  rows: TreatmentMetadataDraft[],
  fileName: string,
  patch: Partial<TreatmentMetadataDraft>,
): TreatmentMetadataDraft[] {
  return rows.map(row => row.fileName === fileName ? { ...row, ...patch } : row);
}
