import { createMustangDemoProfile } from "../demo/mustangDrawProfile";
import { createFracQaQcProfile } from "./fracQaQcProfile";
import { createDefaultTriageRules, createRuleDraft, isRuleEnabled, type TriageRuleDraft } from "./triageRules";
import type { TriageChannelSchema } from "./triageApi";

export type BuiltInRuleCategory = "data-quality" | "hydraulic-fracturing" | "demonstration";

export interface RuleLibraryProfile {
  category: BuiltInRuleCategory;
  id: string;
  title: string;
  description: string;
  rules: TriageRuleDraft[];
}

export const maxEnabledTriageRules = 20;

function frozenRow(): TriageRuleDraft {
  return { ...createRuleDraft(), id: "library-frozen-row-30s", name: "Frozen telemetry row", kind: "FrozenRow", minimumSeconds: "30" };
}

// A separate, explicitly synthetic profile, using the exact CSV names and units
// in the nine Falcon 61H training treatments. Not a field alarm configuration.
export function createFalconDemoProfile(): TriageRuleDraft[] {
  const condition = (id: string, name: string, channelName: string, expectedUnit: string,
    operator: TriageRuleDraft["operator"], threshold: string, holdSeconds: string,
    conditionMode: TriageRuleDraft["conditionMode"] = "RateOfChange"): TriageRuleDraft => ({
    ...createRuleDraft(), id: `falcon-demo-${id}`, name, channelName, expectedUnit, operator,
    threshold, holdSeconds, conditionMode, ...(conditionMode === "RateOfChange" ? { lookbackSamples: "1" } : {}),
  });
  return [
    ...createDefaultTriageRules(),
    condition("pump", "Pump interruption", "Slurry_Rate_bpm", "bbl/min", "LessThan", "-0.7", "5"),
    condition("friction-reducer", "Friction reducer underdelivery", "Friction_Reducer_gpt", "gpt", "LessThan", "-0.03", "2"),
    condition("dry-additive", "Dry additive interruption", "Dry_Gel_Additive_lb_min", "lbs/min", "LessThan", "-0.3", "1"),
    condition("proppant", "Proppant delivery recovery", "Proppant_Conc_ppg", "ppg", "GreaterThan", "0.05", "2"),
    condition("biocide", "Biocide underdelivery", "Biocide_gpt", "gpt", "LessThan", "-0.008", "2"),
    condition("suction", "Low suction pressure", "Suction_Pressure_psi", "psi", "LessThan", "15", "10", "None"),
    condition("scale-inhibitor", "Scale inhibitor overdelivery", "Scale_Inhibitor_gpt", "gpt", "GreaterThan", "0.4", "10", "None"),
    condition("pressure-spike", "Treating pressure spike", "Treating_Pressure_psi", "psi", "GreaterThan", "300", "0"),
    { ...createRuleDraft(), id: "falcon-demo-frozen-wellhead", name: "Wellhead pressure flatline",
      kind: "FrozenChannel", channelName: "Wellhead_Pressure_psi", minimumSeconds: "30" },
    frozenRow(),
  ];
}

export function createRuleLibrary(includeFracProfiles: boolean): RuleLibraryProfile[] {
  const profiles: RuleLibraryProfile[] = [{
    id: "data-quality", category: "data-quality", title: "Data quality",
    description: "Industry-independent recording integrity checks. Select a channel for the disabled channel-specific templates before enabling them.",
    rules: [
      ...createDefaultTriageRules(),
      frozenRow(),
      { ...createRuleDraft(), id: "library-timestamp-gap", name: "Timestamp gap", kind: "MissingData", minimumSeconds: "2" },
      { ...createRuleDraft(), id: "library-missing-channel-data", name: "Missing channel data", kind: "MissingData", requiresChannel: true, minimumSeconds: "2", enabled: false },
      { ...createRuleDraft(), id: "library-frozen-channel", name: "Frozen channel", kind: "FrozenChannel", minimumSeconds: "30", enabled: false },
    ],
  }];
  if (includeFracProfiles) profiles.push(
    {
      id: "frac-qaqc", category: "hydraulic-fracturing", title: "Hydraulic fracturing QA/QC",
      description: "Illustrative screening rules requiring confirmed canonical pressure/rate names and units. Review before scanning; ordinary operational transitions may match.",
      rules: createFracQaQcProfile(),
    },
    {
      id: "falcon-demo", category: "demonstration", title: "Falcon 61H — Demonstration QA/QC",
      description: "Twelve rules tuned to synthetic Falcon 61H treatments 061–069 (including data quality). Training and regression testing only, not field limits.",
      rules: createFalconDemoProfile(),
    },
    {
      id: "mustang-draw-demo", category: "demonstration", title: "Mustang Draw — Demonstration QA/QC",
      description: "Eight rules for the 48 synthetic Mustang Draw treatments. Training only; not field limits or equipment diagnoses.",
      rules: createMustangDemoProfile(),
    },
  );
  return profiles;
}

export function ruleLibraryTitle(rule: TriageRuleDraft): string {
  return rule.name?.trim() || (rule.kind === "MissingRows" ? "Missing rows" :
    rule.kind === "DuplicateTimestamps" ? "Duplicate timestamps" : rule.kind);
}

export function missingLibraryRules(current: readonly TriageRuleDraft[], candidates: readonly TriageRuleDraft[]): TriageRuleDraft[] {
  const ids = new Set(current.map(rule => rule.id));
  return candidates.filter(rule => {
    if (ids.has(rule.id)) return false;
    ids.add(rule.id);
    return true;
  });
}

export function canAddLibraryRules(current: readonly TriageRuleDraft[], candidates: readonly TriageRuleDraft[]): boolean {
  const missing = missingLibraryRules(current, candidates);
  return missing.length > 0 && current.filter(isRuleEnabled).length + missing.filter(isRuleEnabled).length <= maxEnabledTriageRules;
}

export function addLibraryRules(current: TriageRuleDraft[], candidates: readonly TriageRuleDraft[]): TriageRuleDraft[] {
  if (!canAddLibraryRules(current, candidates)) return current;
  // Clone nested gates so edits cannot mutate the built-in definition.
  return [...current, ...structuredClone(missingLibraryRules(current, candidates))];
}

export function resetLibraryRule(rule: TriageRuleDraft, profiles: readonly RuleLibraryProfile[]): TriageRuleDraft | null {
  const original = profiles.flatMap(profile => profile.rules).find(candidate => candidate.id === rule.id);
  return original ? { ...structuredClone(original), enabled: rule.enabled } : null;
}

export function libraryChannelNotes(rule: TriageRuleDraft, channelNames: readonly string[],
  observedChannels: readonly TriageChannelSchema[]): string[] {
  const notes: string[] = [];
  for (const condition of [rule, ...(rule.gate ? [rule.gate] : [])]) {
    if (!condition.channelName.trim()) continue;
    const name = condition.channelName;
    const expectedUnit = condition.expectedUnit;
    const nameMatches = (candidate: string) => candidate.toLowerCase() === name.toLowerCase();
    const observations = observedChannels.filter(channel => nameMatches(channel.name));
    let status = "";
    if (channelNames.length === 0 && observedChannels.length === 0) status = " — scan to verify channel";
    else if (!channelNames.some(nameMatches) && observations.length === 0) status = " — not seen in scanned channels";
    else if (expectedUnit && observations.length > 0) {
      const incompatible = observations.some(channel => channel.valueType.toLowerCase() !== "numeric" ||
        channel.unit?.trim().toLowerCase() !== expectedUnit.toLowerCase());
      if (incompatible) status = " — incompatible unit or value type observed";
    }
    notes.push(`${name}${expectedUnit ? ` [${expectedUnit}]` : ""}${status}`);
  }
  return notes;
}
