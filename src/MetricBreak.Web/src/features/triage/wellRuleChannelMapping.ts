import type { TriageChannelSchema, TriageRuleRequest } from "./triageApi";

export interface WellRecordingSchema {
  recordingId: string;
  channels: TriageChannelSchema[];
}

export interface ConfirmedRuleChannel {
  requested: string;
  channel: TriageChannelSchema;
}

interface ChannelUse {
  rule: TriageRuleRequest;
  gate: boolean;
  label: string;
}

export interface RuleChannelRequirement {
  requested: string;
  uses: ChannelUse[];
}

export interface ChannelMappingRow {
  requirement: RuleChannelRequirement;
  candidates: TriageChannelSchema[];
  exact: TriageChannelSchema | undefined;
  confirmed: TriageChannelSchema | undefined;
  suggested: TriageChannelSchema | undefined;
  invalidConfirmation: boolean;
  resolved: boolean;
}

const nameKey = (name: string) => name.trim().toLowerCase();
const unitKey = (unit: string | null | undefined): string => {
  const value = unit?.trim() ?? "";
  // Only known non-SI spellings are case insensitive. MPa and mPa are not equivalent.
  return ["psi", "bbl/min", "gpt", "ppg", "lbs/min", "lb/min"].includes(value.toLowerCase()) ? value.toLowerCase() : value;
};
const typeKey = (type: string) => type.toLowerCase();

function needsMapping(rule: TriageRuleRequest): boolean {
  // Presence/absence rules intentionally test the literal configured name.
  return !!rule.channelName && ["Condition", "MissingData", "FrozenChannel"].includes(rule.kind);
}

export function ruleChannelRequirements(rules: TriageRuleRequest[]): RuleChannelRequirement[] {
  const requirements = new Map<string, RuleChannelRequirement>();
  function add(rule: TriageRuleRequest, label: string, gate = false) {
    if (needsMapping(rule)) {
      const requested = rule.channelName!.trim();
      const key = nameKey(requested);
      const requirement = requirements.get(key) ?? { requested, uses: [] };
      requirement.uses.push({ rule, label, gate });
      requirements.set(key, requirement);
    }
    if (rule.gate) add(rule.gate, label, true);
  }
  rules.forEach((rule, index) => add(rule, rule.name || `Rule ${index + 1}`));
  return [...requirements.values()];
}

function compatible(channel: TriageChannelSchema, use: ChannelUse): boolean {
  const { rule, gate } = use;
  const type = typeKey(channel.valueType);
  if (!["numeric", "boolean", "categorical"].includes(type)) return false;
  if (rule.kind !== "Condition") return true;
  if (rule.expectedUnit && (type !== "numeric" || unitKey(channel.unit) !== unitKey(rule.expectedUnit))) return false;
  if (type === "numeric") return true;
  if (gate || (rule.stateful?.kind && rule.stateful.kind !== "None")) return false;
  if (rule.operator === "Changed") return true;
  if (type === "boolean" && ["RisingEdge", "FallingEdge"].includes(rule.operator ?? "")) return true;
  if (!["Equal", "NotEqual"].includes(rule.operator ?? "") || !rule.value?.trim()) return false;
  return type === "categorical" || /^(true|false)$/i.test(rule.value.trim());
}

function sameChannel(a: TriageChannelSchema, b: TriageChannelSchema): boolean {
  return nameKey(a.name) === nameKey(b.name) && unitKey(a.unit) === unitKey(b.unit) &&
    typeKey(a.valueType) === typeKey(b.valueType);
}

function commonChannels(schemas: WellRecordingSchema[]): TriageChannelSchema[] {
  if (!schemas.length) return [];
  // Index by the same case-insensitive name used by the evaluator. A duplicate
  // case-insensitive name is ambiguous, not a candidate for automatic mapping.
  const indexes = schemas.map(schema => {
    const index = new Map<string, TriageChannelSchema | null>();
    for (const channel of schema.channels) {
      const key = nameKey(channel.name);
      index.set(key, index.has(key) ? null : channel);
    }
    return index;
  });
  return schemas[0].channels.filter(channel => indexes.every(index => {
    const match = index.get(nameKey(channel.name));
    return !!match && sameChannel(channel, match);
  })).sort((a, b) => a.name.localeCompare(b.name));
}

const compactName = (name: string) => nameKey(name).replace(/[^a-z0-9]/g, "");

function semanticName(name: string, unit: string | null): string {
  // Strip only recognized, delimited unit suffixes that agree with real metadata.
  // Never assign a unit based on the suffix itself.
  const suffixes: Record<string, string[]> = {
    psi: ["psi"], kPa: ["kpa"], MPa: ["mpa"], bar: ["bar"],
    "bbl/min": ["bpm", "bbl_min", "bbl/min", "bblmin"],
    gpt: ["gpt"], ppg: ["ppg"], "lbs/min": ["lb_min", "lbs_min", "lb/min", "lbs/min"],
    "lb/min": ["lb_min", "lb/min"],
  };
  const value = nameKey(name);
  for (const suffix of suffixes[unitKey(unit)] ?? []) {
    for (const separator of ["_", " ", "-"]) {
      const ending = separator + suffix;
      if (value.endsWith(ending)) return compactName(value.slice(0, -ending.length));
    }
  }
  return compactName(value);
}

export function buildChannelMappingRows(requirements: RuleChannelRequirement[], schemas: WellRecordingSchema[],
  saved: ConfirmedRuleChannel[]): ChannelMappingRow[] {
  const common = commonChannels(schemas);
  return requirements.map(requirement => {
    const candidates = common.filter(channel => requirement.uses.every(use => compatible(channel, use)));
    const key = nameKey(requirement.requested);
    const exact = candidates.find(channel => nameKey(channel.name) === key);
    const existing = saved.find(mapping => nameKey(mapping.requested) === key);
    const confirmed = existing && candidates.find(channel => sameChannel(channel, existing.channel));
    const invalidConfirmation = !!existing && !confirmed;
    // Ambiguous or unrelated channels are never selected automatically.
    const aliases = candidates.filter(channel =>
      compactName(channel.name) === compactName(requirement.requested) ||
      semanticName(channel.name, channel.unit) === semanticName(requirement.requested, channel.unit));
    const suggested = aliases.length === 1 ? aliases[0] : undefined;
    return { requirement, candidates, exact, confirmed, suggested, invalidConfirmation,
      resolved: !!confirmed || (!!exact && !invalidConfirmation) };
  });
}

export function applyChannelMappings(rules: TriageRuleRequest[], rows: ChannelMappingRow[]): TriageRuleRequest[] {
  if (rows.some(row => !row.resolved)) throw new Error("Resolve channel mappings before scanning.");
  const names = new Map(rows.map(row => [nameKey(row.requirement.requested), (row.confirmed ?? row.exact)!.name]));
  function map(rule: TriageRuleRequest): TriageRuleRequest {
    const channelName = needsMapping(rule) ? names.get(nameKey(rule.channelName!)) : undefined;
    return { ...rule, ...(channelName ? { channelName } : {}), ...(rule.gate ? { gate: map(rule.gate) } : {}) };
  }
  return rules.map(map);
}

export function mappingStorageKey(projectId: string): string {
  return `metricbreak-well-rule-channel-mappings:v1:${projectId}`;
}

export function loadChannelMappings(projectId: string): ConfirmedRuleChannel[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(mappingStorageKey(projectId)) ?? "[]");
    if (!Array.isArray(raw)) return [];
    const validText = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= 256;
    const seen = new Set<string>();
    return raw.filter((entry): entry is ConfirmedRuleChannel => {
      if (!entry || !validText(entry.requested) || !entry.channel || !validText(entry.channel.name) ||
        !(entry.channel.unit === null || validText(entry.channel.unit)) ||
        !validText(entry.channel.valueType) || seen.has(nameKey(entry.requested))) return false;
      seen.add(nameKey(entry.requested));
      return true;
    });
  } catch { return []; }
}

export function saveChannelMappings(projectId: string, mappings: ConfirmedRuleChannel[]): boolean {
  try {
    localStorage.setItem(mappingStorageKey(projectId), JSON.stringify(mappings));
    return true;
  } catch { return false; }
}

// Keep mappings for disabled rules, but replace the selections confirmed in this dialog.
export function mergeChannelMappings(saved: ConfirmedRuleChannel[], selected: ConfirmedRuleChannel[]): ConfirmedRuleChannel[] {
  const selectedKeys = new Set(selected.map(mapping => nameKey(mapping.requested)));
  return [...saved.filter(mapping => !selectedKeys.has(nameKey(mapping.requested))),
    ...selected.filter(mapping => nameKey(mapping.requested) !== nameKey(mapping.channel.name))]
    .sort((a, b) => nameKey(a.requested).localeCompare(nameKey(b.requested)));
}
