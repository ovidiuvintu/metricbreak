// @vitest-environment node
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { projectApi } from "../projects/projectApi";
import { investigationApi } from "../investigations/investigationApi";
import { recordingApi } from "./recordingApi";
import { breakpointApi } from "./breakpointApi";
import { releaseReplaySession } from "./sessionLifecycle";
import { bindPresetBreakpoints, parseForensicsPreset } from "./forensicsPreset";
import {
  createFracTreatmentProject, FRAC_TREATMENT_PROJECT, FRAC_TREATMENT_FILE,
  FRAC_REFERENCE_FILE, FRAC_TREATMENT_EXERCISE, FRAC_TREATMENT_COMPLETED,
} from "./fracTreatmentForensics";

vi.mock("../projects/projectApi", () => ({ projectApi: { getAvailableProjects: vi.fn(), createProject: vi.fn() } }));
vi.mock("../investigations/investigationApi", () => ({ investigationApi: { exportSession: vi.fn() } }));
vi.mock("./recordingApi", () => ({ recordingApi: { importCsv: vi.fn(), getChannels: vi.fn(), getSamples: vi.fn() } }));
vi.mock("./breakpointApi", () => ({ breakpointApi: { create: vi.fn(), createComposite: vi.fn(), runTo: vi.fn() } }));
vi.mock("./sessionLifecycle", () => ({ releaseReplaySession: vi.fn() }));

const asset = (name: string) => readFileSync(new URL(`../../../public/samples/${name}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const treatment = asset(FRAC_TREATMENT_FILE);
const reference = asset(FRAC_REFERENCE_FILE);
const presetText = asset("frac_treatment_presets.json");
const recordedNames = treatment.split("\n", 1)[0].split(",").slice(1);
const preset = parseForensicsPreset(presetText, recordedNames);
const channels = [...recordedNames, ...preset.calculatedChannels.map(item => item.name)]
  .map(name => ({ channelId: name, name, unit: null }));
const hitSequences = [1150, 1650, 2729, 3480];

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(
    url.endsWith(FRAC_TREATMENT_FILE) ? treatment : url.endsWith(FRAC_REFERENCE_FILE) ? reference : presetText)));
  vi.mocked(projectApi.getAvailableProjects).mockResolvedValue([
    { projectId: "existing", projectName: FRAC_TREATMENT_PROJECT, rootPath: "existing", investigationCount: 1 },
  ]);
  vi.mocked(projectApi.createProject).mockImplementation(async ({ projectName }) => ({
    projectId: "new-project", projectName, rootPath: "new", investigationCount: 0,
  }));
  vi.mocked(recordingApi.importCsv).mockImplementation(async file => ({
    sessionId: file.name, recordingId: file.name, recordingName: file.name, sampleCount: 5400, status: "Ready",
  }));
  vi.mocked(recordingApi.getChannels).mockResolvedValue(channels);
  vi.mocked(breakpointApi.createComposite).mockImplementation(async (_id, request) => ({
    ...request, breakpointId: request.conditions[0].channelId, isEnabled: true,
  }));
  for (const sequence of hitSequences) {
    vi.mocked(breakpointApi.runTo).mockResolvedValueOnce({
      executed: true, hitBreakpoint: true, reachedEndOfRecording: false,
      stop: { sequence, timestampNanoseconds: 0, hits: [] },
      session: {} as Awaited<ReturnType<typeof recordingApi.getSession>>,
    });
  }
  vi.mocked(recordingApi.getSamples).mockImplementation(async (_id, sequence) => ({
    samples: [{ sequence, timestampNanoseconds: String(sequence * 1e9), channels: {} }],
  } as Awaited<ReturnType<typeof recordingApi.getSamples>>));
  vi.mocked(investigationApi.exportSession).mockImplementation(async (_id, request) => ({
    investigationId: request!.name!, filePath: "saved",
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("advanced frac treatment and matched comparison", () => {
  it("ships two complete, matched 90-minute UTC recordings and the unchanged optional eight-hour file", () => {
    expect(recordedNames).toHaveLength(19);
    expect(preset.calculatedChannels).toHaveLength(4);
    expect(bindPresetBreakpoints(preset, channels)).toHaveLength(4);
    for (const csv of [reference, treatment]) {
      const [section, timeline] = csv.trimEnd().split("\n\n");
      const rows = section.split("\n").slice(2);
      expect(rows).toHaveLength(5400);
      const start = Date.parse(rows[0].split(",")[0]);
      for (const [i, row] of rows.entries()) {
        const fields = row.split(",");
        expect(fields).toHaveLength(20);
        expect(Date.parse(fields[0])).toBe(start + i * 1000);
        expect(fields.slice(1).every(value => value !== "" && Number.isFinite(Number(value)))).toBe(true);
      }
      expect(timeline.split("\n")).toHaveLength(27);
      for (const milestone of ["Rig Up & Pre-Job Safety Meeting", "Prime Pumps", "Surface Line Pressure Test",
        "Bleed Off Test Pressure", "Equalize & Open Well", "Treatment Start (Pumps Online)", "Spearhead / Acid",
        "Acid at Perfs / Formation Breakdown", "Rate Established", "Pad", "Proppant Start / Sand On",
        "100 Mesh Proppant Ramp", "Mid-Stage Diverter Drop", "40/70 Mesh Main Proppant", "Sand Off / Start Flush",
        "Flush", "Treatment End / Pumps Off", "ISIP (Instantaneous Shut-In Pressure)",
        "Shut-In & Pressure Fall-Off", "5-min shut-in", "10-min shut-in", "15-min shut-in", "Wellhead Closed / Handover"])
        expect(timeline).toContain(`"${milestone}"`);
      expect(timeline).not.toContain("Potential Screenout");
      for (const line of timeline.split("\n").slice(1)) {
        const t = Date.parse(line.split(",")[0]);
        expect(t).toBeGreaterThanOrEqual(start);
        expect(t).toBeLessThan(start + 5400 * 1000);
      }
    }
    expect(createHash("sha256").update(asset("frac_four_stages_8hr_additives.csv")).digest("hex"))
      .toBe("da07b15a8e078f2192ddec0240a02dd0096ac3fef0233a4bf61e1f7897fb8645");
  });

  it("creates only the abnormal recording for Advanced Frac Treatment", async () => {
    const result = await createFracTreatmentProject(vi.fn());
    expect(projectApi.createProject).toHaveBeenCalledWith({ projectName: FRAC_TREATMENT_PROJECT + " 2" });
    expect(result.investigationId).toBe(FRAC_TREATMENT_EXERCISE);
    expect(recordingApi.importCsv).toHaveBeenCalledTimes(1);
    expect(breakpointApi.createComposite).toHaveBeenCalledTimes(4);
    expect(breakpointApi.createComposite).toHaveBeenCalledWith(FRAC_TREATMENT_FILE, expect.objectContaining({
      conditions: expect.arrayContaining([expect.objectContaining({ channelId: "Friction_Reducer_Delivery_Ratio",
        stateful: { kind: "None", minHoldSeconds: 10 } })]),
    }));
    const saves = vi.mocked(investigationApi.exportSession).mock.calls.map(([, request]) => request!);
    expect(saves.map(save => save.name)).toEqual([FRAC_TREATMENT_EXERCISE, FRAC_TREATMENT_COMPLETED]);
    expect(saves[0].bookmarks).toBeUndefined();
    expect(saves[1].bookmarks?.map(b => b.sampleSequence)).toEqual(hitSequences);
    expect(releaseReplaySession).toHaveBeenCalledExactlyOnceWith(FRAC_TREATMENT_FILE);
  });

  it("rejects malformed stateful presets", () => {
    expect(() => parseForensicsPreset(presetText.replace('"minHoldSeconds": 10', '"minHoldSeconds": -1'), recordedNames)).toThrow();
    expect(() => parseForensicsPreset(presetText.replace('"minWindowSamples": 30', '"minWindowSamples": 2.5'), recordedNames)).toThrow();
    expect(() => parseForensicsPreset(presetText.replace('"flatlineTolerance": 0', '"flatlineTolerance": -1'), recordedNames)).toThrow();
  });

  it("preserves the exercise and releases the temporary session if evidence fails", async () => {
    vi.mocked(recordingApi.getSamples).mockRejectedValueOnce(new Error("Evidence unavailable"));
    await expect(createFracTreatmentProject(vi.fn())).rejects.toThrow(/Partial recordings or investigations.*Evidence unavailable/);
    expect(investigationApi.exportSession).toHaveBeenCalledTimes(1);
    expect(releaseReplaySession).toHaveBeenCalledExactlyOnceWith(FRAC_TREATMENT_FILE);
  });

  it("does not create a project if a required bundled asset is missing", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response("Not Found", { status: 404 }));
    await expect(createFracTreatmentProject(vi.fn())).rejects.toThrow("could not be loaded");
    expect(projectApi.createProject).not.toHaveBeenCalled();
  });
});
