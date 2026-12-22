import { apiRequest } from "../../shared/api/httpClient";
import { investigationApi } from "../investigations/investigationApi";
import type { ExportBookmarkChange, InvestigationUiState } from "../investigations/investigationTypes";
import { projectApi } from "../projects/projectApi";
import { breakpointApi } from "./breakpointApi";
import { bindPresetBreakpoints, parseForensicsPreset } from "./forensicsPreset";
import { recordingApi } from "./recordingApi";
import { releaseReplaySession } from "./sessionLifecycle";

export type SampleKind = "pump-trip" | "stage-forensics" | "four-stage-additive";
export const STAGE_FORENSICS_PROJECT = "Stage Forensics";
const PRESSURE = "Treating_Pressure_psi";
const RATE = "Slurry_Rate_bpm";
const BOTTOMHOLE = "Bottomhole_Proppant_ppg";
const TEMP = "Wellhead_Temp_F";
const SUCTION = "Suction_Pressure_psi";

export const STAGE_FORENSICS_SCENARIOS = [
  {
    id: "frac-clean", file: "stage-13-reference.csv", name: "Stage 13 — Reference treatment",
    description: "Inspect the planned pumping and proppant stages. Compare this normal recording with Stage 14. The installed process and pressure-limit rules should not match.",
    visible: [PRESSURE, RATE, BOTTOMHOLE],
  },
  {
    id: "frac-multiple-faults", file: "stage-14-process.csv", name: "Stage 14 — Investigate process disturbances",
    description: "Start at sample zero and Find next hit. Inspect the conditional/composite rules, step back before each event, and show the hidden suction and blender channels to inspect their values. Compare against Stage 13; inspect calculated horsepower and pressure rate. Add bookmarks and save your own findings. All thresholds are illustrative.",
    visible: [PRESSURE, RATE, BOTTOMHOLE],
  },
  {
    id: "frac-sensor-faults", file: "stage-15-sensors.csv", name: "Stage 15 — Investigate sensor integrity",
    description: "Find anomalies, compare the extreme pressure reading against pump discharge pressure, inspect the temperature flatline and missing suction values. Try promoting a suggestion or creating a bookmark. A threshold match alone is not evidence of an actual process upset.",
    visible: [PRESSURE, "Pump_Discharge_Pressure_psi", TEMP],
  },
  {
    id: "frac-recording-gaps", file: "stage-16-gaps.csv", name: "Stage 16 — Investigate recording integrity",
    description: "Find the recording-gap breakpoint, step across the missing rows and inspect the timeline and timestamp values. Locate the retained duplicate timestamp. Do not infer missing measurements from the sequence axis.",
    visible: [PRESSURE, RATE, BOTTOMHOLE],
  },
] as const;

type Scenario = typeof STAGE_FORENSICS_SCENARIOS[number];

async function fetchScenario(scenario: Scenario) {
  const response = await apiRequest<{ csv: string; preset: unknown }>(
    `/api/onboarding/stage-forensics/${scenario.id}`,
  );
  // The curated generator uses simple, unquoted names in its header.
  const names = response.csv.split("\n", 1)[0].split(",").slice(1);
  return {
    file: new File([response.csv], scenario.file, { type: "text/csv" }),
    preset: parseForensicsPreset(JSON.stringify(response.preset), names),
  };
}

export async function loadStageForensicsFiles(): Promise<File[]> {
  const files: File[] = [];
  for (const scenario of STAGE_FORENSICS_SCENARIOS) {
    files.push((await fetchScenario(scenario)).file);
  }
  return files;
}

/** Create isolated investigations via the same public APIs as manual CSV import and save. */
export async function createStageForensicsProject(onProgress: (message: string) => void) {
  const projects = await projectApi.getAvailableProjects();
  const names = new Set(projects.map(project => project.projectName.toLowerCase()));
  let projectName = STAGE_FORENSICS_PROJECT;
  for (let suffix = 2; names.has(projectName.toLowerCase()); suffix++) {
    projectName = `${STAGE_FORENSICS_PROJECT} ${suffix}`;
  }
  const project = await projectApi.createProject({ projectName });
  let investigationId: string | undefined;
  try {
    for (const [index, scenario] of STAGE_FORENSICS_SCENARIOS.entries()) {
      onProgress(`Preparing recording ${index + 1} of 4: ${scenario.name}`);
      const { file, preset } = await fetchScenario(scenario);
      const calculations = [...preset.calculatedChannels, {
        name: "Stage_Slurry_Volume_bbl", unit: "bbl", operation: "Integrate" as const,
        leftChannel: RATE, rightChannel: null, scale: 1 / 60,
        maximumIntervalSeconds: 1.5, resetAtStage: true, version: 1 as const,
      }];
      const { sessionId } = await recordingApi.importCsv(file, { columnIndex: 0, format: "Iso8601" }, calculations);
      try {
        const channels = await recordingApi.getChannels(sessionId);
        const channelId = (name: string) => {
          const channel = channels.find(item => item.name === name);
          if (!channel) throw new Error(`Missing sample channel: ${name}`);
          return channel.channelId;
        };
        const installed = new Map<string, string>();
        for (const rule of bindPresetBreakpoints(preset, channels)) {
          const created = rule.conditions.length === 1
            ? await breakpointApi.create(sessionId, rule.conditions[0])
            : await breakpointApi.createComposite(sessionId, {
              logicalOperator: rule.logicalOperator!, conditions: rule.conditions,
            });
          installed.set(rule.name, created.breakpointId);
        }
        if (scenario.id === "frac-clean") {
          const stageRule = await breakpointApi.createTimeline(sessionId, { kind: "Stage", name: "Proppant 3.0 ppg" });
          await breakpointApi.setEnabled(sessionId, stageRule.breakpointId, false);
        }
        if (scenario.id === "frac-multiple-faults") {
          const derivative = await breakpointApi.create(sessionId, {
            channelId: channelId(PRESSURE), operator: "GreaterThan", threshold: 250,
            stateful: { kind: "RateOfChange", lookbackSamples: 1, useAbsoluteRate: true },
          });
          // Opt-in so the first enabled hit remains the cavitation event.
          await breakpointApi.setEnabled(sessionId, derivative.breakpointId, false);
          // The screenout ramp has a sustained rather than a single-sample exceedance.
          await breakpointApi.create(sessionId, {
            channelId: channelId(PRESSURE), operator: "GreaterThanOrEqual", threshold: 9200,
            stateful: { kind: "None", minHoldSeconds: 5 },
          });
        }
        if (scenario.id === "frac-sensor-faults") {
          await breakpointApi.create(sessionId, {
            channelId: channelId(TEMP), operator: "GreaterThan", threshold: 0,
            stateful: { kind: "Flatline", flatlineTolerance: 0, minWindowSamples: 10, ignoreZeroValues: true },
          });
          await breakpointApi.createMissingData(sessionId, { channelId: channelId(SUCTION), minimumSeconds: 5 });
        }
        if (scenario.id === "frac-recording-gaps") {
          await breakpointApi.createMissingData(sessionId, { minimumSeconds: 3 });
        }
        const rightAxisNames = scenario.id === "frac-sensor-faults" ? [TEMP] : [RATE, BOTTOMHOLE];
        const uiState: InvestigationUiState = {
          selectedChannelNames: [...scenario.visible],
          selectedChannelIds: scenario.visible.map(channelId),
          rightAxisChannelNames: rightAxisNames,
          rightAxisChannelIds: rightAxisNames.map(channelId),
        };
        const saved = await investigationApi.exportSession(sessionId, {
          projectId: project.projectId, name: scenario.name, description: scenario.description, uiState,
        });
        if (scenario.id === "frac-multiple-faults") {
          investigationId = saved.investigationId;
          onProgress("Preparing the completed Stage 14 investigation…");
          const limitId = installed.get("Over-pressure demonstration limit");
          if (!limitId) throw new Error("Sample pressure limit was not installed.");
          const hit = await breakpointApi.runTo(sessionId, limitId, "forward");
          if (!hit.hitBreakpoint || hit.stop?.sequence !== 7240) {
            throw new Error("The reference pressure-limit event did not match at sample 7240.");
          }
          const evidence = [
            { sequence: 2400, title: "Low suction and blender level", annotation: "Rate oscillates as suction pressure and blender level fall. Consistent with the planted supply disturbance; not proof of a field diagnosis.", channels: [PRESSURE, RATE, SUCTION, "Blender_Tub_Level_pct"] },
            { sequence: 3600, title: "Pump count reduction", annotation: "Active pump count falls from 16 to 12 with lower pressure and slurry rate; the signal subsequently recovers.", channels: [PRESSURE, RATE, "Active_Pump_Count"] },
            { sequence: 7200, title: "Screenout-like signature", annotation: "Pressure rises while rate falls at high bottomhole proppant concentration. Screenout is an investigation hypothesis.", channels: [PRESSURE, RATE, BOTTOMHOLE] },
            { sequence: 7240, title: "Illustrative pressure limit reached", annotation: "Treating pressure reaches 9200 psi. The threshold is for synthetic demonstration only.", channels: [PRESSURE, RATE, BOTTOMHOLE] },
            { sequence: 7320, title: "Rate cut", annotation: "Slurry rate drops to 32 bbl/min and pressure begins to decline.", channels: [PRESSURE, RATE] },
          ];
          const bookmarks: ExportBookmarkChange[] = [];
          for (const item of evidence) {
            const { samples } = await recordingApi.getSamples(sessionId, item.sequence, 1);
            const sample = samples.find(value => value.sequence === item.sequence);
            if (!sample) throw new Error("Sample evidence was not found.");
            bookmarks.push({
              bookmarkId: crypto.randomUUID(), sampleSequence: item.sequence,
              timestampNanoseconds: Number(sample.timestampNanoseconds), title: item.title, annotation: item.annotation,
              chart: { windowStart: item.sequence - 30, windowCount: 90, channelNames: item.channels,
                rightAxisNames: item.channels.filter(name => name !== PRESSURE) },
            });
          }
          await investigationApi.exportSession(sessionId, {
            projectId: project.projectId, name: "Stage 14 — Completed example",
            description: "Synthetic educational example: three separate planted disturbances with recovery between them. Examine the saved evidence, navigate the bookmarks and export the engineering report. The recording does not establish a real equipment diagnosis or NPT cost.",
            uiState, bookmarks,
            breakpointHit: { sequenceNumber: hit.stop.sequence, breakpointId: limitId,
              label: "Illustrative pressure limit reached" },
          });
        }
      } finally {
        await releaseReplaySession(sessionId);
      }
    }
    if (!investigationId) throw new Error("The primary Stage 14 exercise was not saved.");
    return { projectId: project.projectId, projectName, investigationId };
  } catch (error) {
    // Never delete a project automatically: successfully saved exercises remain recoverable.
    throw new Error(`Could not finish "${projectName}". Partial recordings or investigations may be available in Projects. ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}
