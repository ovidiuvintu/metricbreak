import { expect, test } from "@playwright/test";

test("four-stage advanced project opens the full recording and preserves completed additive evidence", async ({ page, request }, testInfo) => {
  test.setTimeout(180_000);
  const opened = await request.get("/api/projects/open");
  expect(opened.ok()).toBe(true);
  for (const project of await opened.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
  expect((await request.put("/api/projects/location", {
    data: { folder: testInfo.outputPath("workspace") },
  })).ok()).toBe(true);

  await page.goto("/");
  await expect(page.getByRole("button", { name: "Try the sample", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Explore Stage Forensics", exact: true })).toBeVisible();
  const sessionOpened = page.waitForResponse(response =>
    response.request().method() === "POST" &&
    /\/api\/investigations\/[^/]+\/open$/.test(new URL(response.url()).pathname),
    { timeout: 120_000 });
  await page.getByRole("button", { name: "Explore Four-Stage Additive Forensics", exact: true }).click();
  const sessionResponse = await sessionOpened;
  expect(sessionResponse.ok()).toBe(true);
  const { sessionId, sampleCount } = await sessionResponse.json();
  expect(sampleCount).toBe(28800);
  await expect(page.getByText("Current sample: 0")).toBeVisible({ timeout: 30_000 });

  const projects = await request.get("/api/projects/open");
  expect(projects.ok()).toBe(true);
  const project = (await projects.json() as { projectId: string; projectName: string }[])
    .find(item => item.projectName === "Four-Stage Additive Forensics");
  expect(project).toBeDefined();
  const listing = await request.get(`/api/projects/${project!.projectId}/investigations`);
  expect(listing.ok()).toBe(true);
  const { investigations } = await listing.json() as { investigations: { investigationId: string }[] };
  expect(investigations).toHaveLength(2);
  const documents = await Promise.all(investigations.map(async ({ investigationId }) => {
    const response = await request.get(`/api/investigations/${investigationId}?projectId=${project!.projectId}`);
    expect(response.ok()).toBe(true);
    return response.json();
  }));
  const exercise = documents.find(document => document.metadata?.name === "Investigate four stages");
  const completed = documents.find(document => document.metadata?.name === "Completed additive forensics example");
  expect(exercise).toBeDefined();
  expect(completed).toBeDefined();
  expect(exercise.recording.calculatedChannels).toHaveLength(10);
  expect(exercise.uiState.selectedChannelNames).not.toContain("Biocide_Delivery_Ratio");
  expect(exercise.breakpoints).toHaveLength(10);
  expect(completed.bookmarks.map((b: { sampleSequence: number }) => b.sampleSequence).sort((a: number, b: number) => a - b)).toEqual(
    [1560, 2700, 4800, 8520, 10080, 12149, 16080, 17640, 19843, 23110, 24600, 26700],
  );
  // Actual backend hits, not inferred from the annotations in the answer key.
  const hitsResponse = await request.get(`/api/sessions/${sessionId}/breakpoint-hits?from=0&to=28800&maxHits=10000`);
  expect(hitsResponse.ok()).toBe(true);
  const hits = await hitsResponse.json() as { hits: { sampleSequence: number }[]; truncated: boolean };
  expect(hits.truncated).toBe(false);
  for (const sequence of [1560, 2700, 4800, 8520, 10080, 12149, 16080, 17640, 19843, 23110, 24600, 26700])
    expect(hits.hits.some(hit => hit.sampleSequence === sequence), `Missing hit at sequence ${sequence}`).toBe(true);

  await page.getByRole("button", { name: "Find next hit", exact: true }).click();
  await expect(page.getByText("Current sample: 1,560")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Step backward", exact: true }).click();
  await expect(page.getByText("Current sample: 1,559")).toBeVisible();
  const report = await request.get(`/api/investigations/${completed.investigationId}/report.html?projectId=${project!.projectId}`);
  expect(report.ok()).toBe(true);
  expect(await report.text()).toContain("ANOM-12");
});
