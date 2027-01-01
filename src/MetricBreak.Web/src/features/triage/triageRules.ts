import type { ComparisonOperator, StatefulConditionKind } from "../recordings/breakpointApi";
import type { TriageRuleKind, TriageRuleRequest } from "./triageApi";

export interface TriageRuleDraft {
  id: string;
  name?: string;
  // An unbound missing-channel template must be mapped before it is enabled.
  requiresChannel?: boolean;
  // Older saved drafts have no enabled flag and remain enabled.
  enabled?: boolean;
  kind: TriageRuleKind;
  channelName: string;
  operator: ComparisonOperator;
  threshold: string;
  value: string;
  minimumSeconds: string;
  sampleCount: string;
  durationSeconds: string;
  conditionMode?: StatefulConditionKind;
  holdSeconds?: string;
  tolerance?: string;
  lookbackSamples?: string;
  expectedUnit?: string;
  gate?: TriageRuleDraft;
}

export const ruleKindOptions: { value: TriageRuleKind; label: string }[] = [
  { value: "Condition", label: "Channel condition" },
  { value: "MissingData", label: "Missing data" },
  { value: "RequiredChannel", label: "Required channel" },
  { value: "AbsentChannel", label: "Absent channel" },
  { value: "MinimumSamples", label: "Minimum samples" },
  { value: "MaximumSamples", label: "Maximum samples" },
  { value: "MinimumDuration", label: "Minimum duration" },
  { value: "MaximumDuration", label: "Maximum duration" },
  { value: "MissingRows", label: "Missing rows" },
  { value: "DuplicateTimestamps", label: "Duplicate rows" },
  { value: "FrozenChannel", label: "Frozen channel" },
  { value: "FrozenRow", label: "Frozen row" },
];

export const conditionOperators: { value: ComparisonOperator; label: string }[] = [
  { value: "GreaterThan", label: ">" },
  { value: "GreaterThanOrEqual", label: ">=" },
  { value: "LessThan", label: "<" },
  { value: "LessThanOrEqual", label: "<=" },
  { value: "Equal", label: "==" },
  { value: "NotEqual", label: "!=" },
  { value: "Changed", label: "Changed" },
  { value: "RisingEdge", label: "Rising edge" },
  { value: "FallingEdge", label: "Falling edge" },
];

export function createRuleDraft(): TriageRuleDraft {
  return {
    id: crypto.randomUUID(),
    enabled: true,
    kind: "Condition",
    channelName: "",
    operator: "GreaterThan",
    threshold: "",
    value: "",
    minimumSeconds: "",
    sampleCount: "",
    durationSeconds: "",
  };
}

export function createDefaultTriageRules(): TriageRuleDraft[] {
  return [
    {
      ...createRuleDraft(),
      id: "default-missing-rows",
      kind: "MissingRows",
      sampleCount: "1",
    },
    {
      ...createRuleDraft(),
      id: "default-duplicate-rows",
      kind: "DuplicateTimestamps",
      sampleCount: "1",
    },
  ];
}

export function withDefaultTriageRules(rules: TriageRuleDraft[]): TriageRuleDraft[] {
  const defaults = createDefaultTriageRules();
  const hasMissingRows = rules.some((rule) => rule.kind === "MissingRows");
  const hasDuplicateRows = rules.some((rule) => rule.kind === "DuplicateTimestamps");
  return [
    ...(hasMissingRows ? [] : [defaults[0]]),
    ...(hasDuplicateRows ? [] : [defaults[1]]),
    ...rules,
  ];
}

export function createMissingChannelRule(channelName: string): TriageRuleDraft {
  return {
    ...createRuleDraft(),
    id: `auto-missing-channel-${channelName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    kind: "MissingData",
    channelName,
    minimumSeconds: "1",
  };
}

export function isRuleEnabled(draft: TriageRuleDraft): boolean {
  return draft.enabled !== false;
}

export function ruleDraftError(draft: TriageRuleDraft, number: number): string | null {
  if (!isRuleEnabled(draft)) return null;
  const parsed = parseDraft(draft, number);
  return "error" in parsed ? parsed.error : null;
}

export function rulesFromDrafts(drafts: TriageRuleDraft[]): { rules: TriageRuleRequest[] } | { error: string } {
  const rules: TriageRuleRequest[] = [];
  for (let index = 0; index < drafts.length; index++) {
    if (!isRuleEnabled(drafts[index])) continue;
    const parsed = parseDraft(drafts[index], index + 1);
    if ("error" in parsed) return parsed;
    rules.push(parsed.rule);
  }

  return { rules };
}

function parseDraft(draft: TriageRuleDraft, number: number): { rule: TriageRuleRequest } | { error: string } {
  const label = `Rule ${number}`;
  const name = draft.name?.trim();
  if (name && (name.length > 100 || Array.from(name).some(char => { const code = char.charCodeAt(0); return code < 32 || (code >= 127 && code <= 159); })))
    return { error: `${label} name must be at most 100 characters without control characters.` };
  const named = name ? { name } : {};
  const channelName = draft.channelName.trim();

  if (draft.kind === "Condition") {
    if (!channelName) return { error: `${label} needs a channel name.` };
    const mode = draft.conditionMode ?? "None";
    const hold = draft.holdSeconds?.trim() ? parseNumber(draft.holdSeconds) : 0;
    const tolerance = draft.tolerance?.trim() ? parseNumber(draft.tolerance) : 0;
    const lookback = draft.lookbackSamples?.trim() ? parseNumber(draft.lookbackSamples) : 1;
    const stateful = mode !== "None" || !!draft.holdSeconds?.trim();
    if (hold === null || hold < 0) return { error: `${label} needs a nonnegative hold duration.` };
    if (mode === "Flatline" && (tolerance === null || tolerance < 0))
      return { error: `${label} needs a nonnegative tolerance.` };
    if (mode === "RateOfChange" && (lookback === null || !Number.isInteger(lookback) || lookback < 1))
      return { error: `${label} needs a positive whole number of lookback samples.` };
    if (stateful && mode !== "Flatline" && ["Changed", "RisingEdge", "FallingEdge"].includes(draft.operator))
      return { error: `${label} needs a threshold operator for a stateful condition.` };
    const needsThreshold = mode !== "Flatline" && draft.operator !== "Changed";
    const threshold = parseNumber(draft.threshold);
    if (needsThreshold && threshold === null) {
      return { error: `${label} needs a finite threshold.` };
    }
    const gate = draft.gate ? parseDraft(draft.gate, number) : undefined;
    if (gate && "error" in gate) return gate;
    return {
      rule: {
        kind: "Condition",
        ...named,
        expectedUnit: draft.expectedUnit || undefined,
        gate: gate && "rule" in gate ? gate.rule : undefined,
        channelName,
        operator: mode === "Flatline" ? "Equal" : draft.operator,
        threshold: mode === "Flatline" ? 0 : threshold ?? 0,
        value: mode === "None" ? draft.value.trim() || undefined : undefined,
        ...(stateful ? { stateful: {
          kind: mode,
          minHoldSeconds: hold,
          ...(mode === "Flatline" ? { flatlineTolerance: tolerance ?? 0 } : {}),
          ...(mode === "RateOfChange" ? { lookbackSamples: lookback ?? 1 } : {}),
        } } : {}),
      },
    };
  }

  if (draft.kind === "MissingData") {
    if (draft.requiresChannel && !channelName) return { error: `${label} needs a channel name.` };
    const minimumSeconds = parseNumber(draft.minimumSeconds);
    if (minimumSeconds === null || minimumSeconds <= 0) {
      return { error: `${label} needs a missing-data duration greater than zero.` };
    }
    return {
      rule: {
        kind: "MissingData",
        ...named,
        channelName: channelName || undefined,
        minimumSeconds,
      },
    };
  }

  if (draft.kind === "RequiredChannel" || draft.kind === "AbsentChannel") {
    if (!channelName) return { error: `${label} needs a channel name.` };
    return { rule: { ...named, kind: draft.kind, channelName } };
  }

  if (draft.kind === "MinimumSamples" || draft.kind === "MaximumSamples") {
    const sampleCount = parseCount(draft.sampleCount);
    if (sampleCount === null) return { error: `${label} needs a sample count of zero or more.` };
    return { rule: { ...named, kind: draft.kind, sampleCount } };
  }

  if (draft.kind === "MissingRows") {
    const sampleCount = parseCount(draft.sampleCount);
    if (sampleCount === null || sampleCount < 1) {
      return { error: `${label} needs a missing-row count of one or more.` };
    }
    return { rule: { ...named, kind: "MissingRows", sampleCount } };
  }

  if (draft.kind === "DuplicateTimestamps") {
    const sampleCount = parseCount(draft.sampleCount);
    if (sampleCount === null || sampleCount < 1) {
      return { error: `${label} needs a duplicate-timestamp count of one or more.` };
    }
    return { rule: { ...named, kind: "DuplicateTimestamps", sampleCount } };
  }

  if (draft.kind === "FrozenChannel") {
    if (!channelName) return { error: `${label} needs a channel name.` };
    const minimumSeconds = parseNumber(draft.minimumSeconds);
    if (minimumSeconds === null || minimumSeconds <= 0) {
      return { error: `${label} needs a duration greater than zero.` };
    }
    return { rule: { ...named, kind: "FrozenChannel", channelName, minimumSeconds } };
  }

  if (draft.kind === "FrozenRow") {
    const minimumSeconds = parseNumber(draft.minimumSeconds);
    if (minimumSeconds === null || minimumSeconds <= 0) {
      return { error: `${label} needs a duration greater than zero.` };
    }
    return { rule: { ...named, kind: "FrozenRow", minimumSeconds } };
  }

  const durationSeconds = parseNumber(draft.durationSeconds);
  if (durationSeconds === null || durationSeconds < 0) {
    return { error: `${label} needs a duration of zero or more seconds.` };
  }
  return { rule: { ...named, kind: draft.kind, durationSeconds } };
}

function parseNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

function parseCount(text: string): number | null {
  const value = parseNumber(text);
  if (value === null || value < 0 || !Number.isInteger(value)) return null;
  return value;
}
