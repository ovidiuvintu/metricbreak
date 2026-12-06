export const FIRST_INVESTIGATION_FILE = "first-investigation.csv";
export const FIRST_INVESTIGATION_URL = "/samples/first-investigation.csv";

export const FIRST_INVESTIGATION_BREAKPOINT = {
  channelName: "Pressure",
  operator: "GreaterThan" as const,
  threshold: 150,
};

export function firstInvestigationBreakpointRequest(
  channels: readonly { channelId: string; name: string }[],
): {
  channelId: string;
  operator: typeof FIRST_INVESTIGATION_BREAKPOINT.operator;
  threshold: number;
} | null {
  const channel = channels.find(
    (item) => item.name.localeCompare(
      FIRST_INVESTIGATION_BREAKPOINT.channelName,
      undefined,
      { sensitivity: "accent" },
    ) === 0,
  );
  if (!channel) return null;
  return {
    channelId: channel.channelId,
    operator: FIRST_INVESTIGATION_BREAKPOINT.operator,
    threshold: FIRST_INVESTIGATION_BREAKPOINT.threshold,
  };
}

export type FirstInvestigationStep =
  | "breakpoint"
  | "hit"
  | "bookmark"
  | "save"
  | "done";

const stepOrder: readonly FirstInvestigationStep[] = [
  "breakpoint",
  "hit",
  "bookmark",
  "save",
];

export function firstInvestigationStep(input: {
  breakpointCount: number;
  hasHit: boolean;
  bookmarkCount: number;
  saved: boolean;
  unsavedEvidence: boolean;
}): FirstInvestigationStep {
  if (input.breakpointCount < 1) return "breakpoint";
  if (!input.hasHit) return "hit";
  if (input.bookmarkCount < 1) return "bookmark";
  if (!input.saved || input.unsavedEvidence) return "save";
  return "done";
}

export function firstInvestigationProgress(step: FirstInvestigationStep): string | null {
  const index = stepOrder.indexOf(step);
  if (index < 0) return null;
  return `Step ${index + 1} of ${stepOrder.length}`;
}
