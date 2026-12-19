/// <reference lib="dom" />

import { expect, test, type Page } from "@playwright/test";
import { createProject } from "./project-helpers.ts";

async function chartState(page: Page, remember = false) {
  return page.evaluate(async (rememberCurrent) => {
    const path = performance.getEntriesByType("resource").map(entry => entry.name).find(name => name.includes("/echarts-for-react.js"));
    if (!path) throw new Error("Loaded chart module not found");
    const module: typeof import("echarts-for-react") = await import(path);
    const state = window as Window & { previousCharts?: ReturnType<InstanceType<typeof module.default>["getEchartsInstance"]>[] };
    const charts = [...document.querySelectorAll<HTMLElement>(".echarts-for-react")].map(element => {
      const wrapper = new module.default({ option: {} });
      wrapper.ele = element;
      return wrapper.getEchartsInstance();
    }).filter(chart => chart && !chart.isDisposed());
    if (rememberCurrent) state.previousCharts = charts;
    return {
      ids: charts.map(chart => chart.id),
      previousDisposed: state.previousCharts?.[0]?.isDisposed() ?? null,
      disposedCount: state.previousCharts?.filter(chart => chart.isDisposed()).length ?? 0,
      sizeMismatches: charts.map(chart => ({
        chartWidth: chart.getWidth(), chartHeight: chart.getHeight(),
        elementWidth: chart.getDom().clientWidth, elementHeight: chart.getDom().clientHeight,
      })).filter(size => size.elementWidth <= 0 || size.elementHeight <= 0
        || size.chartWidth !== size.elementWidth || size.chartHeight !== size.elementHeight),
    };
  }, remember);
}

const csv = (name: string) => ({ name, mimeType: "text/csv", buffer: Buffer.from(
  ["Timestamp,Pressure,Flow", ...Array.from({ length: 40 }, (_, index) => `2026-11-08T10:00:${String(index).padStart(2, "0")}Z,${100 + index},${20 + index}`)].join("\n"),
) });

test("retains one recording chart and disposes previews and replaced recordings", async ({ page, request, context }, testInfo) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("console", message => { if (/\[ECharts\].*(disposed|Unknown series|DOM width or height)/i.test(message.text())) errors.push(message.text()); });
  page.on("pageerror", error => errors.push(error.message));
  const projects = await request.get("/api/projects/open");
  expect(projects.ok()).toBe(true);
  for (const project of await projects.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
  expect((await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } })).ok()).toBe(true);
  await page.goto("/");
  await createProject(page, "Chart lifecycle project");
  await page.locator('input[type="file"]').first().setInputFiles(csv("lifecycle-0.csv"));
  const openWizard = async (name: string) => {
    const wizard = page.getByRole("dialog", { name: new RegExp(name.replace(".", "\\.")) });
    await expect(wizard).toBeVisible();
    const pressure = wizard.getByRole("checkbox", { name: "Pressure", exact: true });
    const timestamp = wizard.getByRole("combobox", { name: "Timestamp column", exact: true });
    await expect(pressure.or(timestamp)).toBeVisible();
    if (await timestamp.isVisible()) await wizard.getByRole("button", { name: "Continue", exact: true }).click();
    await pressure.check();
    await wizard.getByRole("button", { name: "Configure breakpoints" }).click();
    await wizard.getByRole("button", { name: "Continue", exact: true }).click();
    await wizard.getByRole("button", { name: /^Debug/ }).click();
    await expect(page.getByText("Current sample: 0")).toBeVisible();
    await expect.poll(async () => (await chartState(page)).ids.length).toBe(1);
  };
  await openWizard("lifecycle-0.csv");
  const initial = await chartState(page);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  const heapSamples: number[] = [];
  const measure = async () => {
    await cdp.send("HeapProfiler.collectGarbage");
    const result = await cdp.send("Performance.getMetrics");
    const heap = result.metrics.find(metric => metric.name === "JSHeapUsedSize");
    if (!heap) throw new Error("JavaScript heap metric not available");
    heapSamples.push(heap.value);
  };
  await measure();
  for (let cycle = 0; cycle < 5; cycle++) {
    await page.getByRole("button", { name: "Collapse inspector", exact: true }).click();
    await expect.poll(async () => (await chartState(page)).ids).toEqual(initial.ids);
    await expect.poll(async () => (await chartState(page)).sizeMismatches).toEqual([]);
    await page.getByRole("button", { name: "Expand inspector", exact: true }).click();
    for (const section of ["Dashboard", "Investigations", "Recordings"]) {
      await page.getByRole("button", { name: section, exact: true }).click();
    }
    await expect.poll(async () => (await chartState(page)).ids).toEqual(initial.ids);
    await expect.poll(async () => (await chartState(page)).sizeMismatches).toEqual([]);
    await page.getByRole("button", { name: "Step forward", exact: true }).click();
    await expect(page.getByText(`Current sample: ${cycle + 1}`)).toBeVisible();
    await measure();
  }
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Investigations", exact: true }).click();
  const project = page.getByRole("region", { name: "Chart lifecycle project", exact: true });
  for (let cycle = 0; cycle < 3; cycle++) {
    const charts = project.getByRole("button", { name: "Charts", exact: true });
    if (await charts.getAttribute("aria-expanded") === "false") await charts.click();
    await project.getByRole("button", { name: /^Pressure/ }).click();
    await expect(page.getByRole("heading", { name: "Pressure", exact: true })).toBeVisible();
    await expect.poll(async () => (await chartState(page)).ids.length).toBe(2);
    await chartState(page, true);
    await project.getByRole("button", { name: "Source", exact: true }).click();
    await expect.poll(async () => (await chartState(page)).disposedCount).toBe(1);
    await expect.poll(async () => (await chartState(page)).ids).toEqual(initial.ids);
  }
  await page.getByRole("button", { name: "Triage", exact: true }).click();
  await page.locator('input[type="file"][multiple]').setInputFiles([csv("preview-one.csv"), csv("preview-two.csv")]);
  await expect.poll(async () => (await chartState(page)).ids.length).toBe(3);
  await chartState(page, true);
  await page.getByRole("button", { name: "Recordings", exact: true }).click();
  await expect.poll(async () => (await chartState(page)).disposedCount).toBe(2);
  await expect.poll(async () => (await chartState(page)).ids).toEqual(initial.ids);
  for (let cycle = 1; cycle <= 3; cycle++) {
    await chartState(page, true);
    await page.getByRole("button", { name: "Import CSV", exact: true }).click();
    const discard = page.getByRole("dialog", { name: "Save investigation before leaving this recording?" });
    if (await discard.isVisible()) await discard.getByRole("button", { name: "Discard and continue", exact: true }).click();
    await page.locator('input[type="file"]').first().setInputFiles(csv(`lifecycle-${cycle}.csv`));
    await openWizard(`lifecycle-${cycle}.csv`);
    await expect.poll(async () => (await chartState(page)).previousDisposed).toBe(true);
    await expect.poll(async () => (await chartState(page)).ids.length).toBe(1);
  }
  await page.evaluate(() => { delete (window as Window & { previousCharts?: unknown }).previousCharts; });
  await measure();
  const measurements = { heapSamples, deltaBytes: heapSamples[heapSamples.length - 1] - heapSamples[0], navigationCycles: 5, investigationPreviews: 3, triagePreviews: 2, recordingReplacements: 3 };
  console.info("Chart lifecycle measurements:", JSON.stringify(measurements));
  await testInfo.attach("chart-heap-samples", { body: JSON.stringify(measurements), contentType: "application/json" });
  expect(errors).toEqual([]);
  await cdp.detach();
});
