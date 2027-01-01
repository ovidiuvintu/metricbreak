import { expect, test } from "@playwright/test";

test("manual triage scans beyond eight files and preserves the page when returning from replay", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("metricbreak-engineering-domain", "general"));
  await page.goto("/");
  await page.getByRole("button", { name: "Triage", exact: true }).click();
  const files = Array.from({ length: 17 }, (_, index) => {
    const duplicate = index === 16;
    const data = "Timestamp,Pressure\n2026-12-20T10:00:00Z,100\n2026-12-20T10:00:01Z,200\n"
      + (duplicate ? "2026-12-20T10:00:01Z,250\n" : "")
      + "2026-12-20T10:00:02Z,300\n2026-12-20T10:00:03Z,400\n";
    return { name: `Manual${String(index + 1).padStart(2, "0")}.csv`, mimeType: "text/csv", buffer: Buffer.from(data) };
  });
  await page.locator('input[type="file"][multiple]').setInputFiles(files);
  await expect(page.getByText("Page 1 of 3", { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByLabel("File status summary")).toHaveText("Matched 1 · No match 16 · Not evaluated 0");
  await expect(page.getByRole("button", { name: /^Remove Manual/ })).toHaveCount(8);
  await expect(page.getByRole("button", { name: "Manual17.csv, matched", exact: true })).toBeVisible();

  await page.getByRole("combobox", { name: "Result" }).click();
  await page.getByRole("option", { name: "No match", exact: true }).click();
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Page 2 of 2", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Remove Manual/ })).toHaveCount(8);
  await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Manual16.csv, no match", exact: true }).click();
  await expect(page.getByText(/Current sample: 0/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Back to triage", exact: true }).click();
  await expect(page.getByText("Showing 9–16 of 16 filtered files")).toBeVisible();
  await expect(page.getByLabel("File status summary")).toHaveText("Matched 1 · No match 16 · Not evaluated 0");
});
