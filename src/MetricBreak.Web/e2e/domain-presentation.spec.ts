import { expect, test } from "@playwright/test";

test("engineering terminology switches in-place and survives reload", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const choose = page.getByRole("combobox", { name: "Engineering domain" });
  await choose.click();
  await page.getByRole("option", { name: "Hydraulic fracturing" }).click();
  await expect(page.getByRole("button", { name: "Wells", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Treatments", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Well Triage", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Wells", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await choose.click();
  await page.getByRole("option", { name: "General telemetry" }).click();
  await expect(page.getByRole("button", { name: "Projects", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Recordings", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Triage", exact: true })).toBeVisible();
});
