import { createRuleDraft, type TriageRuleDraft } from "./triageRules";

// Illustrative screening thresholds, not equipment limits or diagnoses.
export function createFracQaQcProfile(): TriageRuleDraft[] {
  const pressure = (patch: Partial<TriageRuleDraft>): TriageRuleDraft => ({
    ...createRuleDraft(), channelName: "Treating_Pressure", expectedUnit: "psi", ...patch,
  });
  const rate = (patch: Partial<TriageRuleDraft>): TriageRuleDraft => ({
    ...createRuleDraft(), channelName: "Slurry_Rate", expectedUnit: "bbl/min", ...patch,
  });
  return [
    pressure({ id: "frac-pressure-rise", conditionMode: "RateOfChange", threshold: "100", holdSeconds: "5",
      gate: rate({ conditionMode: "RateOfChange", operator: "LessThanOrEqual", threshold: "0", holdSeconds: "5" }) }),
    pressure({ id: "frac-pressure-flatline", conditionMode: "Flatline", tolerance: "1", holdSeconds: "15",
      gate: rate({ threshold: "10", holdSeconds: "15" }) }),
    rate({ id: "frac-rate-drop", conditionMode: "RateOfChange", operator: "LessThan", threshold: "-10" }),
    { ...createRuleDraft(), id: "frac-pressure-missing", kind: "MissingData", channelName: "Treating_Pressure", minimumSeconds: "2" },
    { ...createRuleDraft(), id: "frac-rate-missing", kind: "MissingData", channelName: "Slurry_Rate", minimumSeconds: "2" },
  ];
}
