import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { createProject } from "./project-helpers.ts";

test("deletes one project only after explicit confirmation", async ({ page, request }, testInfo) => {
  const settings = await request.put("/api/projects/location", {
    data: { folder: testInfo.outputPath("workspace") },
  });
  expect(settings.ok()).toBe(true);
  await page.goto("/");
  await createProject(page, "Keep project");
  await createProject(page, "Delete project");
  const imported = page.waitForResponse(response =>
    response.request().method() === "POST" && new URL(response.url()).pathname === "/api/sessions");
  const pressure = fileURLToPath(new URL("./fixtures/pressure.csv", import.meta.url));
  await page.locator('input[type="file"]').first().setInputFiles(pressure);
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await wizard.getByRole("checkbox", { name: "Pressure" }).check();
  await wizard.getByRole("button", { name: "Open investigation" }).click();
  const { sessionId } = await (await imported).json() as { sessionId: string };
  await expect(page.getByRole("region", { name: "Delete project", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Project Workspace" })).toBeVisible();
  const actions = page.getByRole("button", { name: "Project actions for Delete project" });
  await actions.click();
  await page.getByRole("menuitem", { name: "Delete project…" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete project?" });
  const remove = dialog.getByRole("button", { name: "Delete project", exact: true });
  await expect(remove).toBeDisabled();
  await expect(dialog).toContainText("original CSVs outside that folder");
  await expect(dialog).toContainText("unsaved changes will be lost");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(actions).toBeVisible();
  expect((await request.get(`/api/sessions/${sessionId}`)).ok()).toBe(true);

  await actions.click();
  await page.getByRole("menuitem", { name: "Delete project…" }).click();
  await dialog.getByRole("textbox", { name: "Type DELETE to confirm" }).fill("DELETE");
  await expect(remove).toBeEnabled();
  await remove.click();
  await expect(dialog).toHaveCount(0);
  await expect(actions).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Project actions for Keep project" })).toBeVisible();
  await expect(page.getByText("Project deleted.", { exact: true })).toBeVisible();
  await expect.poll(async () => (await request.get(`/api/sessions/${sessionId}`)).status()).toBe(404);

  const projects = await request.get("/api/projects/open");
  const entries: { projectName: string; projectId: string }[] = await projects.json();
  expect(entries.some(project => project.projectName === "Delete project")).toBe(false);
  const keep = entries.find(project => project.projectName === "Keep project");
  expect(keep).toBeDefined();
  if (keep) await request.post(`/api/projects/${keep.projectId}/close`);
});
