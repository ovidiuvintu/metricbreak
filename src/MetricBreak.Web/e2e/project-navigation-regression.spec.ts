/// <reference lib="dom" />

import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { createProject } from "./project-helpers.ts";

const pressureCsv = fileURLToPath(new URL("./fixtures/pressure.csv", import.meta.url));

async function openInvestigation(page: Page, projectName: string, includeRate = false) {
  await page.goto("/");
  await createProject(page, projectName);
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await wizard.getByRole("checkbox", { name: "Pressure" }).check();
  if (includeRate) await wizard.getByRole("checkbox", { name: "Rate" }).check();
  await wizard.getByRole("button", { name: "Open investigation" }).click();
  const project = page.getByRole("region", { name: projectName, exact: true });
  await expect(project).toBeVisible();
  await project.getByRole("button", { name: "Analysis", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Investigation name", exact: true })).toBeVisible();
}

async function makeInvestigationDirty(page: Page) {
  const notes = page.getByRole("textbox", { name: "Description / notes" });
  await notes.fill("Unsaved project notes");
  await expect(notes).toHaveValue("Unsaved project notes");
}

test.beforeEach(async ({ request }, testInfo) => {
  const response = await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } });
  expect(response.ok()).toBe(true);
});

test.afterEach(async ({ request }) => {
  const response = await request.get("/api/projects/open");
  expect(response.ok()).toBe(true);
  const projects: { projectId: string; projectName: string }[] = await response.json();
  for (const project of projects.filter((item) => ["Project workflow", "Title project", "Unload project", "Chart light", "Chart dark"].includes(item.projectName))) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
});

test("creates, closes and reopens a project while protecting a dirty investigation", async ({ page }) => {
  test.setTimeout(60_000);
  await openInvestigation(page, "Project workflow");
  await makeInvestigationDirty(page);
  const project = page.getByRole("region", { name: "Project workflow", exact: true });
  await page.getByRole("button", { name: /^Project - Project workflow/ }).click();
  await page.getByRole("menuitem", { name: "Close project…" }).click();
  await page.getByRole("button", { name: "Close Project workflow" }).click();
  const confirm = page.getByRole("dialog", { name: "Close project?" });
  await expect(confirm).toContainText("any unsaved investigation changes will be lost");
  await confirm.getByRole("button", { name: "Back" }).click();
  await page.getByRole("dialog", { name: "Close a project" }).getByRole("button", { name: "Done" }).click();
  await expect(project).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Description / notes" })).toHaveValue("Unsaved project notes");

  await page.getByRole("button", { name: /^Project - Project workflow/ }).click();
  await page.getByRole("menuitem", { name: "Close project…" }).click();
  await page.getByRole("button", { name: "Close Project workflow" }).click();
  await page.getByRole("dialog", { name: "Close project?" }).getByRole("button", { name: "Close project" }).click();
  await page.getByRole("dialog", { name: "Close a project" }).getByRole("button", { name: "Done" }).click();
  await expect(project).toHaveCount(0);
  await page.getByRole("button", { name: /^Project -/ }).click();
  await page.getByRole("menuitem", { name: "Open project…" }).click();
  await page.getByRole("dialog", { name: "Open Existing Project" }).getByRole("button", { name: /Project workflow/ }).click();
  await expect(project).toBeVisible();
  const toggle = project.getByRole("button", { name: /^Project workflow \(/ });
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  await expect(project.getByText("pressure", { exact: true })).toBeVisible();
});

test("shows both project and investigation in the investigation content title", async ({ page }) => {
  await openInvestigation(page, "Title project");
  const header = page.getByRole("main").getByRole("status");
  await expect(header).toContainText("Investigation - pressure");
  test.fail(true, "The content header currently renders only the investigation name.");
  await expect(header).toContainText("Project - Title project");
});

test("warns before unloading a dirty investigation", async ({ page }) => {
  await openInvestigation(page, "Unload project");
  await makeInvestigationDirty(page);
  const prevented = await page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  test.fail(true, "The beforeunload warning was removed; restoring it needs a product decision.");
  expect(prevented).toBe(true);
});

for (const mode of ["light", "dark"] as const) {
  test(`selected chart underline is cyan in ${mode} mode`, async ({ page }) => {
    await page.addInitScript((theme) => localStorage.setItem("metricbreak-theme", theme), mode);
    await openInvestigation(page, `Chart ${mode}`, true);
    const project = page.getByRole("region", { name: `Chart ${mode}`, exact: true });
    await project.getByRole("button", { name: "Charts", exact: true }).click();
    const pressure = project.getByRole("button", { name: /^Pressure/ });
    const rate = project.getByRole("button", { name: /^Rate/ });
    await pressure.click();
    await expect(pressure).toHaveCSS("border-bottom-color", "rgb(56, 189, 248)");
    await expect(pressure).toHaveCSS("border-bottom-width", "2px");
    await expect(page.getByRole("heading", { name: "Pressure", exact: true })).toBeVisible();
    await expect(page.locator("canvas").first()).toBeVisible();
    await rate.click();
    await expect(rate).toHaveCSS("border-bottom-color", "rgb(56, 189, 248)");
    await expect(rate).toHaveCSS("border-bottom-width", "2px");
    await expect(pressure).toHaveCSS("border-bottom-width", "0px");
    await expect(page.getByRole("heading", { name: "Rate", exact: true })).toBeVisible();
  });

  test(`settings header stays fixed while content scrolls in ${mode} mode`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 550 });
    await page.addInitScript((theme) => localStorage.setItem("metricbreak-theme", theme), mode);
    await page.goto("/");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const header = page.getByRole("heading", { name: "Settings", exact: true });
    const scrollContainer = page.getByRole("region", { name: "Settings content" });
    const initialTop = (await header.boundingBox())?.y;
    expect(initialTop).toBeDefined();
    const scrollInfo = await scrollContainer.evaluate((element) => ({ height: element.clientHeight, contentHeight: element.scrollHeight }));
    expect(scrollInfo.contentHeight).toBeGreaterThan(scrollInfo.height);
    await scrollContainer.hover();
    await page.mouse.wheel(0, 400);
    await expect.poll(async () => scrollContainer.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    const scrolledTop = (await header.boundingBox())?.y;
    expect(scrolledTop).toBeDefined();
    expect(scrolledTop).toBe(initialTop);
  });
}
