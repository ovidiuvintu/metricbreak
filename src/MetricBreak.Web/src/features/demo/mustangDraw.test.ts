// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { generateMustangTreatment, mustangChannels, mustangSchedule, mustangWells } from "./mustangDrawData";
import { createMustangDemoProfile, mustangCalculations, mustangBreakpoint } from "./mustangDrawProfile";
import { rulesFromDrafts } from "../triage/triageRules";
import { parseForensicsPreset } from "../recordings/forensicsPreset";
import { loadMustangDrawDemo } from "./loadMustangDrawDemo";
import { recordingApi } from "../recordings/recordingApi";
import { recordingCatalogApi, type RecordingCatalogItem } from "../recordings/recordingCatalogApi";
import { projectApi } from "../projects/projectApi";
import { releaseReplaySession } from "../recordings/sessionLifecycle";
import { createHash } from "node:crypto";

vi.mock("../recordings/sessionLifecycle", () => ({ releaseReplaySession: vi.fn().mockResolvedValue(undefined) }));
const schedule = mustangSchedule();
const one = schedule[0];
const fixture = { ...one, seconds: 12 };
const digest = createHash("sha256").update(generateMustangTreatment(fixture).csv).digest("hex");
const well = { projectId: "demo-well", wellName: mustangWells[0].name, apiUwi: mustangWells[0].api.replace(/\D/g, ""), rootPath: "/demo/well" };
const item: RecordingCatalogItem = { recordingId: "existing", name: one.title, sourceName: one.filename, sourceContentHash: digest,
  sourceSizeInBytes: 100, sampleCount: 12, importedAtUtc: "2026-10-12T00:00:00Z" };

function mockApis() {
  vi.spyOn(recordingCatalogApi, "checkConnection").mockResolvedValue(undefined);
  vi.spyOn(recordingCatalogApi, "listWellDestinations").mockResolvedValue([]);
  vi.spyOn(recordingCatalogApi, "listUnassigned").mockResolvedValue({ recordings: [] });
  vi.spyOn(projectApi, "getOpenProjects").mockResolvedValue([]);
  vi.spyOn(recordingCatalogApi, "list").mockResolvedValue({ recordings: [] });
  vi.spyOn(projectApi, "openProject").mockResolvedValue({ projectId: well.projectId, rootPath: well.rootPath, projectName: well.wellName, investigationCount: 0 });
  vi.spyOn(projectApi, "closeProject").mockResolvedValue(undefined);
  vi.spyOn(recordingApi, "importCsv").mockResolvedValue({ sessionId: "session", recordingId: "new", recordingName: "demo", sampleCount: 12, status: "Ready" });
  vi.spyOn(recordingCatalogApi, "createWellFromRecording").mockResolvedValue(well);
  vi.spyOn(recordingCatalogApi, "assignUnassigned").mockResolvedValue(undefined);
}
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

describe("Mustang Draw fixture", () => {
  it("has 48 sequentially generated treatments, five exceptions and stable bytes", () => {
    expect(schedule).toHaveLength(48);
    expect(schedule.filter(t => t.issue)).toHaveLength(5);
    for (let n = 1; n <= 4; n++) expect(schedule.filter(t => t.well === n)).toHaveLength(12);
    expect(generateMustangTreatment(one).csv).toBe(generateMustangTreatment(one).csv);
    expect(mustangChannels).toHaveLength(24);
    expect(schedule.at(-1)!.startMs).toBeGreaterThan(Date.UTC(2026, 9, 17));
  });
  it("binds the eight demo rules and six existing-engine calculations", () => {
    expect(rulesFromDrafts(createMustangDemoProfile())).toMatchObject({ rules: expect.any(Array) });
    const preset = parseForensicsPreset(JSON.stringify({ schemaVersion: 1, name: "Mustang Draw", calculatedChannels: mustangCalculations(),
      breakpoints: [mustangBreakpoint], anomalyScans: [] }), mustangChannels.map(c => c[0]));
    expect(preset.calculatedChannels).toHaveLength(6);
    expect(preset.breakpoints[0].conditions).toHaveLength(2);
  });
});

describe("safe demo loader", () => {
  it("imports with calculations, verifies well identity, and releases its replay", async () => {
    mockApis();
    await expect(loadMustangDrawDemo(vi.fn(), () => false, [fixture])).resolves.toEqual({ completed: 1, cancelled: false });
    expect(recordingApi.importCsv).toHaveBeenCalledWith(expect.objectContaining({ name: one.filename }),
      { columnIndex: 0, format: "Iso8601" }, mustangCalculations());
    expect(recordingCatalogApi.createWellFromRecording).toHaveBeenCalledWith("new", { wellName: well.wellName, apiUwi: mustangWells[0].api, confirmed: true });
    expect(recordingCatalogApi.assignUnassigned).toHaveBeenCalledWith("new", well.projectId, expect.objectContaining({ expectedWellName: well.wellName }));
    expect(releaseReplaySession).toHaveBeenCalledWith("session");
  });
  it("skips a previously archived exact file without importing or reassigning", async () => {
    mockApis();
    vi.mocked(recordingCatalogApi.listWellDestinations).mockResolvedValue([well]);
    vi.mocked(recordingCatalogApi.list).mockResolvedValue({ recordings: [item] });
    await expect(loadMustangDrawDemo(vi.fn(), () => false, [fixture])).resolves.toEqual({ completed: 1, cancelled: false });
    expect(recordingApi.importCsv).not.toHaveBeenCalled();
    expect(recordingCatalogApi.assignUnassigned).not.toHaveBeenCalled();
    expect(projectApi.closeProject).toHaveBeenCalledWith(well.projectId);
  });
  it("resumes an exact unassigned file without creating another recording", async () => {
    mockApis();
    vi.mocked(recordingCatalogApi.listUnassigned).mockResolvedValue({ recordings: [item] });
    await loadMustangDrawDemo(vi.fn(), () => false, [fixture]);
    expect(recordingApi.importCsv).not.toHaveBeenCalled();
    expect(recordingCatalogApi.assignUnassigned).toHaveBeenCalledWith("existing", well.projectId, expect.anything());
  });
  it("refuses conflicting identities and changed source files", async () => {
    mockApis();
    vi.mocked(recordingCatalogApi.listWellDestinations).mockResolvedValue([{ ...well, apiUwi: "4200000000" }]);
    await expect(loadMustangDrawDemo(vi.fn(), () => false, [fixture])).rejects.toThrow("conflicting");
    vi.mocked(recordingCatalogApi.listWellDestinations).mockResolvedValue([well]);
    vi.mocked(recordingCatalogApi.list).mockResolvedValue({ recordings: [{ ...item, sourceContentHash: "wrong" }] });
    await expect(loadMustangDrawDemo(vi.fn(), () => false, [fixture])).rejects.toThrow("conflicting");
    expect(recordingApi.importCsv).not.toHaveBeenCalled();
    expect(recordingCatalogApi.assignUnassigned).not.toHaveBeenCalled();
  });
  it("releases the replay even when assignment fails and honors stop between files", async () => {
    mockApis();
    vi.mocked(recordingCatalogApi.assignUnassigned).mockRejectedValueOnce(new Error("assignment failed"));
    await expect(loadMustangDrawDemo(vi.fn(), () => false, [fixture])).rejects.toThrow("assignment failed");
    expect(releaseReplaySession).toHaveBeenCalledWith("session");
    vi.mocked(recordingApi.importCsv).mockClear();
    await expect(loadMustangDrawDemo(vi.fn(), () => true, [fixture])).resolves.toEqual({ completed: 0, cancelled: true });
    expect(recordingApi.importCsv).not.toHaveBeenCalled();
  });
});
