import { expect, type Page } from "@playwright/test";

export async function createProject(page: Page, projectName: string) {
  await page.getByRole("button", { name: /^Project -/ }).click();
  await page.getByRole("menuitem", { name: "New project…" }).click();
  const dialog = page.getByRole("dialog", { name: "Create Project" });
  await dialog.getByRole("textbox", { name: "Project Name" }).fill(projectName);
  await dialog.getByRole("button", { name: "Create Project", exact: true }).click();
  await expect(dialog).toBeHidden();
  const escaped = projectName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await expect(page.getByRole("button", { name: new RegExp(`^Project - ${escaped}(?:,|$)`) })).toBeVisible();
}
