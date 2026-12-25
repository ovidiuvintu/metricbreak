import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

test("imports a treatment folder with one mapping and reviews a flagged file", async ({ page, request }, testInfo) => {
  test.setTimeout(120_000);
  const opened = await request.get("/api/projects/open");
  expect(opened.ok()).toBe(true);
  for (const well of await opened.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${well.projectId}/close`)).ok()).toBe(true);
  }
  expect((await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } })).ok()).toBe(true);
  const create = await request.post("/api/projects", { data: { projectName: "Bulk intake well" } });
  expect(create.ok()).toBe(true);
  const { projectId } = await create.json();
  expect((await request.post(`/api/projects/${projectId}/activate`)).ok()).toBe(true);

  const folder = testInfo.outputPath("treatments");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "Treatment01.csv"),
    "Timestamp,Pressure\n2026-12-20T10:00:00Z,100\n2026-12-20T10:00:01Z,200\n2026-12-20T10:00:02Z,300\n");
  writeFileSync(join(folder, "Treatment09.csv"),
    "Timestamp,Pressure\n2026-12-20T10:00:00Z,100\n2026-12-20T10:00:01Z,200\n2026-12-20T10:00:01Z,300\n2026-12-20T10:00:02Z,400\n");
  writeFileSync(join(folder, "OtherLayout.csv"), "Time,Rate\n0,1\n1,2\n");
  writeFileSync(join(folder, "notes.txt"), "ignore me\n");

  await page.addInitScript(() => localStorage.setItem("metricbreak-engineering-domain", "frac"));
  await page.goto("/");
  await expect(page.getByRole("button", { name: /^Well - Bulk intake well/ })).toBeVisible();
  await page.getByRole("button", { name: "Treatments", exact: true }).click();
  await page.getByRole("button", { name: "Bulk import treatments", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Import treatments" });
  await dialog.getByLabel("Select folder").setInputFiles(folder);
  await expect(dialog.getByText(/Confirm the mapping from Treatment01.csv/)).toBeVisible();
  await expect(dialog.getByText("1 non-CSV file was ignored.")).toBeVisible();
  await expect(dialog.getByText(/1 file does not share this header/)).toBeVisible();
  await dialog.getByRole("button", { name: "Import 3 files" }).click();
  await expect(dialog.getByText("2 imported · 1 skipped · 0 failed")).toBeVisible({ timeout: 60_000 });
  await expect(dialog.getByText(/OtherLayout.csv: skipped/)).toBeVisible();
  await dialog.getByRole("button", { name: "Review in Well QA/QC" }).click();
  await expect(page.getByRole("heading", { name: "Well Treatment Matrix" })).toBeVisible();
  await expect(page.getByText("2 treatments", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Scan well", exact: true }).click();
  await expect(page.getByText("2/2 processed", { exact: true })).toBeVisible({ timeout: 90_000 });
  const matrix = page.getByRole("table", { name: "Well treatment QA/QC results" });
  const flagged = matrix.getByRole("row").filter({ has: page.getByRole("button", { name: "Treatment09", exact: true }) });
  await expect(flagged.getByText("Review", { exact: true })).toBeVisible();
  await flagged.getByRole("button", { name: /duplicate timestamp groups/i }).click();
  await expect(page.getByText("Current sample: 2")).toBeVisible({ timeout: 30_000 });
});
