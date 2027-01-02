import type { CalculatedChannel } from "../recordings/calculatedChannels";
import type { TriageRuleDraft } from "../triage/triageRules";

// The same definition is exported alongside the demo CSVs. These are fixture
// screening rules, deliberately not a recommendation for actual field limits.
const draft = (id: string, name: string, patch: Partial<TriageRuleDraft> = {}): TriageRuleDraft => ({
  id, name, enabled: true, kind: "Condition", channelName: "", operator: "GreaterThan",
  threshold: "", value: "", minimumSeconds: "", sampleCount: "", durationSeconds: "", ...patch,
});
function condition(id: string, name: string, channelName: string, expectedUnit: string,
  operator: TriageRuleDraft["operator"], threshold: string, holdSeconds: string, gateThreshold: string,
  gateOperator: TriageRuleDraft["operator"] = "GreaterThan"): TriageRuleDraft {
  return draft(`mustang-demo-${id}`, name, { channelName, expectedUnit, operator, threshold, holdSeconds,
    conditionMode: "None", gate: draft(`mustang-demo-${id}-gate`, "Pumping state",
      { channelName: "Slurry_Rate_BPM", expectedUnit: "bbl/min", operator: gateOperator, threshold: gateThreshold, conditionMode: "None" }) });
}

export function createMustangDemoProfile(): TriageRuleDraft[] {
  return [
    draft("default-missing-rows", "Missing rows", { kind: "MissingRows", sampleCount: "1" }),
    draft("default-duplicate-rows", "Duplicate timestamps", { kind: "DuplicateTimestamps", sampleCount: "1" }),
    condition("dry-fr", "Dry FR feeder interruption", "Dry_FR_Rate_LB_MIN", "lb/min", "LessThan", "0.1", "30", "70"),
    condition("biocide", "Biocide delivery interruption", "Biocide_Rate_GPM", "gal/min", "LessThan", "0.05", "30", "70"),
    condition("sand", "Blender sand surge", "Blender_Sand_Conc_PPA", "ppa", "GreaterThan", "3.4", "5", "70"),
    condition("pressure", "High treating pressure while pumping", "Treating_Pressure_PSI", "psi", "GreaterThan", "10400", "5", "80"),
    condition("offset", "Elevated annulus pressure while shut in", "Annulus_Pressure_PSI", "psi", "GreaterThan", "900", "10", "0.5", "LessThan"),
    draft("library-frozen-row-30s", "Frozen telemetry row", { kind: "FrozenRow", minimumSeconds: "30" }),
  ];
}

export function mustangCalculations(): CalculatedChannel[] {
  const formulas: [string, string, string][] = [
    ["Dry_FR_Conc_PPTG", "pptg", "Dry_FR_Rate_LB_MIN"],
    ["Liquid_FR_Conc_GPT", "gpt", "Liquid_FR_Rate_GPM"],
    ["Biocide_Conc_GPT", "gpt", "Biocide_Rate_GPM"],
    ["Scale_Inhibitor_Conc_GPT", "gpt", "Scale_Inhibitor_Rate_GPM"],
    ["Surfactant_Conc_GPT", "gpt", "Surfactant_Rate_GPM"],
  ];
  const result: CalculatedChannel[] = formulas.map(([name, unit, leftChannel]) => ({
    version: 1, name, unit, operation: "Divide", leftChannel, rightChannel: "Clean_Rate_BPM", scale: 1000 / 42,
  }));
  result.push({ version: 1, name: "Pressure_Rate_Derivative_dPdt", unit: "psi/sec",
    operation: "RateOfChange", leftChannel: "Treating_Pressure_PSI", rightChannel: null, scale: 1, maximumIntervalSeconds: 2 });
  return result;
}

export const mustangBreakpoint = {
  name: "High treating pressure while pumping", severity: "Critical", logicalOperator: "And",
  conditions: [
    { channelName: "Treating_Pressure_PSI", operator: "GreaterThan", threshold: 10400 },
    { channelName: "Slurry_Rate_BPM", operator: "GreaterThan", threshold: 80 },
  ],
} as const;
