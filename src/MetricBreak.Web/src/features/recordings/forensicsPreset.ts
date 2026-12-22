import type { AnomalySensitivity, AnomalyType } from "./anomalyScanTypes";
import type { BreakpointCondition, ComparisonOperator, LogicalOperator, StatefulBreakpointOptions } from "./breakpointApi";
import type { CalculatedChannel, CalculationOperation } from "./calculatedChannels";
import type { ChannelMetadata } from "./channelMetadata";

interface PresetCondition {
  channelName: string;
  operator: ComparisonOperator;
  threshold: number;
  stateful?: StatefulBreakpointOptions;
}

interface PresetRule {
  name: string;
  severity: "Info" | "Warning" | "Critical";
  logicalOperator?: LogicalOperator;
  conditions: PresetCondition[];
}

interface ScanRecipe {
  channelName: string;
  sensitivity: AnomalySensitivity;
  types: AnomalyType[];
}

export interface ForensicsPreset {
  schemaVersion: 1;
  name: string;
  calculatedChannels: CalculatedChannel[];
  breakpoints: PresetRule[];
  anomalyScans: ScanRecipe[];
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a preset object.");
  return value as Record<string, unknown>;
}

function list(value: unknown, maximum: number): unknown[] {
  if (!Array.isArray(value) || value.length > maximum) throw new Error("Invalid preset list or too many entries.");
  return value;
}

function label(value: unknown, maximum = 100): string {
  if (typeof value !== "string" || !value || value.trim() !== value || value.length > maximum) {
    throw new Error("Invalid preset name or channel.");
  }
  return value;
}

function choice<T extends string>(value: unknown, options: readonly T[]): T {
  const selected = options.find(option => option === value);
  if (!selected) throw new Error("Unsupported preset operation or option.");
  return selected;
}

function finite(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("Preset numbers must be finite.");
  return value;
}

function requireChannel(name: string, names: string[]): string {
  if (names.filter(candidate => candidate === name).length !== 1) {
    throw new Error(`Preset requires exactly one channel named "${name}".`);
  }
  return name;
}

/** Portable names are resolved against the newly imported recording, never saved GUIDs. */
export function parseForensicsPreset(text: string, recordedNames: string[]): ForensicsPreset {
  if (text.length > 32768) throw new Error("Preset exceeds the 32 KB limit.");
  const raw = object(JSON.parse(text));
  if (raw.schemaVersion !== 1) throw new Error("Unsupported preset schema version.");
  const name = label(raw.name);
  const names = [...recordedNames];
  const calculatedChannels = list(raw.calculatedChannels, 16).map((item): CalculatedChannel => {
    const d = object(item);
    const channelName = label(d.name);
    if (names.some(n => n.toLowerCase() === channelName.toLowerCase())) throw new Error(`Duplicate channel "${channelName}".`);
    const operation: CalculationOperation = choice(d.operation, ["Add", "Subtract", "Multiply", "Divide", "Integrate", "RateOfChange"] as const);
    const timeBased = operation === "Integrate" || operation === "RateOfChange";
    const scale = finite(d.scale);
    const interval = timeBased ? finite(d.maximumIntervalSeconds) : null;
    if ((d.version !== undefined && d.version !== 1) || scale === 0 ||
        (timeBased ? interval! <= 0 || d.rightChannel != null : d.maximumIntervalSeconds != null) ||
        (d.resetAtStage !== undefined && typeof d.resetAtStage !== "boolean") ||
        (d.resetAtStage === true && operation !== "Integrate")) {
      throw new Error("Invalid calculated channel options.");
    }
    const definition: CalculatedChannel = {
      name: channelName, unit: d.unit == null ? null : label(d.unit, 32), operation,
      leftChannel: requireChannel(label(d.leftChannel), recordedNames),
      rightChannel: timeBased ? null : requireChannel(label(d.rightChannel), recordedNames),
      scale, maximumIntervalSeconds: interval, resetAtStage: d.resetAtStage === true, version: 1,
    };
    names.push(channelName);
    return definition;
  });
  const breakpoints = list(raw.breakpoints, 16).map((item): PresetRule => {
    const rule = object(item);
    const conditions = list(rule.conditions, 16).map((entry): PresetCondition => {
      const c = object(entry);
      let stateful: PresetCondition["stateful"];
      if (c.stateful != null) {
        const state = object(c.stateful);
        const only = (...allowed: string[]) => Object.keys(state).every(key => allowed.includes(key));
        if (state.kind === "RateOfChange" && state.lookbackSamples === 1 && only("kind", "lookbackSamples")) {
          stateful = { kind: "RateOfChange", lookbackSamples: 1 };
        } else if (state.kind === "None" && only("kind", "minHoldSeconds") &&
            typeof state.minHoldSeconds === "number" && Number.isFinite(state.minHoldSeconds) && state.minHoldSeconds > 0) {
          stateful = { kind: "None", minHoldSeconds: state.minHoldSeconds };
        } else if (state.kind === "Flatline" && only("kind", "minWindowSamples", "flatlineTolerance", "ignoreZeroValues") &&
            typeof state.minWindowSamples === "number" && Number.isSafeInteger(state.minWindowSamples) && state.minWindowSamples >= 2 &&
            typeof state.flatlineTolerance === "number" && Number.isFinite(state.flatlineTolerance) && state.flatlineTolerance >= 0 &&
            typeof state.ignoreZeroValues === "boolean") {
          stateful = { kind: "Flatline", minWindowSamples: state.minWindowSamples,
            flatlineTolerance: state.flatlineTolerance, ignoreZeroValues: state.ignoreZeroValues };
        } else {
          throw new Error("Unsupported preset stateful condition.");
        }
      }
      return {
        channelName: requireChannel(label(c.channelName), names),
        operator: choice(c.operator, ["GreaterThan", "GreaterThanOrEqual", "LessThan", "LessThanOrEqual", "Equal", "NotEqual"] as const),
        threshold: finite(c.threshold), stateful,
      };
    });
    if (!conditions.length || (conditions.length === 1 && rule.logicalOperator != null)) throw new Error("Invalid preset breakpoint.");
    return {
      name: label(rule.name),
      severity: choice(rule.severity, ["Info", "Warning", "Critical"] as const),
      logicalOperator: conditions.length > 1 ? choice(rule.logicalOperator, ["And", "Or"] as const) : undefined,
      conditions,
    };
  });
  const anomalyScans = list(raw.anomalyScans, 16).map((item): ScanRecipe => {
    const scan = object(item);
    const types = list(scan.types, 4).map(type => choice(type, ["Spike", "Dropout", "StepChange", "Flatline"] as const));
    if (!types.length) throw new Error("A scan recipe requires an anomaly type.");
    return {
      channelName: requireChannel(label(scan.channelName), names),
      sensitivity: choice(scan.sensitivity, ["Sensitive", "Balanced", "Conservative"] as const),
      types,
    };
  });
  return { schemaVersion: 1, name, calculatedChannels, breakpoints, anomalyScans };
}

export function bindPresetBreakpoints(preset: ForensicsPreset, channels: ChannelMetadata[]) {
  const bind = (name: string) => {
    const matches = channels.filter(channel => channel.name === name &&
      (!channel.valueType || channel.valueType === "Numeric"));
    if (matches.length !== 1) throw new Error(`Preset requires exactly one numeric channel named "${name}".`);
    return matches[0].channelId;
  };
  // Validate every reference (including scan recipes) before issuing any create request.
  for (const recipe of preset.anomalyScans) bind(recipe.channelName);
  return preset.breakpoints.map(rule => ({
    name: rule.name,
    logicalOperator: rule.logicalOperator,
    conditions: rule.conditions.map(({ channelName, ...c }): BreakpointCondition => ({
      ...c, channelId: bind(channelName),
    })),
  }));
}
