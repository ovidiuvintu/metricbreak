import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";
import type { ExportInvestigationRequest } from "../src/features/investigations/investigationTypes.ts";
import { createProject } from "./project-helpers.ts";

const pressureCsv = fileURLToPath(new URL("./fixtures/pressure.csv", import.meta.url));
// Unique per run: retries and repeats share one API and data folder.
const investigationName = `E2E pressure investigation ${Date.now()}`;

test.beforeEach(async ({ request }, testInfo) => {
  const openProjects = await request.get("/api/projects/open");
  expect(openProjects.ok()).toBe(true);
  for (const project of await openProjects.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
  const response = await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } });
  expect(response.ok()).toBe(true);
});

test("About shows the same version and build as the API", async ({ page }) => {
  const response = await page.request.get("/api/about");
  expect(response.ok()).toBe(true);
  const about: { version: string; buildIdentifier: string } = await response.json();
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByText(`MetricBreak v${about.version}`, { exact: true })).toBeVisible();
  await expect(page.getByText(`Build: ${about.buildIdentifier}`, { exact: true })).toBeVisible();
});

test("imports without a project and saves the investigation to a new project", async ({ page, request }) => {
  await page.goto("/");
  let exports = 0;
  page.on("request", item => {
    if (item.method() === "POST" && /\/api\/sessions\/[^/]+\/export/.test(item.url())) exports++;
  });
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await expect(wizard).toBeVisible();
  await wizard.getByRole("checkbox", { name: "Pressure" }).check();
  await wizard.getByRole("button", { name: "Open investigation" }).click();
  await expect(page.getByRole("button", { name: "Current investigation / draft" })).toBeVisible();
  expect(exports).toBe(0);
  expect(await (await request.get("/api/projects/open")).json()).toEqual([]);

  await page.getByRole("button", { name: "Recordings", exact: true }).click();
  await expect(page.getByText("Current sample: 0")).toBeVisible();
  await page.getByRole("button", { name: "Import CSV", exact: true }).click();
  const guard = page.getByRole("dialog", { name: "Save investigation before leaving this recording?" });
  await expect(guard).toBeVisible();
  await guard.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Save as investigation", exact: true }).click();
  const save = page.getByRole("dialog", { name: "Save as investigation" });
  await save.getByRole("combobox", { name: "Project" }).click();
  await page.getByRole("option", { name: "New project…" }).click();
  await save.getByRole("textbox", { name: "Project name" }).fill("Ad hoc project");
  await save.getByRole("textbox", { name: "Investigation name" }).fill("Ad hoc pressure");
  await save.getByRole("button", { name: "Save as investigation" }).click();
  await expect(page.getByText("Saved investigation Ad hoc pressure.")).toBeVisible();
  expect(exports).toBe(1);
  await page.getByRole("button", { name: "Investigations", exact: true }).click();
  await expect(page.getByRole("region", { name: "Ad hoc project" }).getByText("Ad hoc pressure", { exact: true })).toBeVisible();
});

test("imports a CSV, hits a breakpoint, bookmarks it, saves and reopens the investigation", async ({ page, browser, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const projectName = `Pressure project ${testInfo.retry}`;
  let scanRequests = 0;
  page.on("request", request => { if (request.url().endsWith("/anomaly-scan")) scanRequests++; });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Recording Dashboard" })).toBeVisible();
  await createProject(page, projectName);

  // Import: choose the CSV, then pick the channel to chart.
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await expect(wizard.getByText("This file has 20 samples and 2 channels.")).toBeVisible();
  await wizard.getByRole("checkbox", { name: "Pressure" }).check();
  await wizard.getByRole("button", { name: "Configure breakpoints" }).click();

  // Breakpoint: Pressure > 150 first fires at sample 10 (155).
  await wizard.getByRole("button", { name: "Add", exact: true }).click();
  const breakpointDialog = page.getByRole("dialog", { name: "Add Breakpoint" });
  await breakpointDialog.getByRole("combobox").nth(1).click();
  await page.getByRole("option", { name: "Pressure" }).click();
  await breakpointDialog.getByRole("spinbutton", { name: "Threshold" }).fill("150");
  await breakpointDialog.getByRole("button", { name: "Create Breakpoint" }).click();
  await expect(wizard.getByText("> 150")).toBeVisible();
  await wizard.getByRole("button", { name: "Continue" }).click();

  // Run from the wizard, then reset and find the same hit using the replay controls.
  await wizard.getByRole("button", { name: /^Run/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Breakpoint hit at sample 10" })).toBeVisible();
  await expect(page.getByText("Current sample: 10")).toBeVisible();
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

  // The pinned hit is independent of the cursor or an individual notification.
  const dismissHit = page.getByRole("button", { name: "Dismiss breakpoint hit", exact: true });
  const hitPanel = page.getByRole("alert").filter({ has: dismissHit });
  await page.getByRole("button", { name: "Step backward", exact: true }).click();
  await expect(page.getByText("Current sample: 9")).toBeVisible();
  await expect(hitPanel).toContainText("Last breakpoint hit at sample 10");
  await page.getByRole("button", { name: "Step forward", exact: true }).click();
  await expect(hitPanel).toContainText("Breakpoint hit at sample 10");
  await page.getByRole("button", { name: "Step backward", exact: true }).click();
  await page.getByRole("button", { name: "Go to hit", exact: true }).click();
  await expect(page.getByText("Current sample: 10")).toBeVisible();
  await dismissHit.click();
  await expect(hitPanel).toHaveCount(0);
  await expect(page.getByText("Current sample: 10")).toBeVisible();
  await page.getByRole("button", { name: "Find next hit", exact: true }).click();
  await expect(hitPanel).toContainText("Breakpoint hit at sample 11");
  await page.getByRole("button", { name: "Stop playback", exact: true }).click();
  await expect(page.getByText("Current sample: 0")).toBeVisible();
  await expect(hitPanel).toHaveCount(0);
  await page.getByRole("button", { name: "Find next hit", exact: true }).click();
  await expect(hitPanel).toContainText("Breakpoint hit at sample 10");
  await page.getByRole("button", { name: "Reset replay" }).click();
  await expect(page.getByText("Current sample: 0")).toBeVisible();
  await expect(hitPanel).toHaveCount(0);
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await page.getByRole("button", { name: "Find next hit" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Breakpoint hit at sample 10" })).toBeVisible();
  await expect(page.getByText("Current sample: 10")).toBeVisible();

  // Bookmark the pinned sample, not the cursor, and hide only the notification.
  await page.getByRole("button", { name: "Step backward", exact: true }).click();
  await expect(page.getByText("Current sample: 9")).toBeVisible();
  await expect(hitPanel).toContainText("Last breakpoint hit at sample 10");
  await page.getByRole("button", { name: "Bookmark hit", exact: true }).click();
  await expect(page.getByText(/1 bookmark/)).toBeVisible();
  await dismissHit.click();
  await expect(hitPanel).toHaveCount(0);
  await expect(page.getByText("Current sample: 9")).toBeVisible();

  // Save changes to the investigation created in the project.
  await page.getByRole("button", { name: "Save investigation", exact: true }).click();
  const saveDialog = page.getByRole("dialog");
  await saveDialog.getByRole("textbox", { name: "Investigation name" }).fill(investigationName);
  const exportRequest = page.waitForRequest(request =>
    request.method() === "POST" && /\/api\/sessions\/[^/]+\/export/.test(request.url()));
  await saveDialog.getByRole("button", { name: "Save investigation", exact: true }).click();
  await expect(page.getByText(`Saved investigation ${investigationName}.`)).toBeVisible();
  const exported: ExportInvestigationRequest = (await exportRequest).postDataJSON();
  expect(exported.breakpointHit?.sequenceNumber).toBe(10);
  expect(exported.bookmarks?.map(item => item.sampleSequence)).toEqual([10]);
  const savedViewport = exported.uiState?.chartViewport;
  expect(savedViewport).toBeTruthy();
  if (!savedViewport) throw new Error("The investigation must save its chart viewport.");
  expect(savedViewport.dataZoomEndPercent - savedViewport.dataZoomStartPercent).toBeLessThan(100);

  // Reopen from the saved list in a fresh browser context, so nothing comes from
  // in-memory state or browser storage. Only what the API saved can bring it back.
  const returning = await browser.newContext({ baseURL: baseURL ?? undefined });
  const reopened = await returning.newPage();
  await reopened.goto("/");
  await reopened.getByRole("button", { name: "Investigations" }).click();
  const savedProject = reopened.getByRole("region", { name: projectName, exact: true });
  const projectToggle = savedProject.getByRole("button", { name: `${projectName} (1)` });
  if (await projectToggle.getAttribute("aria-expanded") === "false") await projectToggle.click();
  const saved = savedProject.getByRole("button", { name: new RegExp(`^${investigationName}`) });
  await expect(saved).toBeVisible();
  await saved.click();
  await expect(reopened.getByText("Preview of the saved investigation.", { exact: false })).toBeVisible();
  await reopened.getByRole("button", { name: "Open investigation", exact: true }).click();

  await expect(reopened.getByRole("status")).toHaveText(`Investigation - ${investigationName}`);
  await expect(reopened.getByRole("textbox", { name: "Investigation name", exact: true })).toHaveValue(investigationName);
  await savedProject.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await expect(reopened.getByRole("heading", { name: "Bookmarks (1)", exact: true })).toBeVisible();

  // The saved breakpoint comes back with the investigation.
  await savedProject.getByRole("button", { name: "Breakpoints", exact: true }).click();
  await expect(reopened.getByRole("switch", { name: "Toggle Pressure > 150" })).toBeVisible();
  await reopened.getByRole("button", { name: "Recordings", exact: true }).click();
  await expect(reopened.getByRole("button", { name: `Investigation: ${investigationName}` })).toBeVisible();
  await expect(reopened.getByText("20 samples")).toBeVisible();
  await expect(reopened.getByRole("alert").filter({ hasText: "Last breakpoint hit at sample 10" })).toBeVisible();
  await returning.close();

  // Reload restores the active investigation. Selecting it must show its editor
  // without a false unsaved-changes prompt or losing the saved zoom.
  await page.reload();
  await expect(page.getByRole("button", { name: `Investigation: ${investigationName}` })).toBeVisible();
  await page.getByRole("button", { name: "Investigations" }).click();
  await page.getByRole("region", { name: projectName, exact: true }).getByRole("button", { name: new RegExp(`^${investigationName}`) }).click();
  await expect(page.getByRole("status")).toHaveText(`Investigation - ${investigationName}`);
  await expect(page.getByRole("textbox", { name: "Investigation name", exact: true })).toHaveValue(investigationName);
  const reloadedRow = page.getByRole("region", { name: projectName, exact: true }).getByRole("button", { name: new RegExp(`^${investigationName} Editing`) });
  await expect(reloadedRow).toBeVisible();
  await expect(reloadedRow).not.toContainText("Unsaved changes");
  await expect(page.getByRole("dialog", { name: "Save investigation before leaving this recording?" })).toHaveCount(0);
  await page.getByRole("region", { name: projectName, exact: true }).getByRole("button", { name: "Bookmarks", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bookmarks (1)", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Recordings", exact: true }).click();

  const resaveRequest = page.waitForRequest(request =>
    request.method() === "POST" && /\/api\/sessions\/[^/]+\/export/.test(request.url()));
  await page.getByRole("button", { name: "Save investigation", exact: true }).click();
  const resaveDialog = page.getByRole("dialog");
  await resaveDialog.getByRole("button", { name: "Save investigation", exact: true }).click();
  await expect(resaveDialog).toHaveCount(0);
  const resaved: ExportInvestigationRequest = (await resaveRequest).postDataJSON();
  expect(resaved.uiState?.chartViewport?.pageStart).toBe(savedViewport.pageStart);
  expect(resaved.uiState?.chartViewport?.dataZoomStartPercent).toBeCloseTo(savedViewport.dataZoomStartPercent, 6);
  expect(resaved.uiState?.chartViewport?.dataZoomEndPercent).toBeCloseTo(savedViewport.dataZoomEndPercent, 6);

  // A genuine zoom change still requires confirmation before switching investigations.
  const alternateName = `${investigationName} alternate`;
  const alternate = await page.request.post((await resaveRequest).url(), {
    data: { name: alternateName, uiState: resaved.uiState },
  });
  expect(alternate.status()).toBe(201);
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await page.getByRole("button", { name: "Investigations" }).click();
  const project = page.getByRole("region", { name: projectName, exact: true });
  const savedRow = project.getByRole("button", { name: new RegExp(`^${investigationName} Editing`) }).locator("xpath=ancestor::li[1]");
  const savedExpand = savedRow.getByRole("button", { name: /^(Expand|Collapse) investigation$/ });
  if (await savedExpand.getAttribute("aria-expanded") === "false") await savedExpand.click();
  await savedRow.getByRole("button", { name: "Charts", exact: true }).click();
  await savedRow.getByRole("button", { name: /^Pressure/ }).click();
  await expect(page.getByRole("heading", { name: "Pressure", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Save investigation before leaving this recording?" })).toHaveCount(0);
  await project.getByRole("button", { name: alternateName, exact: true }).click();
  await expect(page.getByRole("heading", { name: alternateName, exact: true })).toBeVisible();
  await expect(page.getByText("Preview of the saved investigation.", { exact: false })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText(`Investigation - ${investigationName}`);
  await page.getByRole("button", { name: "Open investigation", exact: true }).click();
  const unsavedDialog = page.getByRole("dialog", { name: "Save investigation before leaving this recording?" });
  await expect(unsavedDialog).toBeVisible();
  await unsavedDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(unsavedDialog).toHaveCount(0);
  await page.getByRole("button", { name: "Open investigation", exact: true }).click();
  await unsavedDialog.getByRole("button", { name: "Discard and continue" }).click();
  await expect(page.getByRole("status")).toHaveText(`Investigation - ${alternateName}`);
  await expect(page.getByRole("textbox", { name: "Investigation name", exact: true })).toHaveValue(alternateName);
  expect(scanRequests).toBe(0);
});

test("explains unsuccessful next-hit searches", async ({ page }) => {
  await page.goto("/");
  await createProject(page, "Search project");
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await wizard.getByRole("checkbox", { name: "Pressure" }).check();
  await wizard.getByRole("button", { name: "Configure breakpoints" }).click();
  await wizard.getByRole("button", { name: "Continue" }).click();
  await wizard.getByRole("button", { name: /^Debug/ }).click();

  await page.getByRole("button", { name: "Find next hit" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "No enabled breakpoints" })).toBeVisible();
  await expect(page.getByText("Current sample: 0")).toBeVisible();

  await page.getByRole("button", { name: "Add a breakpoint", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add Breakpoint" });
  await expect(dialog.getByRole("combobox").nth(1)).toContainText("Pressure");
  await dialog.getByRole("spinbutton", { name: "Threshold" }).fill("9999");
  await dialog.getByRole("button", { name: "Create Breakpoint" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "No enabled breakpoints" })).toHaveCount(0);
  const breakpointSwitch = page.getByRole("switch", { name: /Toggle Pressure > 9,?999/ });
  await breakpointSwitch.click();
  await page.getByRole("button", { name: "Find next hit" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "No enabled breakpoints" })).toBeVisible();
  await expect(page.getByText("Current sample: 0")).toBeVisible();
  await breakpointSwitch.click();
  await page.getByRole("button", { name: "Find next hit" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "No enabled breakpoint matched after sample 0" })).toBeVisible();
  await expect(page.getByText("Current sample: 19")).toBeVisible();
  await page.getByRole("button", { name: "Step backward" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "No enabled breakpoint matched" })).toHaveCount(0);
});

test("explores and reopens an investigation in an open project", async ({ page }) => {
  test.setTimeout(60_000);
  const projectName = "Explorer project";
  await page.goto("/");
  await createProject(page, projectName);
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await wizard.getByRole("checkbox", { name: "Pressure" }).check();
  await wizard.getByRole("button", { name: "Configure breakpoints" }).click();
  await wizard.getByRole("button", { name: "Continue" }).click();
  await wizard.getByRole("button", { name: /^Debug/ }).click();
  await page.getByRole("button", { name: "Save investigation", exact: true }).click();
  const save = page.getByRole("dialog", { name: "Save investigation" });
  await save.getByRole("textbox", { name: "Investigation name" }).fill("Project pressure review");
  await save.getByRole("textbox", { name: "Description (optional)" }).fill("Pressure evidence");
  await save.getByRole("button", { name: "Save investigation", exact: true }).click();
  await expect(page.getByText("Saved investigation Project pressure review.")).toBeVisible();
  await page.getByRole("button", { name: "Investigations" }).click();
  const project = page.getByRole("region", { name: projectName });
  const toggle = project.getByRole("button", { name: /^Explorer project \(/ });
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  const projectRow = project.getByRole("button", { name: /^Project pressure review/ }).locator("xpath=ancestor::li[1]");
  const rowToggle = projectRow.getByRole("button", { name: /^(Expand|Collapse) investigation$/ });
  if (await rowToggle.getAttribute("aria-expanded") === "false") await rowToggle.click();
  await projectRow.getByRole("button", { name: "Analysis", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Investigation - Project pressure review");
  await expect(page.getByRole("textbox", { name: "Description / notes" })).toHaveValue("Pressure evidence");
  await projectRow.getByRole("button", { name: "Charts", exact: true }).click();
  await projectRow.getByRole("button", { name: /^Pressure/ }).click();
  await expect(page.getByRole("heading", { name: "Pressure", exact: true })).toBeVisible();
});
