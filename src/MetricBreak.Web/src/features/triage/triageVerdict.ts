import type { TriageFile, TriageRuleResult } from "./triageApi";

// Keep evidence text alongside a friendly name, and support older unnamed scans.
export function ruleDisplayLabel(result: TriageRuleResult): string {
  return result.name && result.name !== result.summary ? `${result.name} (${result.summary})` : result.summary;
}

export type TriageVerdict = "matched" | "no-match" | "not-evaluated";

export function triageVerdict(file: TriageFile): { verdict: TriageVerdict; reason: string | null } {
  if (file.status === "Failed") {
    return {
      verdict: "not-evaluated",
      reason: file.error?.trim() || "This file could not be read.",
    };
  }

  const results = sortedResults(file);
  if (results.length === 0) {
    if ((file.matchedRuleCount ?? 0) > 0) return { verdict: "matched", reason: null };
    return { verdict: "not-evaluated", reason: "No rules were configured." };
  }

  if (results.some((result) => result.status === "Matched")) {
    return { verdict: "matched", reason: null };
  }

  const unevaluated = results.filter((result) => result.status !== "Unmatched");
  if (unevaluated.length > 0) {
    return {
      verdict: "not-evaluated",
      reason: unevaluated
        .map((result) => result.detail?.trim() || `${ruleDisplayLabel(result)} could not be evaluated.`)
        .join(" "),
    };
  }

  return { verdict: "no-match", reason: null };
}

export function sortedResults(file: TriageFile): TriageRuleResult[] {
  return [...(file.ruleResults ?? [])].sort((left, right) => left.ruleIndex - right.ruleIndex);
}
