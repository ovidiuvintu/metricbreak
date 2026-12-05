export const FIRST_INVESTIGATION_FILE = "first-investigation.csv";
export const FIRST_INVESTIGATION_URL = "/samples/first-investigation.csv";
const stepOrder = [
    "breakpoint",
    "hit",
    "inspect",
    "bookmark",
    "save",
];
export function firstInvestigationStep(input) {
    if (input.breakpointCount < 1)
        return "breakpoint";
    if (!input.hasHit)
        return "hit";
    if (!input.inspectedChange)
        return "inspect";
    if (input.bookmarkCount < 1)
        return "bookmark";
    if (!input.saved || input.unsavedEvidence)
        return "save";
    return "done";
}
export function firstInvestigationProgress(step) {
    const index = stepOrder.indexOf(step);
    if (index < 0)
        return null;
    return `Step ${index + 1} of ${stepOrder.length}`;
}
