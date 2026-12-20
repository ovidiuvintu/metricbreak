export type CalculationOperation = "Add" | "Subtract" | "Multiply" | "Divide" | "Integrate" | "RateOfChange";

export interface CalculatedChannel {
  name: string;
  unit: string | null;
  operation: CalculationOperation;
  leftChannel: string;
  rightChannel: string | null;
  scale: number;
  maximumIntervalSeconds?: number | null;
  resetAtStage?: boolean;
  version?: number;
}

export interface CalculationTemplate {
  label: string;
  inputs: string[];
  guidance: string;
  definition: Omit<CalculatedChannel, "leftChannel" | "rightChannel">;
}

export const calculationTemplates: CalculationTemplate[] = [
  {
    label: "Hydraulic horsepower",
    inputs: ["Treating pressure (psi)", "Slurry rate (bbl/min)"],
    guidance: "Pressure × slurry rate ÷ 40.8. Confirm the mapped channels use psi and bbl/min.",
    definition: { name: "Hydraulic horsepower", unit: "hp", operation: "Multiply", scale: 1 / 40.8 },
  },
  {
    label: "Slurry rate deviation",
    inputs: ["Actual rate (bbl/min)", "Target rate (bbl/min)"],
    guidance: "Actual minus target. Both inputs must use the same rate unit.",
    definition: { name: "Slurry rate deviation", unit: "bbl/min", operation: "Subtract", scale: 1 },
  },
  {
    label: "Clean/slurry rate ratio",
    inputs: ["Clean rate (bbl/min)", "Slurry rate (bbl/min)"],
    guidance: "Clean rate divided by slurry rate, expressed as a percent. Zero slurry rate gives no value.",
    definition: { name: "Clean/slurry rate ratio", unit: "%", operation: "Divide", scale: 100 },
  },
  {
    label: "Stage clean fluid volume",
    inputs: ["Clean rate (bbl/min)"],
    guidance: "Integrate recorded clean rate since each explicit stage marker; no gap interpolation.",
    definition: { name: "Stage clean fluid volume", unit: "bbl", operation: "Integrate", scale: 1 / 60, maximumIntervalSeconds: 5, resetAtStage: true },
  },
  {
    label: "Stage slurry volume",
    inputs: ["Slurry rate (bbl/min)"],
    guidance: "Integrate recorded slurry rate since each explicit stage marker; no gap interpolation.",
    definition: { name: "Stage slurry volume", unit: "bbl", operation: "Integrate", scale: 1 / 60, maximumIntervalSeconds: 5, resetAtStage: true },
  },
  {
    label: "Stage proppant mass",
    inputs: ["Measured proppant mass rate (lb/min)"],
    guidance: "Integrate a measured mass rate. Do not map concentration (PPA) or cumulative mass.",
    definition: { name: "Stage proppant mass", unit: "lb", operation: "Integrate", scale: 1 / 60, maximumIntervalSeconds: 5, resetAtStage: true },
  },
];

export function describeCalculation(c: CalculatedChannel): string {
  if (c.operation === "Integrate") {
    return `Integral of ${c.leftChannel} × ${c.scale} per second; ${c.resetAtStage ? "stage" : "recording"} reset; max interval ${c.maximumIntervalSeconds}s`;
  }
  if (c.operation === "RateOfChange") {
    return `Rate of change of ${c.leftChannel} × ${c.scale} per second; max interval ${c.maximumIntervalSeconds}s`;
  }
  const symbol = { Add: "+", Subtract: "−", Multiply: "×", Divide: "÷" }[c.operation];
  return `(${c.leftChannel} ${symbol} ${c.rightChannel}) × ${c.scale}`;
}
