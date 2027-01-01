import { maxEnabledTriageRules } from "./triageRuleLibrary";
import { conditionOperators, isRuleEnabled, ruleKindOptions, rulesFromDrafts, type TriageRuleDraft } from "./triageRules";

const storageKey = "metricbreak-user-rule-profiles";
const schemaVersion = 1;
const maxNameLength = 80;

export interface UserRuleProfile {
  id: string;
  name: string;
  rules: TriageRuleDraft[];
}

function normalizedName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > maxNameLength || Array.from(trimmed).some(char => { const code = char.charCodeAt(0); return code < 32 || (code >= 127 && code <= 159); })) {
    throw new Error("Enter a profile name of 1–80 characters without control characters.");
  }
  return trimmed;
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Validate persisted drafts, including disabled templates and one optional AND
// condition. Do not silently rewrite unreadable stored data.
function isDraft(value: unknown, allowGate = true): value is TriageRuleDraft {
  if (!object(value)) return false;
  const mandatoryStrings = ["id", "channelName", "threshold", "value", "minimumSeconds", "sampleCount", "durationSeconds"];
  const optionalStrings = ["name", "holdSeconds", "tolerance", "lookbackSamples", "expectedUnit"];
  return mandatoryStrings.every(key => typeof value[key] === "string") &&
    typeof value.id === "string" && value.id.length > 0 &&
    optionalStrings.every(key => value[key] === undefined || typeof value[key] === "string") &&
    (value.enabled === undefined || typeof value.enabled === "boolean") &&
    (value.requiresChannel === undefined || typeof value.requiresChannel === "boolean") &&
    ruleKindOptions.some(option => option.value === value.kind) &&
    conditionOperators.some(option => option.value === value.operator) &&
    (value.conditionMode === undefined || ["None", "RateOfChange", "Flatline"].includes(String(value.conditionMode))) &&
    (value.gate === undefined || (allowGate && value.kind === "Condition" &&
      isDraft(value.gate, false) && value.gate.kind === "Condition"));
}

function validateRules(rules: TriageRuleDraft[]): void {
  if (!rules.length) throw new Error("Add at least one rule before saving a profile.");
  if (rules.some(rule => !isDraft(rule)) || new Set(rules.map(rule => rule.id)).size !== rules.length) {
    throw new Error("The rules contain invalid or duplicate identifiers.");
  }
  if (rules.filter(isRuleEnabled).length > maxEnabledTriageRules) {
    throw new Error(`A profile can contain at most ${maxEnabledTriageRules} enabled rules.`);
  }
  const parsed = rulesFromDrafts(rules);
  if ("error" in parsed) throw new Error(parsed.error);
}

export function loadUserRuleProfiles(): UserRuleProfile[] {
  let raw: string | null;
  try {
    raw = localStorage.getItem(storageKey);
  } catch {
    throw new Error("Local rule profile storage is unavailable.");
  }
  if (raw === null) return [];
  try {
    const stored: unknown = JSON.parse(raw);
    if (!object(stored) || stored.schemaVersion !== schemaVersion || !Array.isArray(stored.profiles)) throw new Error();
    const profiles: UserRuleProfile[] = stored.profiles.map((candidate: unknown) => {
      if (!object(candidate) || typeof candidate.id !== "string" || !candidate.id ||
        typeof candidate.name !== "string" || !Array.isArray(candidate.rules) || !candidate.rules.every(rule => isDraft(rule))) throw new Error();
      const name = normalizedName(candidate.name);
      validateRules(candidate.rules);
      return { id: candidate.id, name, rules: candidate.rules };
    });
    if (new Set(profiles.map(profile => profile.id)).size !== profiles.length ||
      new Set(profiles.map(profile => profile.name.toLowerCase())).size !== profiles.length) throw new Error();
    return profiles;
  } catch {
    throw new Error("Saved rule profiles could not be read. Existing local data was not changed.");
  }
}

function writeProfiles(profiles: UserRuleProfile[]): UserRuleProfile[] {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ schemaVersion, profiles }));
  } catch {
    throw new Error("Could not save rule profiles to local storage. No changes were saved.");
  }
  return profiles;
}

export function saveUserRuleProfile(name: string, rules: TriageRuleDraft[]): UserRuleProfile[] {
  const title = normalizedName(name);
  validateRules(rules);
  const existing = loadUserRuleProfiles();
  if (existing.some(profile => profile.name.toLowerCase() === title.toLowerCase())) {
    throw new Error("A profile with that name already exists. Choose a different name.");
  }
  return writeProfiles([...existing, { id: crypto.randomUUID(), name: title, rules: structuredClone(rules) }]);
}

export function deleteUserRuleProfile(id: string): UserRuleProfile[] {
  return writeProfiles(loadUserRuleProfiles().filter(profile => profile.id !== id));
}
