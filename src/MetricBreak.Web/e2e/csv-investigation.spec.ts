import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

const pressureCsv = fileURLToPath(new URL("./fixtures/pressure.csv", import.meta.url));
// Unique per run: retries and repeats share one API and data folder.
const investigationName = `E2E pressure investigation ${Date.now()}`;

test("imports a CSV, hits a breakpoint, bookmarks it, saves and reopens the investigation", async ({ page, browser, baseURL }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Recording Dashboard" })).toBeVisible();

  // Import: choose the CSV, then pick the channel to chart.
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await expect(wizard.getByText("This file has 20 samples and 2 channels.")).toBeVisible();
  await wizard.getByRole("checkbox", { name: "Pressure" }).check();
  await wizard.getByRole("button", { name: "Continue" }).click();

  // Breakpoint: Pressure > 150 first fires at sample 10 (155).
  await wizard.getByRole("button", { name: "Add", exact: true }).click();
  const breakpointDialog = page.getByRole("dialog", { name: "Add Breakpoint" });
  await breakpointDialog.getByRole("combobox").nth(1).click();
  await page.getByRole("option", { name: "Pressure" }).click();
  await breakpointDialog.getByRole("spinbutton", { name: "Threshold" }).fill("150");
  await breakpointDialog.getByRole("button", { name: "Create Breakpoint" }).click();
  await expect(wizard.getByText("> 150")).toBeVisible();
  await wizard.getByRole("button", { name: "Continue" }).click();

  // Run to the first hit.
  await wizard.getByRole("button", { name: /^Run/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Breakpoint hit at sample 10" })).toBeVisible();
  await expect(page.getByText("Current sample: 10")).toBeVisible();

  // Bookmark the hit.
  await page.getByRole("button", { name: "Bookmark hit" }).click();
  await expect(page.getByText(/1 bookmark/)).toBeVisible();

  // Save as an investigation.
  await page.getByRole("button", { name: "Save as investigation" }).click();
  const saveDialog = page.getByRole("dialog");
  await saveDialog.getByRole("textbox", { name: "Investigation name" }).fill(investigationName);
  await saveDialog.getByRole("button", { name: "Save as investigation" }).click();
  await expect(page.getByText(`Saved investigation ${investigationName}.`)).toBeVisible();

  // Reopen from the saved list in a fresh browser context, so nothing comes from
  // in-memory state or browser storage. Only what the API saved can bring it back.
  const returning = await browser.newContext({ baseURL: baseURL ?? undefined });
  const reopened = await returning.newPage();
  await reopened.goto("/");
  await reopened.getByRole("button", { name: "Investigations" }).click();
  const saved = reopened.getByRole("button", { name: new RegExp(`^${investigationName}`) });
  await expect(saved).toBeVisible();
  await saved.getByRole("button", { name: "Open", exact: true }).click();

  await expect(reopened.getByRole("button", { name: `Investigation: ${investigationName}` })).toBeVisible();
  await expect(reopened.getByText(/1 bookmark/)).toBeVisible();
  await expect(reopened.getByText("20 samples")).toBeVisible();

  // The saved breakpoint comes back with the investigation.
  await reopened.getByRole("tab", { name: "Breakpoints" }).click();
  await expect(reopened.getByRole("switch", { name: "Toggle Pressure > 150" })).toBeVisible();
  await returning.close();
});
