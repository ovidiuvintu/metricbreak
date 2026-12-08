import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

const pressureCsv = fileURLToPath(new URL("./fixtures/pressure.csv", import.meta.url));

test("opens a CSV in a project and displays selected charts in the explorer", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const create = page.getByRole("dialog", { name: "Create Project" });
  await expect(create).toBeVisible();
  await create.getByRole("textbox", { name: "Project Name" }).fill("Chart project");
  await create.getByRole("textbox", { name: "Root Directory" }).fill(testInfo.outputPath("chart-project"));
  await create.getByRole("button", { name: "Create Project" }).click();
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await wizard.getByRole("checkbox", { name: "Pressure" }).check();
  await wizard.getByRole("checkbox", { name: "Rate" }).check();
  await wizard.getByRole("button", { name: "Continue" }).click();
  await wizard.getByRole("button", { name: "Continue" }).click();
  await wizard.getByRole("button", { name: /^Debug/ }).click();
  await page.getByRole("button", { name: "Investigations" }).click();
  const project = page.getByRole("region", { name: "Chart project" });
  await expect(project).toBeVisible();
  const row = project.getByRole("button", { name: /^pressure pressure/i }).locator("xpath=ancestor::li[1]");
  await row.getByRole("button", { name: "Expand investigation" }).click();
  await expect(row.getByRole("button", { name: "All selected channels" })).toBeVisible();
  await expect(row.getByRole("button", { name: /^Pressure/ })).toBeVisible();
  await expect(row.getByRole("button", { name: /^Rate/ })).toBeVisible();
  await row.getByRole("button", { name: /^Pressure/ }).click();
  await expect(page.getByRole("heading", { name: "Pressure", exact: true })).toBeVisible();
  await expect(page.locator("canvas").first()).toBeVisible();
  await row.getByRole("button", { name: "All selected channels" }).click();
  await expect(page.getByRole("heading", { name: "All selected channels" })).toBeVisible();
});

test("creates a project before opening the sample", async ({ page }, testInfo) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try the sample" }).first().click();
  const create = page.getByRole("dialog", { name: "Create Project" });
  await expect(create).toBeVisible();
  await create.getByRole("textbox", { name: "Project Name" }).fill("Sample project");
  await create.getByRole("textbox", { name: "Root Directory" }).fill(testInfo.outputPath("sample-project"));
  await create.getByRole("button", { name: "Create Project" }).click();
  await expect(page.getByRole("button", { name: "Active project Sample project" })).toBeVisible();
  await page.getByRole("button", { name: "Investigations" }).click();
  const project = page.getByRole("region", { name: "Sample project" });
  await expect(project.getByRole("listitem")).toHaveCount(1);
});
