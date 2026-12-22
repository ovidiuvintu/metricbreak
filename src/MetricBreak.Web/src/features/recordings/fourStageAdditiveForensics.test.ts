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
import { createFourStageAdditiveProject, FOUR_STAGE_COMPLETED, FOUR_STAGE_EXERCISE, FOUR_STAGE_FILE, FOUR_STAGE_PROJECT } from "./fourStageAdditiveForensics";

vi.mock("../projects/projectApi", () => ({ projectApi: { getAvailableProjects: vi.fn(), createProject: vi.fn() } }));
vi.mock("../investigations/investigationApi", () => ({ investigationApi: { exportSession: vi.fn() } }));
vi.mock("./recordingApi", () => ({ recordingApi: { importCsv: vi.fn(), getChannels: vi.fn(), getSamples: vi.fn() } }));
vi.mock("./breakpointApi", () => ({ breakpointApi: { create: vi.fn(), createComposite: vi.fn(), createMissingData: vi.fn(), runTo: vi.fn() } }));
vi.mock("./sessionLifecycle", () => ({ releaseReplaySession: vi.fn() }));

const csv = readFileSync(new URL(`../../../public/samples/${FOUR_STAGE_FILE}`, import.meta.url), "utf8");
const presetText = readFileSync(new URL("../../../public/samples/frac_four_stages_8hr_additives_presets.json", import.meta.url), "utf8");
const recordedNames = csv.split("\n", 1)[0].split(",").slice(1);
const preset = parseForensicsPreset(presetText, recordedNames);
const channels = [...recordedNames, ...preset.calculatedChannels.map(item => item.name)]
  .map(name => ({ channelId: name, name, unit: null }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(url.endsWith(".csv") ? csv : presetText)));
  vi.mocked(projectApi.getAvailableProjects).mockResolvedValue([
    { projectId: "existing", projectName: FOUR_STAGE_PROJECT, rootPath: "existing", investigationCount: 1 },
  ]);
  vi.mocked(projectApi.createProject).mockResolvedValue({
    projectId: "new-project", projectName: FOUR_STAGE_PROJECT + " 2", rootPath: "new", investigationCount: 0,
  });
  vi.mocked(recordingApi.importCsv).mockResolvedValue({
    sessionId: "session", recordingId: "recording", recordingName: FOUR_STAGE_FILE, sampleCount: 28800, status: "Ready",
  });
  vi.mocked(recordingApi.getChannels).mockResolvedValue(channels);
  vi.mocked(breakpointApi.create).mockImplementation(async (_id, request) => ({
    ...request, breakpointId: request.channelId, isEnabled: true,
  }));
  vi.mocked(breakpointApi.createComposite).mockImplementation(async (_id, request) => ({
    ...request, breakpointId: "composite-" + request.conditions[0].channelId, isEnabled: true,
  }));
  vi.mocked(breakpointApi.createMissingData).mockResolvedValue({
    breakpointId: "missing", channelId: "Suction_Pressure_psi", operator: "MissingLongerThan", threshold: 10, isEnabled: true,
  });
  vi.mocked(breakpointApi.runTo).mockResolvedValue({
    executed: true, hitBreakpoint: true, reachedEndOfRecording: false,
    stop: { sequence: 26700, timestampNanoseconds: 0, hits: [] },
    session: {} as Awaited<ReturnType<typeof recordingApi.getSession>>,
  });
  vi.mocked(recordingApi.getSamples).mockImplementation(async (_id, sequence) => ({
    samples: [{ sequence, timestampNanoseconds: String(sequence * 1e9), channels: {} }],
  } as Awaited<ReturnType<typeof recordingApi.getSamples>>));
  vi.mocked(investigationApi.exportSession).mockImplementation(async (_id, request) => ({
    investigationId: request!.name!, filePath: "saved",
  }));
});

afterEach(() => vi.unstubAllGlobals());

describe("Four-Stage Additive Forensics", () => {
  it("bundles the unchanged recording and resolves every preset channel", () => {
    expect(createHash("sha256").update(csv).digest("hex")).toBe("da07b15a8e078f2192ddec0240a02dd0096ac3fef0233a4bf61e1f7897fb8645");
    expect(recordedNames).toHaveLength(25);
    expect(preset.calculatedChannels).toHaveLength(10);
    expect(bindPresetBreakpoints(preset, channels)).toHaveLength(8);
    const lines = csv.split(/\r?\n/);
    const end = lines.findIndex(line => line.trim() === "");
    const rows = lines.slice(2, end);
    expect(rows).toHaveLength(28800);
    expect(rows[0]).toMatch(/^2026-12-20T08:00:00\.000Z,/);
    expect(rows.at(-1)).toMatch(/^2026-12-20T15:59:59\.000Z,/);
  });

  it("creates an isolated project, installs ten rules and saves an exercise and completed evidence", async () => {
    const result = await createFourStageAdditiveProject(vi.fn());
    expect(projectApi.createProject).toHaveBeenCalledWith({ projectName: FOUR_STAGE_PROJECT + " 2" });
    expect(result).toMatchObject({ projectId: "new-project", investigationId: FOUR_STAGE_EXERCISE });
    expect(recordingApi.importCsv).toHaveBeenCalledTimes(1);
    expect(vi.mocked(recordingApi.importCsv).mock.calls[0][2]).toHaveLength(10);
    expect(breakpointApi.create).toHaveBeenCalledTimes(5);
    expect(breakpointApi.createComposite).toHaveBeenCalledTimes(4);
    expect(breakpointApi.createMissingData).toHaveBeenCalledWith("session", { channelId: "Suction_Pressure_psi", minimumSeconds: 10 });
    expect(breakpointApi.create).toHaveBeenCalledWith("session", expect.objectContaining({
      channelId: "Wellhead_Temp_F", stateful: expect.objectContaining({ kind: "Flatline", minWindowSamples: 30 }),
    }));
    expect(breakpointApi.runTo).toHaveBeenCalledWith("session", "Wellhead_minus_Treating_psi", "forward");
    const saves = vi.mocked(investigationApi.exportSession).mock.calls.map(([, request]) => request!);
    expect(saves.map(save => save.name)).toEqual([FOUR_STAGE_EXERCISE, FOUR_STAGE_COMPLETED]);
    expect(saves[0].bookmarks).toBeUndefined();
    expect(saves[0].uiState?.selectedChannelNames).not.toContain("Biocide_Delivery_Ratio");
    expect(saves[1].bookmarks?.map(bookmark => bookmark.sampleSequence)).toEqual(
      [1560, 2700, 4800, 8520, 10080, 12149, 16080, 17640, 19843, 23110, 24600, 26700],
    );
    expect(saves[1].bookmarks?.every(bookmark => bookmark.chart!.channelNames.every(name => channels.some(channel => channel.name === name)))).toBe(true);
    expect(releaseReplaySession).toHaveBeenCalledExactlyOnceWith("session");
  });

  it("preserves the saved exercise and releases the temporary session if completion fails", async () => {
    vi.mocked(recordingApi.getSamples).mockRejectedValueOnce(new Error("Evidence unavailable"));
    await expect(createFourStageAdditiveProject(vi.fn())).rejects.toThrow(/Partial recordings or investigations.*Evidence unavailable/);
    expect(investigationApi.exportSession).toHaveBeenCalledTimes(1);
    expect(releaseReplaySession).toHaveBeenCalledExactlyOnceWith("session");
  });

  it("does not create a project if a bundled asset is missing", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response("Not Found", { status: 404 }));
    await expect(createFourStageAdditiveProject(vi.fn())).rejects.toThrow("could not be loaded");
    expect(projectApi.createProject).not.toHaveBeenCalled();
    expect(recordingApi.importCsv).not.toHaveBeenCalled();
  });
});
