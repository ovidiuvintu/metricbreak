/// <reference lib="dom" />

import { expect, test } from "@playwright/test";

for (const domain of ["frac", "general"] as const) {
  test(`${domain} catalog scrolls recordings without moving its header or actions`, async ({ page }) => {
    // Mock the catalog so the layout test is independent of archived recordings.
    const recordings = Array.from({ length: 30 }, (_, index) => ({
      recordingId: `recording-${index}`,
      name: `Catalog recording ${index + 1}`,
      sourceName: `recording-${index}.csv`,
      sourceContentHash: `hash-${index}`,
      sourceSizeInBytes: 100,
      sampleCount: 10800,
      importedAtUtc: "2026-12-30T00:00:00Z",
    }));

    await page.route("**/api/projects/open", route => route.fulfill({ json: [] }));
    await page.route("**/api/projects/available", route => route.fulfill({ json: [] }));
    await page.route("**/api/investigations", route => route.fulfill({ json: { investigations: [] } }));
    await page.route(domain === "frac" ? "**/api/recordings/unassigned" : "**/api/recordings",
      route => route.fulfill({ json: { recordings } }));
    await page.addInitScript(value => localStorage.setItem("metricbreak-engineering-domain", value), domain);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/?section=recordings");

    const main = page.getByRole("main");
    const title = main.getByRole("heading", { name: domain === "frac" ? "Unassigned recordings" : "Recordings", exact: true });
    const sample = main.getByRole("button", { name: "Try the sample", exact: true });
    const importButton = main.getByRole("button", { name: domain === "frac" ? "Import treatment" : "Import recording", exact: true });
    const bulk = main.getByRole("button", { name: "Bulk import treatments", exact: true });
    const content = main.getByRole("region", { name: "Recording catalog content" });

    const description = main.getByText(domain === "frac" ? /^Open a standalone recording/ : /^Imported recordings are stored locally/);
    await expect(title).toBeInViewport();
    await expect(sample).toBeInViewport();
    await expect(importButton).toBeInViewport();
    if (domain === "frac") await expect(bulk).toBeInViewport();
    await expect(content.getByText("Catalog recording 1", { exact: true })).toBeInViewport();
    await expect(content.getByText("Catalog recording 30", { exact: true })).not.toBeInViewport();
    await expect.poll(() => content.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);

    const fixedGeometry = async () => ({
      title: await title.boundingBox(),
      description: await description.boundingBox(),
      sample: await sample.boundingBox(),
      importButton: await importButton.boundingBox(),
      bulk: domain === "frac" ? await bulk.boundingBox() : null,
      documentScroll: await page.evaluate(() => window.scrollY),
    });
    const before = await fixedGeometry();
    await content.hover();
    await page.mouse.wheel(0, 500);
    await expect.poll(() => content.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await expect.poll(fixedGeometry).toEqual(before);

    // Last recording and the existing recent investigations section remain reachable.
    await content.getByText("Recent investigations", { exact: true }).scrollIntoViewIfNeeded();
    await expect(content.getByText("Recent investigations", { exact: true })).toBeInViewport();
    await expect(content.getByText("Catalog recording 30", { exact: true })).toBeInViewport();
    await expect.poll(fixedGeometry).toEqual(before);
    if (domain === "frac") {
      await expect(content.getByRole("button", { name: "Assign Catalog recording 30 to well" })).toBeInViewport();
    }
    await expect(importButton).toBeEnabled();
  });
}
