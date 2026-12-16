import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

const anomalyCsv = fileURLToPath(new URL("../../../samples/synthetic_frac_job_log_3hr_anomalies.csv", import.meta.url));

test.beforeEach(async ({ request }, testInfo) => {
  const openProjects = await request.get("/api/projects/open");
  expect(openProjects.ok()).toBe(true);
  for (const project of await openProjects.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
  const response = await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } });
  expect(response.ok()).toBe(true);
});

test("preserves discovery context, promotes a finding, and reopens executable evidence", async ({ page }) => {
  test.setTimeout(120_000);
  let scanRequests = 0;
  const chartErrors: string[] = [];
  page.on("console", message => {
    if (/\[ECharts\].*(disposed|Unknown series|DOM width or height)/i.test(message.text())) chartErrors.push(message.text());
  });
  page.on("pageerror", error => chartErrors.push(error.message));
  page.on("request", request => { if (request.url().endsWith("/anomaly-scan")) scanRequests++; });
  await page.goto("/");
  await page.locator('input[type="file"]').first().setInputFiles(anomalyCsv);

  const projectDialog = page.getByRole("dialog", { name: "Choose a project" });
  await projectDialog.getByRole("textbox", { name: "New project name" }).fill("Anomaly scan project");
  await projectDialog.getByRole("button", { name: "Create project" }).press("Enter");
  const wizard = page.getByRole("dialog", { name: /synthetic_frac_job_log_3hr_anomalies\.csv/ });
  await wizard.getByRole("checkbox", { name: "Treating_Pressure_psi" }).check();
  await wizard.getByRole("button", { name: "Configure breakpoints" }).click();
  await wizard.getByRole("button", { name: "Continue" }).click();
  await wizard.getByRole("button", { name: /^Debug/ }).click();

  await expect(page.getByText("Current sample: 0")).toBeVisible();
  await page.getByRole("button", { name: "Collapse inspector" }).click();
  await page.getByRole("button", { name: "Scan for anomalies", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Anomalies" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "Find anomalies" })).toBeEnabled({ timeout: 90_000 });
  await expect(page.getByRole("list", { name: "Anomaly episodes" })).toBeVisible({ timeout: 90_000 });
  const firstEpisode = page.getByRole("list", { name: "Anomaly episodes" }).locator(":scope > li").first();
  await firstEpisode.getByRole("button", { name: /Expand episode at sample/ }).click();
  await expect(firstEpisode.getByRole("list", { name: "Episode findings" })).toBeVisible();
  await firstEpisode.getByRole("button", { name: /Collapse episode at sample/ }).click();
  await expect(firstEpisode.getByRole("list", { name: "Episode findings" })).toHaveCount(0);
  await page.getByRole("button", { name: "Individual findings" }).click();
  await expect(page.getByRole("list", { name: "Findings" })).toBeVisible({ timeout: 90_000 });
  await page.getByRole("combobox", { name: "Finding type" }).click();
  await page.getByRole("option", { name: "Sudden change" }).click();
  await expect(page.getByRole("list", { name: "Findings" })).toBeVisible({ timeout: 90_000 });
  await page.getByRole("combobox", { name: "Channel" }).fill("Scale_Inhibitor_Concentration_gpt");
  await page.getByRole("option", { name: "Scale_Inhibitor_Concentration_gpt" }).click();
  await expect(page.getByRole("list", { name: "Findings" })).toBeVisible({ timeout: 90_000 });

  const finding = page.getByText(
    "Scale_Inhibitor_Concentration_gpt: persistent Upward change from 0 to 0.15.",
    { exact: true },
  ).locator("xpath=ancestor::li[1]");
  await expect(finding).toContainText("Scale_Inhibitor_Concentration_gpt · Sudden change");
  await finding.getByText("Details", { exact: true }).click();
  await finding.getByText("Technical details (JSON)", { exact: true }).click();
  await expect(finding).toContainText('"transitionSequence": 300');
  await expect(finding).toContainText('"confirmationSequence": 319');
  await expect(page.getByText("Current sample: 0")).toBeVisible();
  const scansBeforeNavigation = scanRequests;
  const chartViewport = () => page.locator('[data-chart-plot="true"]').evaluate(async element => {
    const path = performance.getEntriesByType("resource").map(entry => entry.name)
      .find(name => name.includes("/echarts-for-react.js"));
    if (!path) throw new Error("Loaded chart module not found");
    const module: typeof import("echarts-for-react") = await import(path);
    const chartElement = element.querySelector<HTMLElement>(".echarts-for-react");
    if (!chartElement) throw new Error("Chart element not found");
    const wrapper = new module.default({ option: {} });
    wrapper.ele = chartElement;
    const option = wrapper.getEchartsInstance().getOption();
    const axis = (option.xAxis as { min: number; max: number }[])[0];
    const zoom = (option.dataZoom as { start: number; end: number }[])[0];
    const min = axis.min + (axis.max - axis.min) * zoom.start / 100;
    const max = axis.min + (axis.max - axis.min) * zoom.end / 100;
    return { min, max, width: max - min };
  });
  const fullViewport = await chartViewport();
  await page.getByRole("button", { name: "Collapse inspector", exact: true }).click();
  await expect(finding).not.toBeVisible();
  await page.getByRole("button", { name: "Expand inspector", exact: true }).click();
  await expect(finding).toContainText('"confirmationSequence": 319');
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await page.getByRole("button", { name: "Recordings", exact: true }).click();
  await expect(finding).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Finding type" })).toContainText("Sudden change");
  await expect(page.getByRole("combobox", { name: "Channel", exact: true })).toHaveValue("Scale_Inhibitor_Concentration_gpt");
  expect(scanRequests).toBe(scansBeforeNavigation);
  await finding.getByRole("button", { name: "Create breakpoint" }).click();
  const editor = page.getByRole("dialog", { name: "Add Breakpoint" });
  await expect(editor).toContainText("Review before saving");
  await expect(editor.getByRole("spinbutton", { name: "Threshold", exact: true })).toHaveValue("0.075");
  await editor.getByRole("spinbutton", { name: "Threshold", exact: true }).fill("0.1");
  await expect(page.getByText("Current sample: 0")).toBeVisible();
  const createdResponse = page.waitForResponse(response => response.request().method() === "POST" && /\/breakpoints$/.test(response.url()));
  await editor.getByRole("button", { name: "Create Breakpoint", exact: true }).click();
  const created = await createdResponse;
  expect(created.ok()).toBe(true);
  const breakpoint = await created.json() as { breakpointId: string; threshold: number };
  expect(breakpoint.threshold).toBe(0.1);
  await expect(editor).toHaveCount(0);
  await expect(finding).toBeVisible();
  await expect(page.getByText("Current sample: 0")).toBeVisible();
  const sessionPath = new URL(created.url()).pathname.replace(/\/breakpoints$/, "");
  const next = await page.request.post(`${sessionPath}/breakpoints/${breakpoint.breakpointId}/run`, { data: { direction: "Forward" } });
  expect(next.ok()).toBe(true);
  const nextResult = await next.json() as { hitBreakpoint: boolean; session: { currentSample: { sequence: number } } };
  expect(nextResult.hitBreakpoint).toBe(true);
  expect(nextResult.session.currentSample.sequence).toBe(307);
  await finding.getByText("Scale_Inhibitor_Concentration_gpt: persistent Upward change from 0 to 0.15.", { exact: true }).click();
  await expect(page.getByText("Current sample: 300")).toBeVisible();
  await expect.poll(async () => (await chartViewport()).width).toBeLessThan(fullViewport.width / 2);
  const focusedViewport = await chartViewport();
  expect(focusedViewport.min).toBeLessThan(300);
  expect(focusedViewport.max).toBeGreaterThan(319);
  await page.getByRole("button", { name: "Reset zoom", exact: true }).click();
  await expect.poll(async () => (await chartViewport()).width).toBeCloseTo(fullViewport.width, 0);
  await finding.getByRole("button", { name: "Go to event location 300" }).click();
  await expect.poll(async () => (await chartViewport()).width).toBeCloseTo(focusedViewport.width, 0);
  await page.getByRole("tab", { name: "Channels", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Scale_Inhibitor_Concentration_gpt", exact: true })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Treating_Pressure_psi", exact: true })).toBeChecked();
  await page.getByRole("tab", { name: "Anomalies", exact: true }).click();
  await expect(finding).toBeVisible();
  expect(scanRequests).toBe(scansBeforeNavigation);
  await expect(page.getByRole("button", { name: "Sample actions", exact: true })).toHaveCount(0);
  const sampleLabel = page.getByText("Current sample: 300");
  await sampleLabel.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Bookmark this sample", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await finding.getByRole("button", { name: "Bookmark anomaly" }).click();
  const bookmarkEditor = page.getByRole("dialog", { name: "Bookmark anomaly" });
  await expect(bookmarkEditor.getByText(/Sample 300/)).toBeVisible();
  await bookmarkEditor.getByRole("button", { name: "Cancel" }).click();
  await finding.getByRole("button", { name: "Bookmark anomaly" }).click();
  await bookmarkEditor.getByRole("textbox", { name: "Annotation" }).fill("Reviewed the recorded change.");
  await bookmarkEditor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(sampleLabel).toBeVisible();
  expect(scanRequests).toBe(scansBeforeNavigation);
  await expect(page.getByText(/1 bookmark/)).toBeVisible();
  await page.getByRole("button", { name: "Save investigation", exact: true }).click();
  const save = page.getByRole("dialog", { name: "Save investigation", exact: true });
  await save.getByRole("button", { name: "Save investigation", exact: true }).click();
  await expect(save).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Current sample: 300")).toBeVisible();
  await expect(page.getByText(/1 bookmark/)).toBeVisible();
  await page.getByRole("tab", { name: "Breakpoints", exact: true }).click();
  await expect(page.getByRole("switch", { name: /Toggle Scale_Inhibitor_Concentration_gpt/ })).toBeVisible();
  await page.getByRole("button", { name: "Find next hit", exact: true }).click();
  await expect(page.getByText("Current sample: 307")).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "Breakpoint hit at sample 307" })).toBeVisible();
  await page.getByRole("button", { name: "What changed before this hit?", exact: true }).click();
  await expect(page.getByRole("button", { name: "Previous sample", exact: true })).toBeVisible();
  expect(chartErrors).toEqual([]);
});
