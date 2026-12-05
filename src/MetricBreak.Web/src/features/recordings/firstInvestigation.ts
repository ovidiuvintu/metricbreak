export const FIRST_INVESTIGATION_FILE = "first-investigation.csv";
export const FIRST_INVESTIGATION_URL = "/samples/first-investigation.csv";

export type FirstInvestigationStep =
  | "breakpoint"
  | "hit"
  | "inspect"
  | "bookmark"
  | "save"
  | "done";

const stepOrder: readonly FirstInvestigationStep[] = [
  "breakpoint",
  "hit",
  "inspect",
  "bookmark",
  "save",
];

export function firstInvestigationStep(input: {
  breakpointCount: number;
  hasHit: boolean;
  inspectedChange: boolean;
  bookmarkCount: number;
  saved: boolean;
  unsavedEvidence: boolean;
}): FirstInvestigationStep {
  if (input.breakpointCount < 1) return "breakpoint";
  if (!input.hasHit) return "hit";
  if (!input.inspectedChange) return "inspect";
  if (input.bookmarkCount < 1) return "bookmark";
  if (!input.saved || input.unsavedEvidence) return "save";
  return "done";
}

export function firstInvestigationProgress(step: FirstInvestigationStep): string | null {
  const index = stepOrder.indexOf(step);
  if (index < 0) return null;
  return `Step ${index + 1} of ${stepOrder.length}`;
}
