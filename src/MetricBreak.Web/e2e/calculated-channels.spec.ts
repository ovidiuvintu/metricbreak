import { expect, test } from "@playwright/test";

test("maps a hydraulic horsepower template and debugs the calculated channel", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Recordings", exact: true }).click();
  await page.getByRole("button", { name: /^(Import recording|Import CSV)$/ }).first().click();
  const picker = page.getByRole("dialog", { name: /Open a CSV/ });
  await picker.locator('input[type="file"]').setInputFiles({
    name: "calculated-frac.csv", mimeType: "text/csv",
    buffer: Buffer.from("Timestamp,Pressure,Rate\n2026-11-15T10:00:00Z,4080,10\n2026-11-15T10:00:01Z,4080,20\n2026-11-15T10:00:02Z,4080,30\n"),
  });
  const wizard = page.getByRole("dialog", { name: /calculated-frac\.csv/ });
  await wizard.getByRole("button", { name: "Add calculated channels (optional)" }).click();
  await wizard.getByRole("combobox", { name: "Calculation template" }).click();
  await page.getByRole("option", { name: "Frac: Hydraulic horsepower" }).click();
  await wizard.getByRole("combobox", { name: "Treating pressure (psi)" }).click();
  await page.getByRole("option", { name: "Pressure" }).click();
  await wizard.getByRole("combobox", { name: "Slurry rate (bbl/min)" }).click();
  await page.getByRole("option", { name: "Rate" }).click();
  await expect(wizard.getByRole("button", { name: "Add calculation" })).toBeDisabled();
  await wizard.getByRole("checkbox", { name: /confirmed the mapped channels/ }).check();
  await wizard.getByRole("button", { name: "Add calculation" }).click();
  await wizard.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(wizard.getByRole("checkbox", { name: "Hydraulic horsepower" })).not.toBeChecked();
  await expect(wizard.getByText("Calculated", { exact: true })).toBeVisible();
  await wizard.getByRole("button", { name: "Configure breakpoints" }).click();
  await wizard.getByRole("button", { name: "Add", exact: true }).click();
  const breakpoint = page.getByRole("dialog", { name: "Add Breakpoint" });
  await breakpoint.getByRole("combobox").nth(1).click();
  await page.getByRole("option", { name: /Hydraulic horsepower.*Not on chart/ }).click();
  await breakpoint.getByRole("spinbutton", { name: "Threshold" }).fill("1500");
  await breakpoint.getByRole("button", { name: "Create Breakpoint" }).click();
  await expect(wizard.getByText("> 1,500")).toBeVisible();
  await wizard.getByRole("button", { name: "Continue", exact: true }).click();
  await wizard.getByRole("button", { name: /^Run/ }).click();
  await expect(page.getByText("Current sample: 1")).toBeVisible();
  const hit = page.getByRole("alert").filter({ hasText: "Breakpoint hit at sample 1" });
  await expect(hit).toContainText("Hydraulic horsepower is not on chart.");
  await page.getByRole("tab", { name: "Channels", exact: true }).click();
  const hhp = page.getByRole("checkbox", { name: "Hydraulic horsepower" });
  await expect(hhp).not.toBeChecked();
  await hit.getByRole("button", { name: "Show channel", exact: true }).click();
  await expect(hhp).toBeChecked();
});
