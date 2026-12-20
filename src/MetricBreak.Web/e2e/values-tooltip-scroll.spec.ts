/// <reference lib="dom" />

import { expect, test } from "@playwright/test";

test("Values tooltips do not shift the workspace or expand page overflow while scrolling", async ({ page, request }, testInfo) => {
  const open = await request.get("/api/projects/open");
  expect(open.ok()).toBe(true);
  for (const project of await open.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
  expect((await request.put("/api/projects/location", {
    data: { folder: testInfo.outputPath("workspace") },
  })).ok()).toBe(true);
  await page.goto("/");
  const names = Array.from({ length: 45 }, (_, i) => `Pressure_${String(i + 1).padStart(2, "0")}_psi`);
  const csv = [
    ["Timestamp", ...names].join(","),
    ...Array.from({ length: 8 }, (_, i) => [
      new Date(Date.UTC(2026, 11, 1, 10, 0, i)).toISOString(),
      ...names.map((_, j) => 7000 + j + i),
    ].join(",")),
  ].join("\n");
  await page.locator('input[type="file"]').first().setInputFiles({
    name: "values-tooltip-scroll.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  const wizard = page.getByRole("dialog", { name: /values-tooltip-scroll\.csv/ });
  await wizard.getByRole("checkbox", { name: names[0], exact: true }).check();
  await wizard.getByRole("button", { name: "Open investigation" }).click();
  await page.getByRole("button", { name: "Recordings", exact: true }).click();
  await expect(page.getByText("Current sample: 0")).toBeVisible();
  await page.getByRole("tab", { name: "Values", exact: true }).click();
  const panel = page.getByRole("tabpanel", { name: "Values" });
  await panel.getByLabel("Show all channels", { exact: true }).check();
  const list = panel.getByRole("region", { name: "Channel values" });
  await expect.poll(() => list.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);

  // Use the list and splitter bounds plus document overflow, not a screenshot
  // or hard-coded coordinates, so this checks layout at any supported size.
  const splitter = page.getByRole("separator", { name: "Resize chart and inspector" });
  const readGeometry = async () => ({
    list: await list.boundingBox(),
    splitter: await splitter.boundingBox(),
    pageWidth: await page.evaluate(() => document.documentElement.scrollWidth),
    viewportWidth: await page.evaluate(() => document.documentElement.clientWidth),
  });
  const before = await readGeometry();
  const firstName = list.getByText(names[0], { exact: true });
  await firstName.hover();
  await expect(page.getByRole("tooltip")).toHaveText(names[0]);
  await expect.poll(readGeometry).toEqual(before);
  await page.mouse.wheel(0, 500);
  await expect.poll(() => list.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await expect.poll(readGeometry).toEqual(before);

  // Move to a different visible value, ensuring tooltip help remains usable.
  const visibleName = await list.evaluate((el, channelNames) => {
    const bounds = el.getBoundingClientRect();
    return Array.from(el.querySelectorAll("span"))
      .find(item => {
        const r = item.getBoundingClientRect();
        return channelNames.includes(item.textContent ?? "") &&
          r.top >= bounds.top && r.bottom <= bounds.bottom;
      })?.textContent ?? null;
  }, names);
  expect(visibleName).not.toBeNull();
  await list.getByText(visibleName!, { exact: true }).hover();
  await expect(page.getByRole("tooltip")).toHaveText(visibleName!);
  await expect.poll(readGeometry).toEqual(before);
});
