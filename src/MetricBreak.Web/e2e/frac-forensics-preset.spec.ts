import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

const csv = fileURLToPath(new URL("../../../samples/frac_stage_14_screenout_cavitation.csv", import.meta.url));
const preset = fileURLToPath(new URL("../../../samples/frac_forensics_presets.json", import.meta.url));

test("loads the stage 14 pack and navigates to cavitation, screenout precursor and over-pressure", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Recordings", exact: true }).click();
  await page.getByRole("button", { name: /^(Import recording|Import CSV)$/ }).first().click();
  await page.getByRole("dialog", { name: /Open a CSV/ }).locator('input[type="file"]').setInputFiles(csv);
  const wizard = page.getByRole("dialog", { name: /frac_stage_14_screenout_cavitation\.csv/ });
  await wizard.getByLabel("Choose forensics preset").setInputFiles({
    name: "invalid.json", mimeType: "application/json", buffer: Buffer.from('{"schemaVersion":2}'),
  });
  await expect(wizard.getByText("Unsupported preset schema version.")).toBeVisible();
  await expect(wizard.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
  await wizard.getByLabel("Choose forensics preset").setInputFiles(preset);
  await expect(wizard.getByText("Stage 14 — Screenout and cavitation", { exact: true })).toBeVisible();
  await expect(wizard.getByText(/3 calculations and 4 breakpoints/)).toBeVisible();
  await wizard.getByRole("button", { name: "Continue", exact: true }).click();
  await wizard.getByRole("checkbox", { name: "Treating_Pressure_psi", exact: true }).check();
  await wizard.getByRole("checkbox", { name: "Slurry_Rate_bpm", exact: true }).check();
  await wizard.getByRole("checkbox", { name: "Hydraulic_Horsepower_HHP", exact: true }).check();
  await wizard.getByRole("button", { name: "Configure breakpoints" }).click();
  await expect(wizard.getByText("Breakpoints (4)", { exact: true })).toBeVisible();
  await wizard.getByRole("button", { name: "Continue", exact: true }).click();
  await wizard.getByRole("button", { name: /^Debug/ }).click();

  await expect(page.getByText(/^Current sample: 0\b/)).toBeVisible();
  await page.getByRole("tab", { name: "Breakpoints", exact: true }).click();
  await page.getByRole("button", { name: /^Next hit for Blender_Tub_Level_pct/ }).click();
  await expect(page.getByText(/^Current sample: 10\b/)).toBeVisible();
  await page.getByRole("tab", { name: "Breakpoints", exact: true }).click();
  await page.getByRole("button", { name: /^Next hit for Pressure_Rate_of_Change_psi_sec/ }).click();
  await expect(page.getByText(/^Current sample: 18\b/)).toBeVisible();
  await page.getByRole("tab", { name: "Breakpoints", exact: true }).click();
  await page.getByRole("button", { name: /^Next hit for Treating_Pressure_psi/ }).click();
  await expect(page.getByText(/^Current sample: 20\b/)).toBeVisible();
  await page.getByRole("tab", { name: "Breakpoints", exact: true }).click();
  await page.getByRole("button", { name: /^Previous hit for Pressure_Rate_of_Change_psi_sec/ }).click();
  await expect(page.getByText(/^Current sample: 18\b/)).toBeVisible();
});
