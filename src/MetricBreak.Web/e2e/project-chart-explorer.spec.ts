import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { createProject } from "./project-helpers.ts";

const pressureCsv = fileURLToPath(new URL("./fixtures/pressure.csv", import.meta.url));

test.beforeEach(async ({ request }, testInfo) => {
  const openProjects = await request.get("/api/projects/open");
  expect(openProjects.ok()).toBe(true);
  for (const project of await openProjects.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
  const response = await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } });
  expect(response.ok()).toBe(true);
});

test("creates and reopens a project in the folder configured in settings", async ({ page }, testInfo) => {
  const folder = testInfo.outputPath("custom-projects");
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const location = page.getByRole("textbox", { name: "Projects folder" });
  await expect(location).toHaveValue(testInfo.outputPath("workspace"));
  await location.fill(folder);
  await page.getByRole("button", { name: "Save folder" }).click();
  await expect(page.getByText("Project location saved. Existing projects are not moved.")).toBeVisible();

  const projectMenu = page.getByRole("button", { name: /^Project - / });
  await projectMenu.click();
  await page.getByRole("menuitem", { name: "New project…" }).click();
  const create = page.getByRole("dialog", { name: "Create Project" });
  await expect(create.getByRole("textbox")).toHaveCount(1);
  await create.getByRole("textbox", { name: "Project Name" }).fill("Workspace test");
  await create.getByRole("button", { name: "Create Project" }).click();
  await expect(projectMenu).toHaveAccessibleName("Project - Workspace test");
  await projectMenu.click();
  await expect(page.getByRole("menuitem", { name: /Workspace test/ })).toContainText(folder);
  await page.getByRole("menuitem", { name: "Close project…" }).click();
  const close = page.getByRole("dialog", { name: "Close a project" });
  await close.getByRole("button", { name: "Close Workspace test" }).click();
  await page.getByRole("dialog", { name: "Close project?" }).getByRole("button", { name: "Close project", exact: true }).click();
  await page.getByRole("dialog", { name: "Close a project" }).getByRole("button", { name: "Done" }).click();
  await expect(projectMenu).toHaveAccessibleName("Project - Select project");
  await projectMenu.click();
  await page.getByRole("menuitem", { name: "Open project…" }).click();
  const open = page.getByRole("dialog", { name: "Open Existing Project" });
  await open.getByRole("button", { name: /Workspace test/ }).click();
  await expect(projectMenu).toHaveAccessibleName("Project - Workspace test");
});

test("imports a CSV into a previously closed project", async ({ page, request }) => {
  const created = await request.post("/api/projects", { data: { projectName: "Existing destination" } });
  expect(created.status()).toBe(201);
  const project: { projectId: string } = await created.json();
  expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);

  await page.goto("/");
  await page.getByRole("button", { name: /^Project - / }).click();
  await page.getByRole("menuitem", { name: "Open project…" }).click();
  await page.getByRole("dialog", { name: "Open Existing Project" }).getByRole("button", { name: /Existing destination/ }).click();
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await wizard.getByRole("checkbox", { name: "Pressure" }).check();
  await wizard.getByRole("button", { name: "Open investigation" }).click();
  await expect(page.getByRole("button", { name: /^Project - Existing destination(?:,|$)/ })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Investigation explorer" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Existing destination" }).getByRole("listitem")).toHaveCount(1);
});

test("keeps channel setup open when saving fails and lets the user retry", async ({ page }) => {
  await page.goto("/");
  await createProject(page, "Retry project");
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await wizard.getByRole("checkbox", { name: "Pressure" }).check();
  await page.route(/\/api\/sessions\/[^/]+\/export(?:\?.*)?$/, async (route) => {
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Save failed" }) });
  }, { times: 1 });
  await wizard.getByRole("button", { name: "Open investigation" }).click();
  await expect(wizard.getByRole("alert").filter({ hasText: "Save failed" })).toBeVisible();
  await expect(wizard.getByRole("checkbox", { name: "Pressure" })).toBeChecked();
  await wizard.getByRole("button", { name: "Open investigation" }).click();
  await expect(page.getByRole("navigation", { name: "Investigation explorer" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Retry project" }).getByRole("button", { name: "Charts" })).toBeVisible();
});

test("opens a CSV in a project and displays selected charts in the explorer", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await createProject(page, "Chart project");
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await wizard.getByRole("checkbox", { name: "Pressure" }).check();
  await wizard.getByRole("checkbox", { name: "Rate" }).check();
  await wizard.getByRole("button", { name: "Open investigation" }).click();
  await expect(page.getByRole("navigation", { name: "Investigation explorer" })).toBeVisible();
  const project = page.getByRole("region", { name: "Chart project" });
  await expect(project).toBeVisible();
  const row = project.getByRole("button", { name: /^pressure Editing/i }).locator("xpath=ancestor::li[1]");
  await expect(row.getByRole("button", { name: "Collapse investigation" })).toBeVisible();
  for (const folder of ["Analysis", "Breakpoints", "Charts", "Source"]) {
    await expect(row.getByRole("button", { name: folder, exact: true })).toBeVisible();
  }
  await row.getByRole("button", { name: "Charts", exact: true }).click();
  await expect(row.getByRole("button", { name: /^Pressure/ })).toBeVisible();
  await expect(row.getByRole("button", { name: /^Rate/ })).toBeVisible();
  await row.getByRole("button", { name: /^Pressure/ }).click();
  await expect(page.getByRole("heading", { name: "Pressure", exact: true })).toBeVisible();
  await expect(page.locator("canvas").first()).toBeVisible();
  await row.getByRole("button", { name: /^Rate/ }).click();
  await expect(page.getByRole("heading", { name: "Rate", exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Source", exact: true }).click();
  const source = page.getByRole("table", { name: "Source recording data" });
  await expect(source).toBeVisible();
  await expect(page.getByText("pressure · Read only")).toBeVisible();
  await expect(source.getByRole("columnheader")).toHaveText(["Sample", "Timestamp", "Pressure", "Rate"]);
  await expect(source.getByRole("row")).toHaveCount(21);
  await expect(source.getByRole("row").nth(1)).toContainText("100");
  await expect(source.locator('input, textarea, [contenteditable="true"]')).toHaveCount(0);
  const bounds = await page.getByLabel("Source recording spreadsheet", { exact: true }).boundingBox();
  expect(bounds?.width).toBeGreaterThan(100);
  expect(bounds?.height).toBeGreaterThan(100);

  const projectsResponse = await page.request.get("/api/projects/open");
  const projects: { projectId: string; projectName: string }[] = await projectsResponse.json();
  const savedProject = projects.find((item) => item.projectName === "Chart project");
  expect(savedProject).toBeDefined();
  if (!savedProject) throw new Error("Project was not saved.");
  const listResponse = await page.request.get(`/api/projects/${savedProject.projectId}/investigations`);
  const list: { investigations: { investigationId: string }[] } = await listResponse.json();
  expect(list.investigations).toHaveLength(1);
  const overviewResponse = await page.request.get(`/api/investigations/${list.investigations[0].investigationId}/channel-overview?projectId=${savedProject.projectId}`);
  expect(overviewResponse.ok()).toBe(true);
  const overview: { channels: { name: string }[] } = await overviewResponse.json();
  expect(overview.channels.map((channel) => channel.name)).toEqual(expect.arrayContaining(["Pressure", "Rate"]));
  expect(overview.channels).toHaveLength(2);
});

test("manages breakpoints from the investigation tree for active and saved investigations", async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await createProject(page, "Breakpoint tree project");
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await wizard.getByRole("checkbox", { name: "Pressure" }).check();
  await wizard.getByRole("button", { name: "Open investigation" }).click();
  const project = page.getByRole("region", { name: "Breakpoint tree project", exact: true });
  await project.getByRole("button", { name: "Breakpoints", exact: true }).click();
  await expect(page.getByText(/No breakpoints configured/)).toBeVisible();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add Breakpoint" });
  await dialog.getByRole("combobox").nth(1).click();
  await page.getByRole("option", { name: /^Pressure\b/ }).click();
  await dialog.getByRole("spinbutton", { name: "Threshold" }).fill("150");
  const created = page.waitForResponse(response => response.request().method() === "POST" && /\/api\/sessions\/[^/]+\/breakpoints$/.test(response.url()));
  await dialog.getByRole("button", { name: "Create Breakpoint" }).click();
  const response = await created;
  expect(response.ok()).toBe(true);
  await expect(page.getByRole("switch", { name: "Toggle Pressure > 150" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Investigation explorer" })).toBeVisible();
  const sessionUrl = response.url().replace(/\/breakpoints$/, "");
  const projectsResponse = await page.request.get("/api/projects/open");
  const projects: { projectId: string; projectName: string }[] = await projectsResponse.json();
  const savedProjectId = projects.find(item => item.projectName === "Breakpoint tree project")?.projectId;
  if (!savedProjectId) throw new Error("Breakpoint project was not created.");
  const investigationsResponse = await page.request.get(`/api/projects/${savedProjectId}/investigations`);
  const list: { investigations: { investigationId: string }[] } = await investigationsResponse.json();
  expect(list.investigations).toHaveLength(1);
  const saved = await page.request.post(`${sessionUrl}/export?projectId=${savedProjectId}`, {
    data: { name: "Tree breakpoint review", investigationId: list.investigations[0].investigationId },
  });
  expect(saved.status()).toBe(201);

  const returning = await browser.newContext({ baseURL });
  try {
    const reopened = await returning.newPage();
    await reopened.goto("/");
    await reopened.getByRole("button", { name: "Investigations", exact: true }).click();
    const savedProject = reopened.getByRole("region", { name: "Breakpoint tree project", exact: true });
    const toggle = savedProject.getByRole("button", { name: /^Breakpoint tree project \(/ });
    if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
    await savedProject.getByRole("button", { name: "Expand investigation", exact: true }).click();
    await savedProject.getByRole("button", { name: "Breakpoints", exact: true }).click();
    await expect(reopened.getByRole("status")).toHaveCount(0);
    await expect(reopened.getByRole("button", { name: "Open investigation to add or edit breakpoints" })).toBeVisible();
    await expect(savedProject.getByRole("button", { name: "Breakpoints", exact: true })).toHaveAttribute("aria-current", "true");
    await expect(reopened.getByText("Pressure · Greater Than · 150")).toBeVisible();
    await reopened.getByRole("button", { name: "Open investigation to add or edit breakpoints" }).click();
    await expect(reopened.getByRole("switch", { name: "Toggle Pressure > 150" })).toBeVisible();
    await expect(reopened.getByRole("navigation", { name: "Investigation explorer" })).toBeVisible();
    await reopened.getByRole("button", { name: "Add", exact: true }).click();
    await expect(reopened.getByRole("dialog", { name: "Add Breakpoint" })).toBeVisible();
  } finally {
    await returning.close();
  }
});

test("protects unsaved investigation work while navigating previews", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await createProject(page, "Navigation project");
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await wizard.getByRole("checkbox", { name: "Pressure" }).check();
  const exported = page.waitForResponse(response => response.request().method() === "POST" && /\/api\/sessions\/[^/]+\/export\?/.test(response.url()));
  await wizard.getByRole("button", { name: "Open investigation" }).click();
  const initialExport = await exported;
  expect(initialExport.ok()).toBe(true);
  const first: { investigationId: string } = await initialExport.json();
  const otherExport = await page.request.post(initialExport.url(), {
    data: { name: "Other review", description: "Other saved notes" },
  });
  expect(otherExport.status()).toBe(201);
  const other: { investigationId: string } = await otherExport.json();
  const projectId = new URL(initialExport.url()).searchParams.get("projectId");
  expect(projectId).toBeTruthy();
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await page.getByRole("button", { name: "Investigations", exact: true }).click();
  const project = page.getByRole("region", { name: "Navigation project", exact: true });
  const activeRow = project.getByRole("button", { name: /^pressure Editing/i }).locator("xpath=ancestor::li[1]");
  await activeRow.getByRole("button", { name: "Analysis", exact: true }).click();
  await page.getByRole("textbox", { name: "Investigation name", exact: true }).fill("Edited pressure");
  await expect(activeRow.getByText("Editing · Unsaved changes", { exact: true })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Investigation - Edited pressure");
  await page.getByRole("textbox", { name: "Description / notes" }).fill("Keep these notes");
  await activeRow.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bookmarks", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Excel" })).toBeVisible();
  await expect(page.getByRole("button", { name: "HTML report" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Job" })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Investigation name", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Quick bookmark", exact: true }).click();
  await page.getByRole("button", { name: "Excel", exact: true }).click();
  const excelExport = page.getByRole("dialog", { name: "Export Excel workbook" });
  await expect(excelExport.getByRole("button", { name: "Save and export" })).toBeVisible();
  await expect(excelExport.getByRole("button", { name: "Export last saved revision" })).toHaveCount(0);
  await excelExport.getByRole("button", { name: "Cancel", exact: true }).click();

  await page.getByRole("button", { name: "HTML report", exact: true }).click();
  const htmlExport = page.getByRole("dialog", { name: "Export HTML report" });
  await expect(htmlExport.getByRole("button", { name: "Save and export" })).toBeVisible();
  const download = page.waitForEvent("download");
  await htmlExport.getByRole("button", { name: "Export last saved revision" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.html$/i);
  await expect(activeRow.getByText(/Unsaved changes/)).toBeVisible();

  await activeRow.getByRole("button", { name: "Breakpoints", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add", exact: true })).toBeVisible();
  await activeRow.getByRole("button", { name: "Charts", exact: true }).click();
  await activeRow.getByRole("button", { name: /^Pressure/ }).click();
  await expect(page.getByRole("heading", { name: "Pressure", exact: true })).toBeVisible();
  await activeRow.getByRole("button", { name: "Source", exact: true }).click();
  await expect(page.getByRole("table", { name: "Source recording data" })).toBeVisible();
  await expect(activeRow.getByText("Editing · Unsaved changes", { exact: true })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Investigation - Edited pressure");

  const otherRow = project.getByRole("button", { name: "Other review", exact: true }).locator("xpath=ancestor::li[1]");
  await otherRow.getByRole("button", { name: "Expand investigation", exact: true }).click();
  await otherRow.getByRole("button", { name: "Analysis", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Other review", exact: true })).toBeVisible();
  await expect(page.getByText("Preview of the saved investigation.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "HTML report" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Excel" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Job" })).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("Investigation - Edited pressure");
  await expect(page.getByText("Other saved notes", { exact: true })).toBeVisible();
  await expect(activeRow.getByText("Editing · Unsaved changes", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Open investigation", exact: true }).click();
  const guard = page.getByRole("dialog", { name: "Save investigation before leaving this recording?" });
  await expect(guard).toBeVisible();
  await guard.getByRole("button", { name: "Cancel", exact: true }).click();
  await activeRow.getByRole("button", { name: "Analysis", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Investigation name", exact: true })).toHaveValue("Edited pressure");
  await expect(page.getByRole("textbox", { name: "Description / notes" })).toHaveValue("Keep these notes");

  await otherRow.getByRole("button", { name: "Analysis", exact: true }).click();
  await page.getByRole("button", { name: "Open investigation", exact: true }).click();
  await guard.getByRole("button", { name: "Save and continue" }).click();
  const save = page.getByRole("dialog", { name: "Save investigation", exact: true });
  await expect(save.getByRole("textbox", { name: "Investigation name", exact: true })).toHaveValue("Edited pressure");
  await expect(save.getByRole("textbox", { name: "Description (optional)" })).toHaveValue("Keep these notes");
  await page.route(/\/api\/sessions\/[^/]+\/export(?:\?.*)?$/, route => route.fulfill({
    status: 500, contentType: "application/json", body: JSON.stringify({ error: "Save failed" }),
  }), { times: 1 });
  await save.getByRole("button", { name: "Save investigation", exact: true }).click();
  await expect(save.getByRole("alert")).toContainText("Save failed");
  await expect(page.getByRole("heading", { name: "Other review", exact: true, includeHidden: true })).toHaveCount(1);
  await expect(page.getByRole("status", { includeHidden: true })).toHaveText("Investigation - Edited pressure");
  await expect(save.getByRole("textbox", { name: "Investigation name", exact: true })).toHaveValue("Edited pressure");
  await expect(save.getByRole("textbox", { name: "Description (optional)" })).toHaveValue("Keep these notes");
  await save.getByRole("button", { name: "Save investigation", exact: true }).click();
  await expect(save).toBeHidden();
  await expect(page.getByRole("status")).toHaveText("Investigation - Other review");
  await expect(page.getByRole("textbox", { name: "Description / notes" })).toHaveValue("Other saved notes");
  const savedFirst = await page.request.get(`/api/investigations/${first.investigationId}?projectId=${projectId}`);
  expect(savedFirst.ok()).toBe(true);
  const document = await savedFirst.json();
  expect(document.metadata).toMatchObject({ name: "Edited pressure", description: "Keep these notes" });
  expect(document.bookmarks).toHaveLength(1);

  await page.getByRole("textbox", { name: "Description / notes" }).fill("Discard this change");
  await project.getByRole("button", { name: "Edited pressure", exact: true }).click();
  await page.getByRole("button", { name: "Open investigation", exact: true }).click();
  await guard.getByRole("button", { name: "Discard and continue" }).click();
  await expect(page.getByRole("status")).toHaveText("Investigation - Edited pressure");
  await expect(page.getByRole("textbox", { name: "Description / notes" })).toHaveValue("Keep these notes");
  const savedOther = await page.request.get(`/api/investigations/${other.investigationId}?projectId=${projectId}`);
  expect(savedOther.ok()).toBe(true);
  expect((await savedOther.json()).metadata.description).toBe("Other saved notes");
});

for (const existingName of [null, "sAMPLE PROJECT"]) {
  test(`automatically creates a project for the sample${existingName ? " with an unused name" : ""}`, async ({ page, request }) => {
    test.setTimeout(60_000);
    if (existingName) {
      const created = await request.post("/api/projects", { data: { projectName: existingName } });
      expect(created.status()).toBe(201);
      const existing = await created.json() as { projectId: string };
      expect((await request.post(`/api/projects/${existing.projectId}/close`)).ok()).toBe(true);
    }
    const projectName = existingName ? "Sample project 2" : "Sample project";
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Try the sample", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Explore Stage Forensics", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Explore Advanced Frac Treatment", exact: true })).toHaveCount(0);
    const saved = page.waitForResponse(response => response.request().method() === "POST" && /\/sessions\/[^/]+\/export$/.test(new URL(response.url()).pathname));
    await page.getByRole("button", { name: "Try the sample" }).first().click();
    expect((await saved).ok()).toBe(true);
    await expect(page.getByRole("dialog", { name: "Choose a project" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: new RegExp(`^Project - ${projectName}(?:,|$)`) })).toBeVisible();
    await expect(page.getByText("Current sample: 0")).toBeVisible();
    await page.getByRole("tab", { name: "Channels", exact: true }).click();
    const channels = page.getByRole("tabpanel", { name: "Channels", exact: true });
    for (const unit of ["psi", "bbl/min", "unitless"]) {
      await expect(channels.getByText(unit, { exact: true })).toBeVisible();
    }
    await page.getByRole("tab", { name: "Values", exact: true }).click();
    const values = page.getByRole("tabpanel", { name: "Values", exact: true });
    for (const unit of ["psi", "bbl/min", "unitless"]) {
      await expect(values.getByText(unit, { exact: true })).toBeVisible();
    }
    await page.getByRole("button", { name: "Investigations", exact: true }).click();
    const project = page.getByRole("region", { name: projectName, exact: true });
    await expect(project.getByRole("listitem")).toHaveCount(1);
    await page.reload();
    await expect(page.getByText("Current sample: 0")).toBeVisible();
    await page.getByRole("tab", { name: "Breakpoints", exact: true }).click();
    await expect(page.getByRole("switch", { name: /Toggle Slurry rate/ })).toBeChecked();
    await page.getByRole("button", { name: "Investigations", exact: true }).click();
    await expect(project.getByRole("listitem")).toHaveCount(1);
    const opened = await request.get("/api/projects/open");
    expect(opened.ok()).toBe(true);
    expect(await opened.json()).toMatchObject([{ projectName, investigationCount: 1 }]);
    await page.getByRole("button", { name: "Dashboard", exact: true }).click();
    await expect(page.getByRole("button", { name: "Try the sample", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Explore Stage Forensics", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Explore Advanced Frac Treatment", exact: true })).toHaveCount(0);
  });
}

test("uses the active project for the sample", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await page.getByRole("button", { name: /^Project - / }).click();
  await page.getByRole("menuitem", { name: "New project…" }).click();
  const create = page.getByRole("dialog", { name: "Create Project" });
  await create.getByRole("textbox", { name: "Project Name" }).fill("Existing sample destination");
  await create.getByRole("button", { name: "Create Project", exact: true }).click();
  await expect(create).toBeHidden();
  let projectCreations = 0;
  page.on("request", request => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/projects") projectCreations++;
  });
  const saved = page.waitForResponse(response => response.request().method() === "POST" && /\/sessions\/[^/]+\/export$/.test(new URL(response.url()).pathname));
  await page.getByRole("button", { name: "Try the sample" }).first().click();
  expect((await saved).ok()).toBe(true);
  await page.getByRole("tab", { name: "Timeline", exact: true }).click();
  await page.getByRole("tabpanel", { name: "Timeline" }).getByText("Pump trips", { exact: true }).click();
  await expect(page.getByText("Current sample: 90")).toBeVisible();
  await page.getByRole("tab", { name: "Stages (4)", exact: true }).click();
  await expect(page.getByRole("button", { name: /Rate recovery/ })).toBeVisible();
  await page.getByRole("button", { name: "Find next hit", exact: true }).click();
  await expect(page.getByText(/Breakpoint hit at sample 92/)).toBeVisible();
  await page.getByRole("button", { name: "Step backward", exact: true }).click();
  await expect(page.getByText("Current sample: 91")).toBeVisible();
  const hitPanel = page.getByRole("alert").filter({ has: page.getByRole("button", { name: "Dismiss breakpoint hit", exact: true }) });
  await expect(hitPanel).toContainText("Last breakpoint hit at sample 92");

  // Seeking to the first stage preserves the hit. There is ample recorded
  // time before the next match to verify the compact playback indicator.
  await page.getByRole("tab", { name: "Timeline", exact: true }).click();
  await page.getByRole("tab", { name: "Stages (4)", exact: true }).click();
  await page.getByRole("button", { name: /^Steady pumping/ }).click();
  await expect(page.getByText("Current sample: 0")).toBeVisible();
  await expect(hitPanel).toContainText("Last breakpoint hit at sample 92");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect(hitPanel).toContainText("Last breakpoint hit at sample 92");
  await expect(page.getByRole("button", { name: "Bookmark hit", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "What changed before this hit?", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.getByRole("button", { name: "Go to hit", exact: true }).click();
  await expect(page.getByText("Current sample: 92")).toBeVisible();
  await page.getByRole("button", { name: "Step backward", exact: true }).click();
  await expect(page.getByText("Current sample: 91")).toBeVisible();
  await page.getByRole("button", { name: "Bookmark hit", exact: true }).click();
  await expect(page.getByText("Save the investigation", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Investigations", exact: true }).click();
  await expect(page.getByRole("region", { name: "Existing sample destination", exact: true }).getByRole("listitem")).toHaveCount(1);
  expect(projectCreations).toBe(0);

  // Replacing the recording clears the previous recording's hit context.
  await page.getByRole("button", { name: "Recordings", exact: true }).click();
  await expect(hitPanel).toContainText("Last breakpoint hit at sample 92");
  await page.getByRole("button", { name: "Import CSV", exact: true }).click();
  const discard = page.getByRole("dialog", { name: "Save investigation before leaving this recording?" });
  await discard.getByRole("button", { name: "Discard and continue", exact: true }).click();
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  const timestamp = wizard.getByRole("combobox", { name: "Timestamp column", exact: true });
  const pressure = wizard.getByRole("checkbox", { name: "Pressure", exact: true });
  await expect(timestamp.or(pressure)).toBeVisible();
  if (await timestamp.isVisible()) await wizard.getByRole("button", { name: "Continue", exact: true }).click();
  await pressure.check();
  await wizard.getByRole("button", { name: "Configure breakpoints", exact: true }).click();
  await wizard.getByRole("button", { name: "Continue", exact: true }).click();
  await wizard.getByRole("button", { name: /^Debug/ }).click();
  await expect(page.getByText("20 samples")).toBeVisible();
  await expect(hitPanel).toHaveCount(0);
});

test("reports sample project creation failure and allows retry", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await page.route(/\/api\/projects$/, route => route.fulfill({
    status: 500, contentType: "application/json", body: JSON.stringify({ error: "Sample project creation failed" }),
  }), { times: 1 });
  let imports = 0;
  page.on("request", request => {
    if (request.method() === "POST" && new URL(request.url()).pathname.includes("/import")) imports++;
  });
  const sample = page.getByRole("button", { name: "Try the sample" }).first();
  await sample.click();
  await expect(page.getByRole("alert")).toContainText("Sample project creation failed");
  await expect(sample).toBeEnabled();
  expect(imports).toBe(0);
  const saved = page.waitForResponse(response => response.request().method() === "POST" && /\/sessions\/[^/]+\/export$/.test(new URL(response.url()).pathname));
  await sample.click();
  expect((await saved).ok()).toBe(true);
  await expect(page.getByRole("button", { name: /^Project - Sample project(?:,|$)/ })).toBeVisible();
  await page.getByRole("button", { name: "Investigations", exact: true }).click();
  await expect(page.getByRole("region", { name: "Sample project", exact: true }).getByRole("listitem")).toHaveCount(1);
});
