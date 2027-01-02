import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page, request }, testInfo) => {
  const opened = await request.get("/api/projects/open");
  expect(opened.ok()).toBe(true);
  for (const project of await opened.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
  expect((await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } })).ok()).toBe(true);
  await page.addInitScript(() => localStorage.setItem("metricbreak-engineering-domain", "frac"));
  await page.goto("/");
});

function treatment(name: string, preamble = "") {
  return {
    name: `${name}.csv`, mimeType: "text/csv",
    buffer: Buffer.from(preamble + "Timestamp,Pressure,Rate\n2026-12-20T11:00:00Z,100,10\n2026-12-20T11:00:01Z,200,11\n2026-12-20T11:00:02Z,300,12\n"),
  };
}

async function quickOpen(page: Page, file: ReturnType<typeof treatment>) {
  await page.locator('[data-quick-open] input[type="file"]').first().setInputFiles(file);
}

test("opens and replaces untouched treatments without setup or well creation, then saves independently", async ({ page, request }) => {
  const name = `Quick-open-${Date.now()}`;
  // Capture the count rather than assuming the shared test API has no other standalone investigations.
  const before = await (await request.get("/api/investigations")).json();
  const wellsBefore = await (await request.get("/api/recordings/well-destinations")).json();
  await quickOpen(page, treatment(name));
  await expect(page.getByText("Unsaved investigation", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Current sample: 0", { exact: false })).toBeVisible();
  expect(await (await request.get("/api/projects/open")).json()).toEqual([]);
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await quickOpen(page, treatment(`${name}-next`, `Well_Name,${name} well\n\n`));
  await expect(page.getByText("Unsaved investigation", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(`Detected well: ${name} well.`, { exact: false })).toBeVisible();
  expect(await (await request.get("/api/projects/open")).json()).toEqual([]);
  expect((await (await request.get("/api/investigations")).json()).investigations).toHaveLength(before.investigations.length);
  expect(await (await request.get("/api/recordings/well-destinations")).json()).toEqual(wellsBefore);
  await page.getByRole("button", { name: "Review well assignment" }).click();
  await expect(page.getByRole("heading", { name: "Unassigned recordings" })).toBeVisible();
  await expect(page.getByRole("button", { name: `Assign ${name}-next to well`, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Return to replay" }).click();
  await page.getByRole("button", { name: "Save as investigation", exact: true }).click();
  const save = page.getByRole("dialog", { name: "Save as investigation" });
  await expect(save.getByRole("combobox", { name: "Well" })).toContainText("No well");
  await save.getByRole("textbox", { name: "Investigation name" }).fill(`${name} audit`);
  await save.getByRole("button", { name: "Save as investigation", exact: true }).click();
  await expect(page.getByText(`Saved investigation ${name} audit.`)).toBeVisible();
  expect(await (await request.get("/api/projects/open")).json()).toEqual([]);
});

test("the single-treatment sample does not create a well and captured evidence protects the draft", async ({ page, request }) => {
  await page.getByRole("button", { name: "Try the sample", exact: true }).click();
  await expect(page.getByText("Unsaved investigation", { exact: true })).toBeVisible();
  expect(await (await request.get("/api/projects/open")).json()).toEqual([]);
  const mode = page.getByRole("group", { name: "Treatment workspace mode" });
  await expect(mode.getByRole("button", { name: "Inspect", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Find next hit", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Step through", exact: true }).click();
  await expect(mode.getByRole("button", { name: "Debug", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Find next hit", exact: true }).click();
  await expect(page.getByRole("button", { name: "Bookmark hit", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Bookmark hit", exact: true }).click();
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await quickOpen(page, treatment(`Replacement-${Date.now()}`));
  const guard = page.getByRole("dialog", { name: "Save investigation before leaving this treatment?" });
  await expect(guard).toBeVisible();
  await guard.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Treatments", exact: true }).click();
  await expect(page.getByText("Unsaved investigation", { exact: true })).toBeVisible();
  expect(await (await request.get("/api/projects/open")).json()).toEqual([]);
});

test("quick-open from an active well suggests a match without attaching the recording", async ({ page, request }) => {
  const wellName = `Quick matching well ${Date.now()}`;
  const response = await request.post("/api/projects", { data: { projectName: wellName } });
  expect(response.ok()).toBe(true);
  const well = await response.json() as { projectId: string; rootPath: string };
  expect((await request.post(`/api/projects/${well.projectId}/activate`)).ok()).toBe(true);
  await page.reload();
  await expect(page.getByRole("button", { name: new RegExp(`^Well - ${wellName}`) })).toBeVisible();
  const name = `Detached-${Date.now()}`;
  await quickOpen(page, treatment(name, `Well_Name,${wellName}\n\n`));
  await expect(page.getByText(`Matching well: ${wellName}. Treatment remains unassigned.`)).toBeVisible();
  await expect(page.getByText("Unsaved investigation", { exact: true })).toBeVisible();
  expect(await (await request.get("/api/projects/open")).json()).toEqual([]);
  await page.getByRole("button", { name: "Review well assignment" }).click();
  await expect(page.getByRole("button", { name: `Assign ${name} to well`, exact: true })).toBeVisible();
  expect((await request.post("/api/projects/open", { data: { rootPath: well.rootPath } })).ok()).toBe(true);
  expect((await (await request.get(`/api/projects/${well.projectId}/recordings`)).json()).recordings).toHaveLength(0);
});

test("switching Inspect and Debug preserves the chart viewport, cursor, and selected channels", async ({ page }) => {
  const name = `Modes-${Date.now()}`;
  const rows = Array.from({ length: 240 }, (_, i) => `${new Date(Date.UTC(2026, 11, 20, 11, 0, i)).toISOString()},${100 + i},${10 + i % 20}`).join("\n");
  const file = { name: `${name}.csv`, mimeType: "text/csv", buffer: Buffer.from("Timestamp,Pressure,Rate\n" + rows) };
  await quickOpen(page, file);
  const mode = page.getByRole("group", { name: "Treatment workspace mode" });
  const inspect = mode.getByRole("button", { name: "Inspect", exact: true });
  const debug = mode.getByRole("button", { name: "Debug", exact: true });
  await expect(inspect).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Layout: By unit" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Breakpoints", exact: true })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Pressure", exact: true })).toBeChecked();

  const slider = page.getByRole("slider", { name: "Treatment position" });
  await slider.focus();
  await slider.press("End");
  await expect(page.getByText(/^Current sample: 239(?: · |$)/)).toBeVisible();
  const plot = page.locator('[data-chart-plot="true"]').first();
  await expect(plot.locator("canvas").first()).toBeVisible();
  const readZoom = () => plot.evaluate(async (element) => {
    const path = performance.getEntriesByType("resource").map(entry => entry.name)
      .find(name => name.includes("/echarts-for-react.js"));
    if (!path) throw new Error("Loaded chart module not found");
    const module: typeof import("echarts-for-react") = await import(path);
    const chartElement = element.querySelector<HTMLElement>(".echarts-for-react");
    if (!chartElement) throw new Error("Chart element not found");
    const wrapper = new module.default({ option: {} });
    wrapper.ele = chartElement;
    const chart = wrapper.getEchartsInstance();
    const option = chart.getOption();
    return { zoom: (option.dataZoom as { start: number; end: number }[]).map(({ start, end }) => ({ start, end })),
      axes: (option.yAxis as { min?: number; max?: number }[]).map(({ min, max }) => ({ min, max })) };
  });
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect.poll(async () => { const state = await readZoom(); return state.zoom[0].end - state.zoom[0].start; }).toBeLessThan(100);
  const before = await readZoom();
  await debug.click();
  await expect(page.getByRole("button", { name: "Step backward", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Breakpoints", exact: true })).toBeVisible();
  await expect(page.getByText(/^Current sample: 239(?: · |$)/)).toBeVisible();
  await expect.poll(readZoom).toEqual(before);
  await inspect.click();
  await expect(page.getByRole("button", { name: "Step backward", exact: true })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Pressure", exact: true })).toBeChecked();
  await expect(page.getByRole("button", { name: "Layout: By unit" })).toBeVisible();
  await expect.poll(readZoom).toEqual(before);
});
