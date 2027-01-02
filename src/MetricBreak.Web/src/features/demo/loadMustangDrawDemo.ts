import { projectApi } from "../projects/projectApi";
import { recordingApi } from "../recordings/recordingApi";
import { recordingCatalogApi, type RecordingCatalogItem, type WellAssignmentDestination } from "../recordings/recordingCatalogApi";
import { releaseReplaySession } from "../recordings/sessionLifecycle";
import { generateMustangTreatment, mustangSchedule, mustangWells, type MustangTreatment } from "./mustangDrawData";
import { mustangCalculations } from "./mustangDrawProfile";

const normalizeApi = (value: string | null) => (value ?? "").replace(/\D/g, "");
const normalizeName = (value: string) => value.trim().toLowerCase();
const sameHash = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

async function hash(file: File): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error("Open MetricBreak locally (localhost or HTTPS) to verify demonstration files safely.");
  const bytes = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(bytes), v => v.toString(16).padStart(2, "0")).join("");
}

function createFile(treatment: MustangTreatment): File {
  return new File([generateMustangTreatment(treatment).csv], treatment.filename, { type: "text/csv" });
}

export interface DemoProgress { completed: number; total: number; message: string }

// Use the normal import, identity confirmation and archival endpoints. No
// custom stores, direct filesystem mutations, deletion, or automatic scans.
// Retry checks original SHA-256, not just a matching filename.
export async function loadMustangDrawDemo(onProgress: (progress: DemoProgress) => void,
  cancelled: () => boolean, schedule = mustangSchedule()): Promise<{ completed: number; cancelled: boolean }> {
  const total = schedule.length;
  let completed = 0;
  const progress = (message: string) => onProgress({ completed, total, message });
  progress("Checking local well storage…");
  await recordingCatalogApi.checkConnection();
  const destinations = await recordingCatalogApi.listWellDestinations();
  const { recordings: unassigned } = await recordingCatalogApi.listUnassigned();
  const existing = new Map<number, WellAssignmentDestination>();
  const archived = new Map<string, RecordingCatalogItem>();
  const reusable = new Map<string, RecordingCatalogItem>();
  const open = new Set((await projectApi.getOpenProjects()).map(w => w.projectId));
  const reportCollision = (name: string): never => {
    throw new Error(`A conflicting recording or well already exists: ${name}. No existing data was overwritten. Review Wells and Unassigned recordings before retrying.`);
  };

  // Resolve all four identities and verify any already archived demo files
  // before importing anything. Keep previously open wells open.
  for (const [index, well] of mustangWells.entries()) {
    if (cancelled()) return { completed, cancelled: true };
    const matches = destinations.filter(w => normalizeName(w.wellName) === normalizeName(well.name) ||
      normalizeApi(w.apiUwi) === normalizeApi(well.api));
    if (matches.length === 0) continue;
    const match = matches[0];
    if (matches.length !== 1 || normalizeApi(match.apiUwi) !== normalizeApi(well.api) ||
      normalizeName(match.wellName) !== normalizeName(well.name)) reportCollision(well.name);
    existing.set(index + 1, match);
    const wasOpen = open.has(match.projectId);
    if (!wasOpen) await projectApi.openProject({ rootPath: match.rootPath });
    try {
      const { recordings } = await recordingCatalogApi.list(match.projectId);
      for (const item of recordings) {
        const expected = schedule.find(t => t.well === index + 1 && t.filename === item.sourceName);
        if (!expected || archived.has(item.sourceName)) reportCollision(item.sourceName);
        const expectedFile = createFile(expected!);
        if (!sameHash(item.sourceContentHash, await hash(expectedFile))) reportCollision(item.sourceName);
        archived.set(item.sourceName, item);
      }
    } finally {
      if (!wasOpen) await projectApi.closeProject(match.projectId);
    }
  }
  for (const item of unassigned) {
    if (cancelled()) return { completed, cancelled: true };
    const expected = schedule.find(t => t.filename === item.sourceName);
    if (!expected) continue;
    if (archived.has(item.sourceName) || reusable.has(item.sourceName) ||
      !sameHash(item.sourceContentHash, await hash(createFile(expected)))) reportCollision(item.sourceName);
    reusable.set(item.sourceName, item);
  }

  for (const treatment of schedule) {
    if (cancelled()) return { completed, cancelled: true };
    progress(`${treatment.title} (${completed + 1} of ${total})`);
    if (!archived.has(treatment.filename)) {
      const well = mustangWells[treatment.well - 1];
      let sessionId: string | null = null;
      try {
        let recordingId = reusable.get(treatment.filename)?.recordingId;
        if (!recordingId) {
          const created = await recordingApi.importCsv(createFile(treatment), { columnIndex: 0, format: "Iso8601" }, mustangCalculations());
          sessionId = created.sessionId;
          recordingId = created.recordingId;
        }
        let destination = existing.get(treatment.well);
        if (!destination) {
          destination = await recordingCatalogApi.createWellFromRecording(recordingId, {
            wellName: well.name, apiUwi: well.api, confirmed: true,
          });
          existing.set(treatment.well, destination);
        }
        await recordingCatalogApi.assignUnassigned(recordingId, destination.projectId, {
          treatmentName: treatment.title, stageNumber: String(treatment.number),
          expectedWellName: destination.wellName, expectedApiUwi: destination.apiUwi,
        });
      } finally {
        if (sessionId) await releaseReplaySession(sessionId);
      }
    }
    completed++;
    progress(`${completed} of ${total} treatments saved`);
  }
  return { completed, cancelled: false };
}
