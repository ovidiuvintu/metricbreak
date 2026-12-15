/// <reference lib="dom" />

import { expect, test } from "@playwright/test";

for (const fixture of [
  { name: "timestamp-gaps.csv", count: 5100, gaps: [{ sequence: 1000, seconds: 30 }, { sequence: 5000, seconds: 60 }], firstPageGaps: 2 },
  { name: "fracking_telemetry_3hr.csv", count: 10740, gaps: [{ sequence: 7200, seconds: 60 }], firstPageGaps: 0 },
]) {
  test(`shows missing timestamp intervals in ${fixture.name} without changing sample sequence navigation`, async ({ page, request, context }, testInfo) => {
    test.setTimeout(120_000);
    expect((await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } })).ok()).toBe(true);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (/\[ECharts\].*(disposed|Unknown series|DOM width or height)/i.test(message.text())) errors.push(message.text());
    });
    const rows = Array.from({ length: fixture.count }, (_, sequence) => {
      const seconds = sequence + fixture.gaps.reduce((sum, gap) => sum + (sequence >= gap.sequence ? gap.seconds : 0), 0);
      const pressure = fixture.firstPageGaps === 0 && sequence === 7199 ? 7976.3
        : fixture.firstPageGaps === 0 && sequence === 7200 ? 7937.3 : 1000 + sequence % 20;
      return `${new Date(Date.UTC(2026, 10, 22, 8, 0, seconds)).toISOString()},${pressure},${50 + sequence % 10}`;
    });
    if (fixture.firstPageGaps === 0) {
      expect(rows[7199]).toMatch(/^2026-11-22T09:59:59\.000Z,7976.3,/);
      expect(rows[7200]).toMatch(/^2026-11-22T10:01:00\.000Z,7937.3,/);
    }
    await page.goto("/");
    await page.locator('input[type="file"]').first().setInputFiles({
      name: fixture.name, mimeType: "text/csv", buffer: Buffer.from(["Timestamp,Pressure_psi,Rate_bpm", ...rows].join("\n")),
    });
    const chooser = page.getByRole("dialog", { name: "Choose a project" });
    await chooser.getByRole("textbox", { name: "New project name" }).fill("Timestamp gap chart");
    await chooser.getByRole("button", { name: "Create project" }).click();
    const wizard = page.getByRole("dialog", { name: new RegExp(fixture.name.replaceAll(".", "\\.")) });
    const timestamp = wizard.getByRole("combobox", { name: "Timestamp column", exact: true });
    if (await timestamp.isVisible()) await wizard.getByRole("button", { name: "Continue", exact: true }).click();
    await wizard.getByRole("checkbox", { name: "Pressure_psi", exact: true }).check();
    await wizard.getByRole("checkbox", { name: "Rate_bpm", exact: true }).check();
    await wizard.getByRole("button", { name: "Configure breakpoints", exact: true }).click();
    await wizard.getByRole("button", { name: "Continue", exact: true }).click();
    await wizard.getByRole("button", { name: /^Debug/ }).click();
    await expect(page.getByText("Current sample: 0")).toBeVisible();
    const plot = page.locator('[data-chart-plot="true"]');
    const chartData = (measure = false) => plot.evaluate(async (element, measureUpdates) => {
      const path = performance.getEntriesByType("resource").map(entry => entry.name).find(name => name.includes("/echarts-for-react.js"));
      if (!path) throw new Error("Loaded chart module not found");
      const module: typeof import("echarts-for-react") = await import(path);
      const chartElement = element.querySelector<HTMLElement>(".echarts-for-react");
      if (!chartElement) throw new Error("Chart element not found");
      const wrapper = new module.default({ option: {} });
      wrapper.ele = chartElement;
      const chart = wrapper.getEchartsInstance();
      if (!chart || chart.isDisposed()) throw new Error("Chart is not ready");
      const pixel = (sequence: number) => chart.convertToPixel({ xAxisIndex: 0 }, sequence) as number;
      const updateMilliseconds: number[] = [];
      if (measureUpdates) {
        const series = chart.getOption().series;
        for (let iteration = 0; iteration < 5; iteration++) {
          await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
          const start = performance.now();
          chart.setOption({ series }, { lazyUpdate: false });
          updateMilliseconds.push(performance.now() - start);
        }
      }
      return {
        updateMilliseconds,
        axes: chart.getOption().xAxis as Array<{ type: string; name: string; min: number; max: number }>,
        series: chart.getOption().series as Array<{ data: Array<[number, number | null]>; markArea?: { data: Array<Array<{ xAxis: number }>> } }>,
        gapSpacingRatio: (pixel(7200) - pixel(7199)) / (pixel(7199) - pixel(7198)),
        gapLabels: chart.getZr().storage.getDisplayList().filter(item =>
          item.type === "tspan" && String(item.style.text).startsWith("Recording gap:") && !item.ignore && !item.invisible,
        ).length,
      };
    }, measure);
    const cdp = fixture.firstPageGaps === 0 ? await context.newCDPSession(page) : null;
    const measurements: Array<{ phase: string; heapBytes: number; updateMilliseconds: number[] }> = [];
    const measureChart = async (phase: string) => {
      if (!cdp) return;
      const state = await chartData(true);
      await cdp.send("HeapProfiler.collectGarbage");
      const metrics = await cdp.send("Performance.getMetrics");
      const heap = metrics.metrics.find(metric => metric.name === "JSHeapUsedSize");
      if (!heap) throw new Error("JavaScript heap measurement is unavailable");
      measurements.push({ phase, heapBytes: heap.value, updateMilliseconds: state.updateMilliseconds });
    };
    if (cdp) await cdp.send("Performance.enable");
    await expect.poll(async () => (await chartData()).series[0]?.markArea?.data?.length ?? 0).toBe(fixture.firstPageGaps);
    await expect.poll(async () => (await chartData()).gapLabels).toBe(fixture.firstPageGaps);
    expect((await chartData()).axes[0]).toMatchObject({ type: "value", name: "Sequence", min: 0, max: 4999 });
    if (fixture.firstPageGaps > 0) expect((await chartData()).series[0].data).toContainEqual([999.5, null]);
    await page.screenshot({ path: testInfo.outputPath("first-page.png") });
    await page.getByRole("button", { name: "Layout: Overlay" }).click();
    await expect.poll(async () => (await chartData()).series[1]?.markArea?.data?.length ?? 0).toBe(fixture.firstPageGaps);
    await measureChart("continuous-page-stacked");
    await page.getByRole("group", { name: "Chart page navigation" }).getByRole("button", { name: "Next" }).click();
    await expect(page.getByText("1 recording discontinuity on this page", { exact: false })).toBeVisible();
    await expect.poll(async () => (await chartData()).series[0]?.markArea?.data?.length).toBe(1);
    await expect.poll(async () => (await chartData()).gapLabels).toBe(2);
    if (fixture.firstPageGaps > 0) {
      expect((await chartData()).series[0].markArea?.data[0][0].xAxis).toBe(5000);
    } else {
      await measureChart("gap-page-stacked");
      const state = await chartData();
      expect(state.series[0].data).toContainEqual([7199, 7976.3]);
      expect(state.series[0].data).toContainEqual([7199.5, null]);
      expect(state.series[0].data).toContainEqual([7200, 7937.3]);
      expect(state.series[0].markArea?.data[0]).toMatchObject([{ xAxis: 7199.25 }, { xAxis: 7199.75 }]);
      expect(state.gapSpacingRatio).toBeCloseTo(1, 5);
      await expect(page.getByText("Current sample: 0")).toBeVisible();
      await page.getByRole("button", { name: "Inspect discontinuity between samples 7199 and 7200", exact: true }).click();
      await expect(page.getByText("Current sample: 0")).toBeVisible();
      const evidence = page.getByRole("alert").filter({ hasText: "Recording gap: 1m 1s elapsed" });
      await expect(evidence).toContainText("Recording gap: 1m 1s elapsed");
      await expect(evidence).toContainText("2026-11-22T09:59:59.000Z");
      await expect(evidence).toContainText("2026-11-22T10:01:00.000Z");
      await expect(evidence).toContainText("Estimated excess interval: 1m");
      await page.screenshot({ path: testInfo.outputPath("gap-evidence-stacked.png") });
      await page.getByRole("button", { name: "Go to next sample", exact: true }).click();
      await expect(page.getByText("Current sample: 7,200")).toBeVisible();
      await page.getByRole("button", { name: "Step backward", exact: true }).click();
      await expect(page.getByText("Current sample: 7,199")).toBeVisible();
      await page.getByRole("button", { name: "Step forward", exact: true }).click();
      await expect(page.getByText("Current sample: 7,200")).toBeVisible();
      await page.getByRole("button", { name: "Layout: By unit" }).click();
      await expect.poll(async () => (await chartData()).gapLabels).toBe(1);
      expect((await chartData()).series[0].data).toContainEqual([7199.5, null]);
      expect((await chartData()).gapSpacingRatio).toBeCloseTo(1, 5);
      await page.screenshot({ path: testInfo.outputPath("gap-overlay.png") });
      await measureChart("gap-page-overlay-after-navigation");
      const report = { sampleCount: fixture.count, samplesPerPage: 5000, channels: 2, measurements };
      console.info("Recording discontinuity measurements:", JSON.stringify(report));
      await testInfo.attach("recording-discontinuity-measurements", { body: JSON.stringify(report), contentType: "application/json" });
    }
    await cdp?.detach();
    expect(errors).toEqual([]);
  });
}
