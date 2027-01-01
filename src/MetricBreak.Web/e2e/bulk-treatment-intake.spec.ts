import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator } from "@playwright/test";

async function verticalScrollOwners(dialog: Locator): Promise<(string | null)[]> {
  return dialog.evaluate(element => [element, ...element.querySelectorAll("*")]
    .filter(node => node.clientHeight > 0 && node.scrollHeight > node.clientHeight + 1 &&
      /^(auto|scroll)$/.test(getComputedStyle(node).overflowY))
    .map(node => node.getAttribute("aria-label")));
}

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
  const other = await request.post("/api/projects", { data: { projectName: "Other intake well" } });
  expect(other.ok()).toBe(true);
  const { projectId: otherId } = await other.json();
  expect((await request.post(`/api/projects/${otherId}/close`)).ok()).toBe(true);
  expect((await request.post(`/api/projects/${projectId}/activate`)).ok()).toBe(true);

  const folder = testInfo.outputPath("treatments");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "Treatment01.csv"),
    "Well_Name,Bulk intake well\n\nTimestamp,Pressure\n2026-12-20T10:00:00Z,100\n2026-12-20T10:00:01Z,200\n2026-12-20T10:00:02Z,300\n");
  writeFileSync(join(folder, "Treatment09.csv"),
    "Well_Name,Bulk intake well\n\nTimestamp,Pressure\n2026-12-20T10:00:00Z,100\n2026-12-20T10:00:01Z,200\n2026-12-20T10:00:01Z,300\n2026-12-20T10:00:02Z,400\n");
  writeFileSync(join(folder, "Treatment10.csv"),
    "Well_Name,Other intake well\n\nTimestamp,Pressure\n2026-12-20T10:00:00Z,100\n2026-12-20T10:00:01Z,200\n");
  writeFileSync(join(folder, "Treatment11.csv"),
    "Timestamp,Pressure\n2026-12-20T10:00:00Z,110\n2026-12-20T10:00:01Z,220\n");
  writeFileSync(join(folder, "OtherLayout.csv"), "Time,Rate\n0,1\n1,2\n");
  writeFileSync(join(folder, "notes.txt"), "ignore me\n");

  await page.addInitScript(() => localStorage.setItem("metricbreak-engineering-domain", "frac"));
  await page.goto("/");
  await expect(page.getByRole("button", { name: /^Well - Bulk intake well/ })).toBeVisible();
  await page.getByRole("button", { name: "Treatments", exact: true }).click();
  // First verify a long, ordinary review in a roomy viewport: only the
  // destination table scrolls; the dialog header, tabs and footer stay fixed.
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.getByRole("button", { name: "Bulk import treatments", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Import treatments" });
  const scrollFiles = testInfo.outputPath("scroll-treatments");
  mkdirSync(scrollFiles, { recursive: true });
  const longReviewFiles = Array.from({ length: 9 }, (_, index) => {
    const file = join(scrollFiles, `TreatmentScroll${index + 1}.csv`);
    writeFileSync(file, "Well_Name,Bulk intake well\n\nTimestamp,ScrollLayoutPressure\n2026-12-20T10:00:00Z,100\n2026-12-20T10:00:01Z,200\n");
    return file;
  });
  await dialog.getByLabel("Select CSV files").setInputFiles(longReviewFiles);
  const destinationScroll = dialog.getByRole("region", { name: "Treatment destinations" });
  await expect(destinationScroll).toBeVisible();
  await expect.poll(() => verticalScrollOwners(dialog)).toEqual(["Treatment destinations"]);
  const fixed = [
    dialog.getByRole("heading", { name: "Import treatments" }),
    dialog.getByRole("tablist", { name: "Import review sections" }),
    dialog.getByText(/Select up to 100 CSV files/),
    dialog.getByRole("button", { name: "Import 9 files" }),
  ];
  const positions = await Promise.all(fixed.map(item => item.boundingBox()));
  await destinationScroll.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect.poll(() => destinationScroll.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  const last = dialog.getByRole("checkbox", { name: "Include TreatmentScroll9.csv" });
  await expect(last).toBeInViewport();
  await expect(dialog.getByRole("columnheader", { name: "CSV file" })).toBeInViewport();
  expect(await Promise.all(fixed.map(item => item.boundingBox()))).toEqual(positions);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

  // A short window plus import warnings uses a single inner review pane,
  // keeping all the notices and rows accessible without a nested scrollbar.
  await page.setViewportSize({ width: 1280, height: 650 });
  await page.getByRole("button", { name: "Bulk import treatments", exact: true }).click();
  await dialog.getByLabel("Select folder").setInputFiles(folder);
  await expect(dialog.getByText(/Confirm the mapping from Treatment01.csv/)).toBeVisible();
  await expect(dialog.getByText("1 non-CSV file was ignored.")).toBeVisible();
  await expect(dialog.getByText(/1 file does not share this header/)).toBeVisible();
  await expect(dialog.getByRole("table", { name: "CSV import review" })).toBeVisible();
  await expect(dialog.getByText(/3 to existing wells · 1 unassigned/)).toBeVisible();
  await expect.poll(() => verticalScrollOwners(dialog)).toEqual(["Import details"]);
  const reviewPane = dialog.getByRole("region", { name: "Import details" });
  await reviewPane.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect(dialog.getByText(/3 to existing wells · 1 unassigned/)).toBeInViewport();
  await expect(dialog.getByRole("button", { name: "Import 4 files" })).toBeInViewport();
  const tabs = dialog.getByRole("tablist", { name: "Import review sections" });
  const channelTab = tabs.getByRole("tab", { name: /Channel mapping/ });
  await expect(channelTab).toBeInViewport();
  await channelTab.click();
  const channelPanel = dialog.getByRole("tabpanel", { name: /Channel mapping/ });
  await expect(channelPanel.getByRole("button", { name: /Map channel names and units/ })).toHaveAttribute("aria-expanded", "true");
  await expect(channelPanel.getByRole("button", { name: /Map channel names and units/ })).toBeInViewport();
  expect((await verticalScrollOwners(dialog)).length).toBeLessThanOrEqual(1);
  await expect(tabs.getByRole("tab", { name: "Timestamp" })).toBeInViewport();
  await tabs.getByRole("tab", { name: "Timestamp" }).click();
  await expect(dialog.getByRole("combobox", { name: "Timestamp column" })).toBeVisible();
  await tabs.getByRole("tab", { name: "Well destinations" }).click();
  await expect(dialog.getByRole("table", { name: "CSV import review" })).toBeVisible();
  await dialog.getByRole("button", { name: "Import 4 files" }).click();
  await expect(dialog.getByText("4 imported · 1 skipped · 0 failed")).toBeVisible({ timeout: 60_000 });
  await expect(dialog.getByText("3 assigned · 1 unassigned · 0 assignment unconfirmed")).toBeVisible();
  const standalone = await request.get("/api/recordings/unassigned");
  expect(standalone.ok()).toBe(true);
  expect((await standalone.json()).recordings).toEqual(expect.arrayContaining([
    expect.objectContaining({ sourceName: "Treatment11.csv" }),
  ]));
  const stillOpen = await request.get("/api/projects/open");
  expect((await stillOpen.json()).map((well: { projectId: string }) => well.projectId)).toEqual([projectId]);
  await expect(dialog.getByText(/OtherLayout.csv: skipped/)).toBeVisible();
  await dialog.getByRole("button", { name: "Review in Well QA/QC" }).click();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.getByRole("heading", { name: "Well Treatment Matrix" })).toBeVisible();
  await expect(page.getByText("2 treatments", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Scan well", exact: true }).click();
  await expect(page.getByText("2/2 processed", { exact: true })).toBeVisible({ timeout: 90_000 });
  const matrix = page.getByRole("table", { name: "Well treatment QA/QC results" });
  const flagged = matrix.getByRole("row").filter({ has: page.getByRole("button", { name: "Treatment09", exact: true }) });
  await expect(flagged.getByText("Review", { exact: true })).toBeVisible();
  await flagged.getByRole("button", { name: /duplicate timestamp groups/i }).click();
  await expect(page.getByText("Current sample: 2")).toBeVisible({ timeout: 30_000 });
  const openOther = await request.post("/api/projects/open", { data: { rootPath: (await other.json()).rootPath } });
  expect(openOther.ok()).toBe(true);
  const otherRecordings = await request.get(`/api/projects/${otherId}/recordings`);
  expect(otherRecordings.ok()).toBe(true);
  expect((await otherRecordings.json()).recordings).toEqual([
    expect.objectContaining({ sourceName: "Treatment10.csv" }),
  ]);
});
