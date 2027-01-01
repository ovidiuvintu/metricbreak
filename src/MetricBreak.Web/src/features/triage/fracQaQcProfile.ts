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
    pressure({ id: "frac-pressure-rise", name: "Sustained pressure rise", conditionMode: "RateOfChange", threshold: "100", holdSeconds: "5",
      gate: rate({ id: "frac-pressure-rise-gate", conditionMode: "RateOfChange", operator: "LessThanOrEqual", threshold: "0", holdSeconds: "5" }) }),
    pressure({ id: "frac-pressure-flatline", name: "Pressure flatline while pumping", conditionMode: "Flatline", tolerance: "1", holdSeconds: "15",
      gate: rate({ id: "frac-pressure-flatline-gate", threshold: "10", holdSeconds: "15" }) }),
    rate({ id: "frac-rate-drop", name: "Rapid slurry rate reduction", conditionMode: "RateOfChange", operator: "LessThan", threshold: "-10" }),
    { ...createRuleDraft(), id: "frac-pressure-missing", name: "Missing treating pressure", kind: "MissingData", channelName: "Treating_Pressure", minimumSeconds: "2" },
    { ...createRuleDraft(), id: "frac-rate-missing", name: "Missing slurry rate", kind: "MissingData", channelName: "Slurry_Rate", minimumSeconds: "2" },
  ];
}
