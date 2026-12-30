/// <reference lib="dom" />

import { expect, test } from "@playwright/test";
import { createProject } from "./project-helpers.ts";

test.afterEach(async ({ request }) => {
  const response = await request.get("/api/projects/open");
  expect(response.ok()).toBe(true);
  const projects: { projectId: string; projectName: string }[] = await response.json();
  for (const project of projects.filter((item) => item.projectName === "Stacked chart project")) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
});

test("groups series by unit and synchronizes zoom and seek across plots", async ({ page, request }, testInfo) => {
  const location = await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } });
  expect(location.ok()).toBe(true);
  await page.goto("/");
  await createProject(page, "Stacked chart project");
  const rows = Array.from({ length: 20 }, (_, i) => `2026-11-08T10:00:${String(i).padStart(2, "0")}Z,${1000 + i * 10},${10 + i},${11 + i},${i * 100}`);
  await page.locator('input[type="file"]').first().setInputFiles({
    name: "stacked.csv", mimeType: "text/csv",
    buffer: Buffer.from(["Timestamp,Pressure_psi,Slurry_bpm,Clean_bpm,Proppant_lbs", ...rows].join("\n")),
  });
  const wizard = page.getByRole("dialog", { name: /stacked\.csv/ });
  for (const name of ["Pressure_psi", "Slurry_bpm", "Clean_bpm", "Proppant_lbs"]) {
    await wizard.getByRole("checkbox", { name }).check();
  }
  await wizard.getByRole("button", { name: "Open investigation" }).click();
  await page.getByRole("button", { name: "Recordings", exact: true }).click();
  await page.getByRole("button", { name: "Layout: Overlay" }).click();
  await expect(page.getByRole("button", { name: "Layout: By unit" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Configure Y axes" })).toBeDisabled();
  const plot = page.locator('[data-chart-plot="true"]');
  await expect(plot).toBeVisible();
  await expect.poll(() => plot.evaluate((element) => element.clientHeight)).toBeGreaterThanOrEqual(660);

  const chartState = async () => plot.evaluate(async (element) => {
    const path = performance.getEntriesByType("resource").map((entry) => entry.name)
      .find((name) => name.includes("/echarts-for-react.js"));
    if (!path) throw new Error("Loaded chart module not found");
    const module: typeof import("echarts-for-react") = await import(path);
    const chartElement = element.querySelector<HTMLElement>('.echarts-for-react');
    if (!chartElement) throw new Error("Chart element not found");
    const wrapper = new module.default({ option: {} });
    wrapper.ele = chartElement;
    const chart = wrapper.getEchartsInstance();
    if (!chart) throw new Error("Chart instance not found");
    const option = chart.getOption();
    const axes = option.xAxis as { min: number; max: number }[];
    const grids = option.grid as unknown[];
    const valueAxes = (option.yAxis as { min?: number; max?: number }[])
      .map(({ min, max }) => ({ min, max }));
    const zoom = (option.dataZoom as { start: number; end: number; xAxisIndex: number[] }[])[0];
    const position = chart.convertToPixel({ xAxisIndex: 1, yAxisIndex: 1 }, [10, 20]) as number[];
    const sequencePixels = axes.map((_, index) => chart.convertToPixel({ xAxisIndex: index }, 10) as number);
    return { axes, valueAxes, grids: grids.length, zoom, position, sequencePixels };
  });
  await expect.poll(async () => (await chartState()).grids).toBe(3);
  const initial = await chartState();
  expect(initial.zoom.xAxisIndex).toEqual([0, 1, 2]);
  expect(initial.axes.map((axis) => [axis.min, axis.max])).toEqual(
    Array.from({ length: 3 }, () => [0, 19]),
  );

  await plot.evaluate((element, y) => {
    const scrollArea = element.parentElement;
    if (scrollArea) scrollArea.scrollTop = y - scrollArea.clientHeight / 2;
  }, initial.position[1]);
  const rect = await plot.boundingBox();
  if (!rect) throw new Error("Plot has no bounding box");
  await page.mouse.move(rect.x + initial.position[0], rect.y + initial.position[1]);
  await page.mouse.wheel(0, -120);
  await expect.poll(async () => (await chartState()).zoom.end - (await chartState()).zoom.start).toBeLessThan(100);
  const zoomed = await chartState();
  expect(zoomed.zoom.xAxisIndex).toEqual([0, 1, 2]);
  for (const pixel of zoomed.sequencePixels) expect(pixel).toBeCloseTo(zoomed.sequencePixels[0], 1);
  await page.mouse.click(rect.x + zoomed.position[0], rect.y + zoomed.position[1]);
  await expect(page.getByText("Current sample: 10")).toBeVisible();
  expect((await chartState()).zoom.end - (await chartState()).zoom.start).toBeLessThan(100);

  // Alt+wheel on the second group changes its value scale alone.
  const beforeY = await chartState();
  await page.mouse.move(rect.x + beforeY.position[0], rect.y + beforeY.position[1]);
  await page.keyboard.down("Alt");
  try {
    await page.mouse.wheel(0, -120);
  } finally {
    await page.keyboard.up("Alt");
  }
  await expect.poll(async () => (await chartState()).valueAxes[1].min != null).toBe(true);
  const afterY = await chartState();
  expect(afterY.valueAxes[0]).toMatchObject(beforeY.valueAxes[0]);
  expect(afterY.valueAxes[2]).toMatchObject(beforeY.valueAxes[2]);
  expect(afterY.zoom).toEqual(beforeY.zoom);
  await expect(page.getByText("Current sample: 10")).toBeVisible();
  await page.getByRole("button", { name: "Fit Y", exact: true }).click();
  await expect.poll(async () => (await chartState()).valueAxes[1].min == null).toBe(true);
  expect((await chartState()).zoom).toEqual(beforeY.zoom);
  await expect(page.getByText("Current sample: 10")).toBeVisible();

  await plot.evaluate((element) => { element.style.height = "1200px"; });
  const scrollArea = plot.locator("..");
  await expect.poll(() => scrollArea.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(0);
  const cursorBadge = page.locator('[aria-label^="Replay cursor."]');
  await expect(cursorBadge).toBeVisible();
  await scrollArea.evaluate((element) => { element.scrollTop = 240; });
  await expect.poll(async () => {
    const [area, badge] = await Promise.all([scrollArea.boundingBox(), cursorBadge.boundingBox()]);
    return area && badge ? Math.abs(badge.y - area.y - 22) : Number.POSITIVE_INFINITY;
  }).toBeLessThan(3);

  await page.getByRole("button", { name: "Layout: By unit" }).click();
  await expect(page.getByRole("button", { name: "Layout: Overlay" })).toBeVisible();
  await expect.poll(() => cursorBadge.evaluate((element) => getComputedStyle(element).top)).toBe("22px");
  await plot.evaluate((element) => { element.style.height = ""; });
  await expect(page.getByRole("button", { name: "Configure Y axes" })).toBeEnabled();
  expect((await chartState()).zoom.end - (await chartState()).zoom.start).toBeLessThan(100);
  await page.getByRole("button", { name: "Layout: Overlay" }).click();
  await expect.poll(async () => (await chartState()).grids).toBe(3);
  const restored = await chartState();
  expect(restored.zoom.end - restored.zoom.start).toBeLessThan(100);
  for (const pixel of restored.sequencePixels) expect(pixel).toBeCloseTo(restored.sequencePixels[0], 1);
});
