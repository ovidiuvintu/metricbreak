import { expect, type Page } from "@playwright/test";

export async function createProject(page: Page, name: string) {
  const menu = page.getByRole("button", { name: /^Project - / });
  await menu.click();
  await page.getByRole("menuitem", { name: "New project…" }).click();
  const dialog = page.getByRole("dialog", { name: "Create Project" });
  await dialog.getByRole("textbox", { name: "Project Name" }).fill(name);
  await dialog.getByRole("button", { name: "Create Project" }).click();
  await expect(menu).toHaveAccessibleName(`Project - ${name}`);
}
