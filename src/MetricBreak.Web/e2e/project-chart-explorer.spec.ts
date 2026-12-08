import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

const pressureCsv = fileURLToPath(new URL("./fixtures/pressure.csv", import.meta.url));

test.beforeEach(async ({ request }, testInfo) => {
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

  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("button", { name: "New Project" }).click();
  const create = page.getByRole("dialog", { name: "Create Project" });
  await expect(create.getByRole("textbox")).toHaveCount(1);
  await create.getByRole("textbox", { name: "Project Name" }).fill("Workspace test");
  await create.getByRole("button", { name: "Create Project" }).click();
  const card = page.getByText("Workspace test", { exact: true }).locator("xpath=ancestor::div[contains(@class,'MuiCard-root')]");
  await expect(card).toContainText(folder);
  await card.getByRole("button", { name: "Close Project" }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: "Open", exact: true }).first().click();
  const open = page.getByRole("dialog", { name: "Open Existing Project" });
  await open.getByRole("button", { name: /Workspace test/ }).click();
  await expect(card).toBeVisible();
});

test("imports a CSV into a previously closed project", async ({ page, request }) => {
  const created = await request.post("/api/projects", { data: { projectName: "Existing destination" } });
  expect(created.status()).toBe(201);
  const project: { projectId: string } = await created.json();
  expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);

  await page.goto("/");
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const chooser = page.getByRole("dialog", { name: "Choose a project" });
  await chooser.getByRole("combobox", { name: "Existing project" }).click();
  await page.getByRole("option", { name: /Existing destination/ }).click();
  await chooser.getByRole("button", { name: "Open selected project" }).click();
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await wizard.getByRole("checkbox", { name: "Pressure" }).check();
  await wizard.getByRole("button", { name: "Open investigation" }).click();
  await expect(page.getByRole("button", { name: "Active project Existing destination" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Investigation explorer" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Existing destination" }).getByRole("listitem")).toHaveCount(1);
});

test("keeps channel setup open when saving fails and lets the user retry", async ({ page }) => {
  await page.goto("/");
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const chooser = page.getByRole("dialog", { name: "Choose a project" });
  await chooser.getByRole("textbox", { name: "New project name" }).fill("Retry project");
  await chooser.getByRole("button", { name: "Create project" }).click();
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
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const create = page.getByRole("dialog", { name: "Choose a project" });
  await expect(create).toBeVisible();
  await create.getByRole("textbox", { name: "New project name" }).fill("Chart project");
  await create.getByRole("button", { name: "Create project" }).click();
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await wizard.getByRole("checkbox", { name: "Pressure" }).check();
  await wizard.getByRole("checkbox", { name: "Rate" }).check();
  await wizard.getByRole("button", { name: "Open investigation" }).click();
  await expect(page.getByRole("navigation", { name: "Investigation explorer" })).toBeVisible();
  const project = page.getByRole("region", { name: "Chart project" });
  await expect(project).toBeVisible();
  const row = project.getByRole("button", { name: /^pressure$/i }).locator("xpath=ancestor::li[1]");
  await expect(row.getByRole("button", { name: "Collapse investigation" })).toBeVisible();
  for (const folder of ["Analysis", "Breakpoints", "Charts", "Source"]) {
    await expect(row.getByRole("button", { name: folder, exact: true })).toBeVisible();
  }
  await row.getByRole("button", { name: "Charts", exact: true }).click();
  await expect(row.getByRole("button", { name: "All selected channels" })).toBeVisible();
  await expect(row.getByRole("button", { name: /^Pressure/ })).toBeVisible();
  await expect(row.getByRole("button", { name: /^Rate/ })).toBeVisible();
  await row.getByRole("button", { name: /^Pressure/ }).click();
  await expect(page.getByRole("heading", { name: "Pressure", exact: true })).toBeVisible();
  await expect(page.locator("canvas").first()).toBeVisible();
  await row.getByRole("button", { name: "All selected channels" }).click();
  await expect(page.getByRole("heading", { name: "All selected channels" })).toBeVisible();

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

test("creates a project before opening the sample", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Try the sample" }).first().click();
  const create = page.getByRole("dialog", { name: "Choose a project" });
  await expect(create).toBeVisible();
  await create.getByRole("textbox", { name: "New project name" }).fill("Sample project");
  await create.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("button", { name: "Active project Sample project" })).toBeVisible();
  await page.getByRole("button", { name: "Investigations" }).click();
  const project = page.getByRole("region", { name: "Sample project" });
  await expect(project.getByRole("listitem")).toHaveCount(1);
});
