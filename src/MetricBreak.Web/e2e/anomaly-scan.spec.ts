import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

const anomalyCsv = fileURLToPath(new URL("../../../samples/synthetic_frac_job_log_3hr_anomalies.csv", import.meta.url));

test.beforeEach(async ({ request }, testInfo) => {
  const openProjects = await request.get("/api/projects/open");
  expect(openProjects.ok()).toBe(true);
  for (const project of await openProjects.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
  const response = await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } });
  expect(response.ok()).toBe(true);
});

test("scans anomaly evidence and jumps to its trigger sample", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.locator('input[type="file"]').first().setInputFiles(anomalyCsv);

  const projectDialog = page.getByRole("dialog", { name: "Choose a project" });
  await projectDialog.getByRole("textbox", { name: "New project name" }).fill("Anomaly scan project");
  await projectDialog.getByRole("button", { name: "Create project" }).click();
  const wizard = page.getByRole("dialog", { name: /synthetic_frac_job_log_3hr_anomalies\.csv/ });
  await wizard.getByRole("checkbox", { name: "Treating_Pressure_psi" }).check();
  await wizard.getByRole("button", { name: "Configure breakpoints" }).click();
  await wizard.getByRole("button", { name: "Continue" }).click();
  await wizard.getByRole("button", { name: /^Debug/ }).click();

  await expect(page.getByText("Current sample: 0")).toBeVisible();
  await page.getByRole("tab", { name: "Anomalies" }).click();
  await page.getByRole("button", { name: "Find anomalies" }).click();
  await expect(page.getByRole("button", { name: "Find anomalies" })).toBeEnabled({ timeout: 90_000 });

  const finding = page.getByText(
    "Scale_Inhibitor_Concentration_gpt: persistent Upward change from 0 to 0.15.",
    { exact: true },
  ).locator("xpath=ancestor::li[1]");
  await expect(finding).toContainText("Scale_Inhibitor_Concentration_gpt · Sudden change");
  await finding.getByText("Details", { exact: true }).click();
  await finding.getByText("Technical details (JSON)", { exact: true }).click();
  await expect(finding).toContainText('"transitionSequence": 300');
  await expect(finding).toContainText('"confirmationSequence": 319');
  await expect(page.getByText("Current sample: 0")).toBeVisible();

  await finding.getByRole("button", { name: "Go to event location 300" }).click();
  await expect(page.getByText("Current sample: 300")).toBeVisible();
});
