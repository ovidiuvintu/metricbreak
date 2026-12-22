import { investigationApi } from "../investigations/investigationApi";
import type { ExportBookmarkChange, InvestigationUiState } from "../investigations/investigationTypes";
import { projectApi } from "../projects/projectApi";
import { breakpointApi } from "./breakpointApi";
import { bindPresetBreakpoints, parseForensicsPreset } from "./forensicsPreset";
import { recordingApi } from "./recordingApi";
import { releaseReplaySession } from "./sessionLifecycle";

export const FOUR_STAGE_PROJECT = "Four-Stage Additive Forensics";
export const FOUR_STAGE_FILE = "frac_four_stages_8hr_additives.csv";
export const FOUR_STAGE_EXERCISE = "Investigate four stages";
export const FOUR_STAGE_COMPLETED = "Completed additive forensics example";
const PRESSURE = "Treating_Pressure_psi";
const WELLHEAD = "Wellhead_Pressure_psi";
const RATE = "Slurry_Rate_bpm";
const TARGET = "Slurry_Rate_Target_bpm";
const SUCTION = "Suction_Pressure_psi";
const TEMPERATURE = "Wellhead_Temp_F";
const BOTTOMHOLE = "Bottomhole_Proppant_ppg";

// Each bookmark points to an observed sample, not a synthesized event timestamp.
// Different events use different chart channels so chemical failures remain easy
// to inspect without plotting all 35 channels simultaneously.
const evidence = [
  { sequence: 1560, title: "ANOM-01 — Pump trip", note: "Pump count and actual rate fall while the rate target remains high.", left: [PRESSURE], right: [RATE, TARGET, "Active_Pump_Count"] },
  { sequence: 2700, title: "ANOM-02 — Friction reducer loss of prime", note: "Reported friction reducer delivery falls below its programmed target.", left: ["Friction_Reducer_gpt", "Friction_Reducer_Target_gpt"], right: [] },
  { sequence: 4800, title: "ANOM-03 — Treating pressure signal spike", note: "Compare the isolated treating-pressure spike with other pressure gauges before attributing it to the process.", left: [PRESSURE, WELLHEAD, "Pump_Discharge_Pressure_psi"], right: [] },
  { sequence: 8520, title: "ANOM-04 — Biocide delivery interruption", note: "Reported biocide dose falls while the target remains nonzero.", left: ["Biocide_gpt", "Biocide_Target_gpt"], right: [] },
  { sequence: 10080, title: "ANOM-05 — Low blender level and suction", note: "Low tub level, suction pressure and slurry rate coincide. Cavitation is a hypothesis, not a field diagnosis.", left: [SUCTION, "Blender_Tub_Level_pct"], right: [RATE] },
  { sequence: 12149, title: "ANOM-06 — Temperature flatline", note: "Thirty consecutive identical temperature readings satisfy the frozen-signal rule.", left: [TEMPERATURE], right: [] },
  { sequence: 16080, title: "ANOM-07 — Scale inhibitor overfeed", note: "Reported scale inhibitor delivery exceeds the target by the configured ratio.", left: ["Scale_Inhibitor_gpt", "Scale_Inhibitor_Target_gpt"], right: [] },
  { sequence: 17640, title: "ANOM-08 — Dry additive underdelivery", note: "Dry gel additive delivery falls below half of its target.", left: ["Dry_Gel_Additive_lb_min", "Dry_Gel_Additive_Target_lb_min"], right: [] },
  { sequence: 19843, title: "ANOM-09 — Screenout-like pressure and rate", note: "The combined pressure, slurry-rate and bottomhole-proppant rule first matches here, after the planted ramp begins.", left: [PRESSURE], right: [RATE, BOTTOMHOLE] },
  { sequence: 23110, title: "ANOM-10 — Suction sensor dropout", note: "The suction measurement is missing for longer than the illustrative ten-second threshold. The row timestamps are still present.", left: [SUCTION], right: [RATE] },
  { sequence: 24600, title: "ANOM-11 — Proppant overfeed", note: "Reported surface proppant concentration exceeds its target; compare the lagged bottomhole channel.", left: ["Proppant_Conc_ppg", "Proppant_Conc_Target_ppg", BOTTOMHOLE], right: [] },
  { sequence: 26700, title: "ANOM-12 — Wellhead pressure disagreement", note: "A step in the wellhead gauge creates a disagreement with treating pressure; this planted sensor bias is not proof of a process pressure change.", left: [PRESSURE, WELLHEAD], right: ["Wellhead_minus_Treating_psi"] },
] as const;

export async function createFourStageAdditiveProject(onProgress: (message: string) => void) {
  onProgress("Loading the bundled eight-hour recording and import preset…");
  const [csvResponse, presetResponse] = await Promise.all([
    fetch(`/samples/${FOUR_STAGE_FILE}`),
    fetch("/samples/frac_four_stages_8hr_additives_presets.json"),
  ]);
  if (!csvResponse.ok || !presetResponse.ok)
    throw new Error("The bundled Four-Stage Additive Forensics files could not be loaded.");
  const [csv, presetText] = await Promise.all([csvResponse.text(), presetResponse.text()]);
  const recordedNames = csv.split("\n", 1)[0].replace(/\r$/, "").split(",").slice(1);
  const preset = parseForensicsPreset(presetText, recordedNames);
  const file = new File([csv], FOUR_STAGE_FILE, { type: "text/csv" });

  const projects = await projectApi.getAvailableProjects();
  const names = new Set(projects.map(project => project.projectName.toLowerCase()));
  let projectName = FOUR_STAGE_PROJECT;
  for (let suffix = 2; names.has(projectName.toLowerCase()); suffix++)
    projectName = `${FOUR_STAGE_PROJECT} ${suffix}`;
  const project = await projectApi.createProject({ projectName });

  try {
    onProgress("Importing 28,800 samples and ten calculated channels…");
    const { sessionId } = await recordingApi.importCsv(file, { columnIndex: 0, format: "Iso8601" }, preset.calculatedChannels);
    try {
      const channels = await recordingApi.getChannels(sessionId);
      const channelId = (name: string) => {
        const found = channels.filter(channel => channel.name === name);
        if (found.length !== 1) throw new Error(`Missing or ambiguous sample channel: ${name}`);
        return found[0].channelId;
      };
      onProgress("Installing process, additive-delivery and sensor-integrity breakpoints…");
      const installed = new Map<string, string>();
      for (const rule of bindPresetBreakpoints(preset, channels)) {
        const created = rule.conditions.length === 1
          ? await breakpointApi.create(sessionId, rule.conditions[0])
          : await breakpointApi.createComposite(sessionId, {
            logicalOperator: rule.logicalOperator!, conditions: rule.conditions,
          });
        installed.set(rule.name, created.breakpointId);
      }
      // These two native rules are additional to the portable preset.
      await breakpointApi.create(sessionId, {
        channelId: channelId(TEMPERATURE), operator: "GreaterThan", threshold: 0,
        stateful: { kind: "Flatline", minWindowSamples: 30, flatlineTolerance: 0, ignoreZeroValues: true },
      });
      await breakpointApi.createMissingData(sessionId, { channelId: channelId(SUCTION), minimumSeconds: 10 });

      const selected = [PRESSURE, WELLHEAD, TARGET, RATE];
      const right = [TARGET, RATE];
      const uiState: InvestigationUiState = {
        selectedChannelNames: selected, selectedChannelIds: selected.map(channelId),
        rightAxisChannelNames: right, rightAxisChannelIds: right.map(channelId),
      };
      const exercise = await investigationApi.exportSession(sessionId, {
        projectId: project.projectId, name: FOUR_STAGE_EXERCISE, uiState,
        description: "Advanced synthetic training exercise. Find next hit, inspect the hidden additive and sensor channels, compare measured delivery with targets, navigate the four stages and bookmark meaningful events. All thresholds and data are illustrative. Timeline labels identify planted episodes; use the completed example to compare your findings.",
      });

      onProgress("Saving the completed investigation and twelve evidence bookmarks…");
      const bookmarks: ExportBookmarkChange[] = [];
      for (const item of evidence) {
        const { samples } = await recordingApi.getSamples(sessionId, item.sequence, 1);
        const sample = samples.find(value => value.sequence === item.sequence);
        if (!sample) throw new Error(`Sample evidence not found: ${item.sequence}`);
        bookmarks.push({
          bookmarkId: crypto.randomUUID(), sampleSequence: item.sequence,
          timestampNanoseconds: Number(sample.timestampNanoseconds), title: item.title, annotation: item.note,
          chart: { windowStart: item.sequence - 60, windowCount: 360,
            channelNames: [...item.left, ...item.right], rightAxisNames: [...item.right] },
        });
      }
      const biasRule = installed.get("Wellhead pressure disagreement");
      if (!biasRule) throw new Error("The pressure-disagreement rule was not installed.");
      const hit = await breakpointApi.runTo(sessionId, biasRule, "forward");
      if (!hit.hitBreakpoint || hit.stop?.sequence !== 26700)
        throw new Error("The pressure-disagreement example did not match at sample 26700.");
      await investigationApi.exportSession(sessionId, {
        projectId: project.projectId, name: FOUR_STAGE_COMPLETED,
        description: "Completed synthetic exercise with twelve bookmarked observations and focused chart context. Review the evidence and export an engineering investigation report. These artificial signatures do not establish actual equipment diagnoses or operating limits.",
        uiState, bookmarks, breakpointHit: { sequenceNumber: 26700, breakpointId: biasRule, label: "Wellhead pressure disagreement" },
      });
      return { projectId: project.projectId, projectName, investigationId: exercise.investigationId };
    } finally {
      await releaseReplaySession(sessionId);
    }
  } catch (error) {
    throw new Error(`Could not finish "${projectName}". Partial recordings or investigations may be available in Projects. ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}
