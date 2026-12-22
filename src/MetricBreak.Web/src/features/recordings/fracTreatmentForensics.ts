import { investigationApi } from "../investigations/investigationApi";
import type { ExportBookmarkChange, InvestigationUiState } from "../investigations/investigationTypes";
import { projectApi } from "../projects/projectApi";
import { breakpointApi } from "./breakpointApi";
import { bindPresetBreakpoints, parseForensicsPreset } from "./forensicsPreset";
import { recordingApi } from "./recordingApi";
import { releaseReplaySession } from "./sessionLifecycle";

export const FRAC_TREATMENT_PROJECT = "Advanced Frac Treatment";
export const FRAC_TREATMENT_FILE = "frac_stage_18_treatment.csv";
export const FRAC_REFERENCE_FILE = "frac_stage_17_reference.csv";
export const FRAC_TREATMENT_EXERCISE = "Stage 18 — Investigate treatment";
export const FRAC_TREATMENT_COMPLETED = "Stage 18 — Completed example";
const PRESSURE = "Treating_Pressure_psi";
const WELLHEAD = "Wellhead_Pressure_psi";
const RATE = "Slurry_Rate_bpm";
const TARGET = "Slurry_Rate_Target_bpm";
const BOTTOMHOLE = "Bottomhole_Proppant_ppg";

const evidence = [
  { sequence: 1150, title: "Friction Reducer Underdelivery", note: "Delivery ratio remained below 0.8 for ten elapsed seconds while pumping. Compare the actual and target dose.", left: ["Friction_Reducer_gpt", "Friction_Reducer_Target_gpt"], right: [] },
  { sequence: 1650, title: "Pump Trip", note: "Active pump count decreased with a drop in rate while the programmed rate remained steady.", left: [PRESSURE], right: [RATE, TARGET, "Active_Pump_Count"] },
  { sequence: 2729, title: "Pressure Sensor Freeze", note: "Thirty consecutive identical wellhead-pressure observations occur while pumping. Other channels continue to vary.", left: [PRESSURE, WELLHEAD], right: [] },
  { sequence: 3480, title: "Potential Screenout", note: "Treating pressure rises rapidly as slurry rate declines at elevated estimated bottomhole proppant. This is a planted signature, not a diagnosis.", left: [PRESSURE], right: [RATE, TARGET, BOTTOMHOLE] },
] as const;

/** Prepare the single advanced treatment via the normal public import/save APIs. */
export async function createFracTreatmentProject(onProgress: (message: string) => void) {
  onProgress("Loading the bundled treatment recording and preset…");
  const [csvResponse, presetResponse] = await Promise.all([
    fetch(`/samples/${FRAC_TREATMENT_FILE}`), fetch("/samples/frac_treatment_presets.json"),
  ]);
  if (!csvResponse.ok || !presetResponse.ok)
    throw new Error("The bundled frac treatment files could not be loaded.");
  const [csv, presetText] = await Promise.all([csvResponse.text(), presetResponse.text()]);
  const recordedNames = csv.split("\n", 1)[0].replace(/\r$/, "").split(",").slice(1);
  const preset = parseForensicsPreset(presetText, recordedNames);
  const file = new File([csv], FRAC_TREATMENT_FILE, { type: "text/csv" });

  const projects = await projectApi.getAvailableProjects();
  const names = new Set(projects.map(project => project.projectName.toLowerCase()));
  let projectName = FRAC_TREATMENT_PROJECT;
  for (let suffix = 2; names.has(projectName.toLowerCase()); suffix++) projectName = `${FRAC_TREATMENT_PROJECT} ${suffix}`;
  const project = await projectApi.createProject({ projectName });
  try {
    onProgress("Importing Stage 18 treatment — 5,400 samples…");
    const { sessionId } = await recordingApi.importCsv(file, { columnIndex: 0, format: "Iso8601" }, preset.calculatedChannels);
    try {
      const channels = await recordingApi.getChannels(sessionId);
      const channelId = (name: string) => {
        const matches = channels.filter(channel => channel.name === name);
        if (matches.length !== 1) throw new Error(`Missing or ambiguous sample channel: ${name}`);
        return matches[0].channelId;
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
      const selected = [PRESSURE, WELLHEAD, RATE, TARGET, BOTTOMHOLE];
      const right = [RATE, TARGET, BOTTOMHOLE];
      const uiState: InvestigationUiState = {
        selectedChannelNames: selected, selectedChannelIds: selected.map(channelId),
        rightAxisChannelNames: right, rightAxisChannelIds: right.map(channelId),
      };
      const saved = await investigationApi.exportSession(sessionId, {
        projectId: project.projectId, name: FRAC_TREATMENT_EXERCISE,
        uiState, description: "Investigate the 90-minute treatment. Use Find next hit, Timeline, hidden additive and pump channels, and anomaly detection. Bookmark observations and export evidence. All data and thresholds are illustrative.",
      });
      onProgress("Saving the completed example with four evidence bookmarks…");
      const bookmarks: ExportBookmarkChange[] = [];
      for (const item of evidence) {
        const { samples } = await recordingApi.getSamples(sessionId, item.sequence, 1);
        const sample = samples.find(value => value.sequence === item.sequence);
        if (!sample) throw new Error(`Evidence sample ${item.sequence} was not found.`);
        bookmarks.push({
          bookmarkId: crypto.randomUUID(), sampleSequence: item.sequence,
          timestampNanoseconds: Number(sample.timestampNanoseconds), title: item.title, annotation: item.note,
          chart: { windowStart: item.sequence - 60, windowCount: 240,
            channelNames: [...item.left, ...item.right], rightAxisNames: [...item.right] },
        });
      }
      // Verify every native breakpoint against its actual replay hit, in chronological order.
      for (const item of evidence) {
        const id = installed.get(item.title);
        if (!id) throw new Error(`Sample breakpoint not installed: ${item.title}`);
        const hit = await breakpointApi.runTo(sessionId, id, "forward");
        if (!hit.hitBreakpoint || hit.stop?.sequence !== item.sequence)
          throw new Error(`${item.title} did not match at sample ${item.sequence}.`);
      }
      await investigationApi.exportSession(sessionId, {
        projectId: project.projectId, name: FRAC_TREATMENT_COMPLETED,
        description: "Completed synthetic investigation with four observations and focused chart evidence. These illustrative patterns do not establish field diagnoses.",
        uiState, bookmarks, breakpointHit: { sequenceNumber: 3480,
          breakpointId: installed.get("Potential Screenout")!, label: "Potential Screenout" },
      });
      return { projectId: project.projectId, projectName, investigationId: saved.investigationId };
    } finally {
      await releaseReplaySession(sessionId);
    }
  } catch (error) {
    throw new Error(`Could not finish "${projectName}". Partial recordings or investigations may be available in Projects. ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}
