import { expect, test } from "@playwright/test";
import { openAdvancedSample } from "./helpers/advancedSample.mjs";

test("advanced frac treatment preserves full operational timeline and exact breakpoint hits", async ({ page, request }, testInfo) => {
  test.setTimeout(180_000);
  const opened = await request.get("/api/projects/open");
  expect(opened.ok()).toBe(true);
  for (const project of await opened.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
  expect((await request.put("/api/projects/location", {
    data: { folder: testInfo.outputPath("workspace") },
  })).ok()).toBe(true);
  // Load the dashboard afresh rather than replacing an unsaved replay session.
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Try the sample", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Explore Stage Forensics", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Explore Advanced Frac Treatment", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Explore Frac Treatment Comparison", exact: true })).toHaveCount(0);
  const openedSession = page.waitForResponse(response =>
    response.request().method() === "POST" &&
    /\/api\/investigations\/[^/]+\/open$/.test(new URL(response.url()).pathname), { timeout: 120_000 });
  await openAdvancedSample(page, "frac-treatment");
  const response = await openedSession;
  expect(response.ok()).toBe(true);
  const { sessionId, sampleCount } = await response.json();
  expect(sampleCount).toBe(5400);
  await expect(page.getByText("Current sample: 0")).toBeVisible({ timeout: 30_000 });
  // All selected channels used to end up on the right axis after reopening.
  // Check the actual chart assignments, not just the saved document.
  await page.getByRole("button", { name: "Configure Y axes" }).click();
  const axisMenu = page.getByRole("menu", { name: "Channels plotted on right Y axis" });
  for (const channel of ["Treating_Pressure_psi", "Wellhead_Pressure_psi"]) {
    await expect(axisMenu.getByRole("menuitem", { name: new RegExp(channel) }))
      .toContainText("Left axis (pinned)");
  }
  for (const channel of ["Slurry_Rate_bpm", "Slurry_Rate_Target_bpm", "Bottomhole_Proppant_ppg"]) {
    await expect(axisMenu.getByRole("menuitem", { name: new RegExp(channel) }))
      .toContainText("Right axis (pinned)");
  }
  await page.keyboard.press("Escape");
  await expect(axisMenu).toHaveCount(0);

  const projects = await request.get("/api/projects/open");
  expect(projects.ok()).toBe(true);
  const project = (await projects.json() as { projectId: string; projectName: string }[])
    .find(item => item.projectName === "Advanced Frac Treatment");
  expect(project).toBeDefined();
  const listing = await request.get(`/api/projects/${project!.projectId}/investigations`);
  expect(listing.ok()).toBe(true);
  const { investigations } = await listing.json() as { investigations: { investigationId: string }[] };
  expect(investigations).toHaveLength(2);
  const documents = await Promise.all(investigations.map(async ({ investigationId }) => {
    const result = await request.get(`/api/investigations/${investigationId}?projectId=${project!.projectId}`);
    expect(result.ok()).toBe(true);
    return result.json();
  }));
  const exercise = documents.find(document => document.metadata?.name === "Stage 18 — Investigate treatment");
  const completed = documents.find(document => document.metadata?.name === "Stage 18 — Completed example");
  expect(exercise.recording.calculatedChannels).toHaveLength(4);
  expect(exercise.breakpoints).toHaveLength(4);
  expect(completed.bookmarks.map((b: { sampleSequence: number }) => b.sampleSequence).sort((a: number, b: number) => a - b))
    .toEqual([1150, 1650, 2729, 3480]);
  const timelineResponse = await request.get(`/api/sessions/${sessionId}/timeline`);
  expect(timelineResponse.ok()).toBe(true);
  const timeline = await timelineResponse.json();
  expect(timeline.stages).toHaveLength(10);
  expect(timeline.events).toHaveLength(16);
  expect(timeline.stages.map((s: { name: string }) => s.name)).toContain("Shut-In & Pressure Fall-Off");
  expect(timeline.events.map((e: { name: string }) => e.name)).toContain("15-min shut-in");
  const hitsResponse = await request.get(`/api/sessions/${sessionId}/breakpoint-hits?from=0&to=5400&maxHits=10000`);
  expect(hitsResponse.ok()).toBe(true);
  const hits = await hitsResponse.json() as { hits: { sampleSequence: number }[]; truncated: boolean };
  expect(hits.truncated).toBe(false);
  expect(hits.hits.map(hit => hit.sampleSequence).sort((a, b) => a - b)).toEqual([1150, 1650, 2729, 3480]);

  const report = await request.get(`/api/investigations/${completed.investigationId}/report.html?projectId=${project!.projectId}`);
  expect(report.ok()).toBe(true);
  expect(await report.text()).toContain("Potential Screenout");
  await page.getByRole("button", { name: "Find next hit", exact: true }).click();
  await expect(page.getByText("Current sample: 1,150")).toBeVisible({ timeout: 30_000 });
});
