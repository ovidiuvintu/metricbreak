/// <reference lib="dom" />

import { expect, test } from "@playwright/test";

test("settings title and well storage description remain fixed while preferences scroll", async ({ page }) => {
  await page.route("**/api/projects/open", route => route.fulfill({ json: [] }));
  await page.route("**/api/projects/available", route => route.fulfill({ json: [] }));
  await page.route("**/api/projects/location", route => route.fulfill({
    json: { folder: "C:/wells", defaultFolder: "C:/wells" },
  }));
  await page.addInitScript(() => localStorage.setItem("metricbreak-engineering-domain", "frac"));
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto("/?section=settings");

  const main = page.getByRole("main");
  const title = main.getByRole("heading", { name: "Settings", exact: true });
  const description = main.getByText("Application preferences and the well storage location.", { exact: true });
  const content = main.getByRole("region", { name: "Settings content" });
  await expect(title).toBeInViewport();
  await expect(description).toBeInViewport();
  await expect(content.getByRole("textbox", { name: "Wells folder" })).toHaveValue("C:/wells");
  await expect.poll(() => content.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);

  const fixedGeometry = async () => ({
    title: await title.boundingBox(),
    description: await description.boundingBox(),
    documentScroll: await page.evaluate(() => window.scrollY),
  });
  const before = await fixedGeometry();
  await content.hover();
  await page.mouse.wheel(0, 500);
  await expect.poll(() => content.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await expect.poll(fixedGeometry).toEqual(before);

  // The last card must still be accessible without moving the page header.
  const lastAction = content.getByRole("button", { name: "Delete workspace data", exact: true });
  await lastAction.scrollIntoViewIfNeeded();
  await expect(lastAction).toBeInViewport();
  await expect.poll(fixedGeometry).toEqual(before);
});
