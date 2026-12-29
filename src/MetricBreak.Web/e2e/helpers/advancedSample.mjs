// Playwright runs against the isolated Vite development server. Seed the
// preserved advanced exercise builders via the same public import/save APIs,
// then use the application's normal saved-investigation deep link. Do not
// add a hidden launch action to the shipped UI just for tests.
/** @param {import("@playwright/test").Page} page
 * @param {"stage-forensics" | "frac-treatment"} kind */
export async function openAdvancedSample(page, kind) {
  const result = await page.evaluate(async kind => {
    const path = kind === "stage-forensics"
      ? "/src/features/recordings/stageForensics.ts"
      : "/src/features/recordings/fracTreatmentForensics.ts";
    const fixture = await import(path);
    return kind === "stage-forensics"
      ? fixture.createStageForensicsProject(() => {})
      : fixture.createFracTreatmentProject(() => {});
  }, kind);
  const params = new URLSearchParams({
    section: "recordings",
    projectId: result.projectId,
    investigationId: result.investigationId,
  });
  await page.goto(`/?${params}`);
  return result;
}
