import { loadTriageSessionState, saveTriageSessionState } from "./triageSessionStorage";

const RULES_PINNED_KEY = "metricbreak-triage-rules-pinned";

export function loadRulesPinned(): boolean {
  try {
    return localStorage.getItem(RULES_PINNED_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveRulesPinned(value: boolean): void {
  try {
    localStorage.setItem(RULES_PINNED_KEY, String(value));
  } catch {
    // Storage may be unavailable.
  }
}

export function clearSavedTriageRules(): void {
  const session = loadTriageSessionState();
  if (session) saveTriageSessionState({ ...session, rules: [] });
}
