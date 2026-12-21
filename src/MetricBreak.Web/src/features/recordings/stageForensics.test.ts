// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "../../shared/api/httpClient";
import { projectApi } from "../projects/projectApi";
import { investigationApi } from "../investigations/investigationApi";
import { recordingApi } from "./recordingApi";
import { breakpointApi } from "./breakpointApi";
import { releaseReplaySession } from "./sessionLifecycle";
import { createStageForensicsProject, loadStageForensicsFiles } from "./stageForensics";

vi.mock("../../shared/api/httpClient", () => ({ apiRequest: vi.fn() }));
vi.mock("../projects/projectApi", () => ({ projectApi: { getAvailableProjects: vi.fn(), createProject: vi.fn() } }));
vi.mock("../investigations/investigationApi", () => ({ investigationApi: { exportSession: vi.fn() } }));
vi.mock("./recordingApi", () => ({ recordingApi: { importCsv: vi.fn(), getChannels: vi.fn(), getSamples: vi.fn() } }));
vi.mock("./breakpointApi", () => ({ breakpointApi: {
  create: vi.fn(), createComposite: vi.fn(), createTimeline: vi.fn(), setEnabled: vi.fn(),
  createMissingData: vi.fn(), runTo: vi.fn(),
} }));
vi.mock("./sessionLifecycle", () => ({ releaseReplaySession: vi.fn() }));

const names = ["Treating_Pressure_psi", "Slurry_Rate_bpm", "Bottomhole_Proppant_ppg", "Wellhead_Temp_F",
  "Suction_Pressure_psi", "Blender_Tub_Level_pct", "Pump_Discharge_Pressure_psi", "Active_Pump_Count"];
const preset = {
  schemaVersion: 1, name: "test", calculatedChannels: [], anomalyScans: [],
  breakpoints: [
    { name: "Over-pressure demonstration limit", severity: "Critical", conditions: [
      { channelName: names[0], operator: "GreaterThanOrEqual", threshold: 9200 },
    ] },
    { name: "Cavitation", severity: "Critical", logicalOperator: "And", conditions: [
      { channelName: names[4], operator: "LessThan", threshold: 15 },
      { channelName: names[5], operator: "LessThan", threshold: 28 },
    ] },
  ],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(apiRequest).mockResolvedValue({ csv: "Timestamp," + names.join(",") + "\n", preset });
  vi.mocked(projectApi.getAvailableProjects).mockResolvedValue([
    { projectId: "existing", projectName: "Stage Forensics", rootPath: "existing", investigationCount: 1 },
  ]);
  vi.mocked(projectApi.createProject).mockResolvedValue({
    projectId: "new-project", projectName: "Stage Forensics 2", rootPath: "new", investigationCount: 0,
  });
  vi.mocked(recordingApi.importCsv).mockImplementation(async file => ({
    sessionId: file.name, recordingId: file.name, recordingName: file.name, sampleCount: 10800, status: "Ready",
  }));
  vi.mocked(recordingApi.getChannels).mockResolvedValue(names.map(name => ({ name, channelId: name, unit: null })));
  vi.mocked(breakpointApi.create).mockResolvedValue({
    breakpointId: "rule", channelId: names[0], operator: "GreaterThanOrEqual", threshold: 9200, isEnabled: true,
  });
  vi.mocked(breakpointApi.createComposite).mockResolvedValue({ breakpointId: "composite", logicalOperator: "And", conditions: [], isEnabled: true });
  vi.mocked(breakpointApi.createTimeline).mockResolvedValue({
    breakpointId: "stage-rule", channelId: "", operator: "TimelineStage", threshold: 0, isEnabled: true,
  });
  vi.mocked(breakpointApi.runTo).mockResolvedValue({
    executed: true, hitBreakpoint: true, reachedEndOfRecording: false,
    stop: { sequence: 7240, timestampNanoseconds: 0, hits: [] },
    session: {} as Awaited<ReturnType<typeof recordingApi.getSession>>,
  });
  vi.mocked(recordingApi.getSamples).mockImplementation(async (_id, sequence) => ({
    samples: [{ sequence, timestampNanoseconds: String(sequence * 1e9), channels: {} }],
  } as Awaited<ReturnType<typeof recordingApi.getSamples>>));
  vi.mocked(investigationApi.exportSession).mockImplementation(async (_id, request) => ({
    investigationId: request!.name!, filePath: "saved",
  }));
});

describe("Stage Forensics sample project", () => {
  it("creates four isolated sessions and five saved investigations, with evidence only in the completed example", async () => {
    const result = await createStageForensicsProject(vi.fn());
    expect(projectApi.createProject).toHaveBeenCalledWith({ projectName: "Stage Forensics 2" });
    expect(result).toMatchObject({ projectId: "new-project", investigationId: "Stage 14 — Investigate process disturbances" });
    expect(recordingApi.importCsv).toHaveBeenCalledTimes(4);
    expect(vi.mocked(recordingApi.importCsv).mock.calls[0][2]).toContainEqual(expect.objectContaining({ operation: "Integrate", resetAtStage: true }));
    expect(releaseReplaySession).toHaveBeenCalledTimes(4);
    const saves = vi.mocked(investigationApi.exportSession).mock.calls.map(([, request]) => request!);
    expect(saves).toHaveLength(5);
    expect(saves.every(save => save.projectId === "new-project")).toBe(true);
    expect(saves[1].uiState?.selectedChannelNames).not.toContain(names[4]);
    expect(breakpointApi.createComposite).toHaveBeenCalledWith("stage-14-process.csv", expect.objectContaining({
      conditions: expect.arrayContaining([expect.objectContaining({ channelId: names[4] })]),
    }));
    expect(saves.filter(save => save.bookmarks)).toHaveLength(1);
    expect(saves[2].bookmarks?.map(bookmark => bookmark.sampleSequence)).toEqual([2400, 3600, 7200, 7240, 7320]);
    expect(saves[2].breakpointHit?.sequenceNumber).toBe(7240);
    expect(breakpointApi.createMissingData).toHaveBeenCalledWith("stage-16-gaps.csv", { minimumSeconds: 3 });
  });

  it("releases a session on failure and preserves the partial project", async () => {
    vi.mocked(recordingApi.getChannels).mockRejectedValueOnce(new Error("Channel import failed"));
    await expect(createStageForensicsProject(vi.fn())).rejects.toThrow(/Partial recordings or investigations.*Channel import failed/);
    expect(releaseReplaySession).toHaveBeenCalledWith("stage-13-reference.csv");
    expect(investigationApi.exportSession).not.toHaveBeenCalled();
  });

  it("fetches the same four named files for triage without creating sessions or projects", async () => {
    const files = await loadStageForensicsFiles();
    expect(files.map(file => file.name)).toEqual([
      "stage-13-reference.csv", "stage-14-process.csv", "stage-15-sensors.csv", "stage-16-gaps.csv",
    ]);
    expect(projectApi.createProject).not.toHaveBeenCalled();
    expect(recordingApi.importCsv).not.toHaveBeenCalled();
  });
});
