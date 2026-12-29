import { openAdvancedSample } from "../e2e/helpers/advancedSample.mjs";
import { expect, test } from "@playwright/test";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../../../", import.meta.url));
const screenshotDirectory = join(repository, "docs", "screenshots");
const readmePath = join(repository, "README.md");
const pumpCsv = fileURLToPath(new URL("../public/samples/pump-trip.csv", import.meta.url));
const anomalyCsv = fileURLToPath(new URL("../../../tests/fixtures/recordings/anomaly-regression.csv", import.meta.url));
const startMarker = "<!-- metricbreak-screenshots:start -->";
const endMarker = "<!-- metricbreak-screenshots:end -->";

const captures = [
  ["well-treatment-matrix.png", "Well Treatment Matrix", "Scan a well’s archived treatments, review matching QA/QC rules and open the recorded evidence.", "MetricBreak Well Treatment Matrix showing QA/QC results for the four synthetic Stage Forensics treatments"],
  ["replay-debugger.png", "Replay debugger", "Stop at the first matching sample and inspect synchronized channels.", "MetricBreak replay debugger paused at a low slurry-rate breakpoint in the synthetic pump-trip recording"],
  ["anomaly-detection.png", "Anomaly discovery", "Scan a recording, inspect grouped findings and navigate to recorded evidence.", "MetricBreak anomaly inspector showing detected episodes in synthetic fracturing telemetry"],
  ["breakpoint-editor.png", "Stateful breakpoints", "Configure numeric conditions, rate of change, hold durations and frozen signals.", "MetricBreak breakpoint editor showing a rate-of-change condition"],
  ["triage.png", "Manual file triage", "Screen a small selection of CSV treatments against data-quality rules.", "MetricBreak manual triage cards showing treatments with and without matching data-quality rules"],
  ["well-investigation-tree.png", "Well and treatment hierarchy", "Browse treatments, channels, events, treatment stages and saved investigations within the active well.", "MetricBreak Stage Forensics well tree with a completed treatment investigation and its bookmark evidence"],
  ["investigation-workspace.png", "Investigation workspace", "Save the replay position and bookmark context for later review.", "MetricBreak saved investigation and bookmark evidence"],
  ["investigation-report.png", "Engineering investigation report", "Share the saved evidence, chart context, notes and source identity as offline HTML or a printed PDF.", "MetricBreak generated investigation report using the synthetic pump-trip recording"],
];

function readmeGallery() {
  const [hero, ...details] = captures;
  const image = ([name, , , alt]) => `![${alt}](docs/screenshots/${name})`;
  return [
    startMarker,
    "## See MetricBreak in action",
    "",
    image(hero),
    "",
    hero[2],
    "",
    "All screenshots use bundled or generated synthetic data.",
    "",
    ...details.flatMap((entry) => [
      `<details><summary><strong>${entry[1]}</strong> — ${entry[2]}</summary>`,
      "",
      image(entry),
      "",
      "</details>",
      "",
    ]),
    endMarker,
  ].join("\n");
}

async function capture(page, path) {
  await page.mouse.move(2, 2); // no hover tooltip over a chart or menu
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await page.screenshot({ path, animations: "disabled", caret: "hide", fullPage: false });
}

async function ensurePlot(page) {
  const plot = page.locator('[data-chart-plot="true"]').first();
  await expect(plot).toBeVisible();
  await expect(plot.locator("canvas, svg").first()).toBeVisible();
}

async function setIsolatedProjectFolder(request, testInfo, folder = "workspace") {
  const opened = await request.get("/api/projects/open");
  expect(opened.ok()).toBe(true);
  for (const project of await opened.json()) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
  expect((await request.put("/api/projects/location", {
    data: { folder: testInfo.outputPath(folder) },
  })).ok()).toBe(true);
}

async function createSampleProject(page) {
  // The regular E2E configuration defaults to the neutral terminology.
  // The public gallery must show the shipping hydraulic-fracturing UI.
  await page.addInitScript(() => localStorage.setItem("metricbreak-engineering-domain", "frac"));
  await page.goto("/");
  const saved = page.waitForResponse(response =>
    response.request().method() === "POST" &&
    /\/sessions\/[^/]+\/export$/.test(new URL(response.url()).pathname));
  await page.getByRole("button", { name: "Try the sample" }).first().click();
  expect((await saved).ok()).toBe(true);
  await expect(page.getByText("Current sample: 0")).toBeVisible({
    timeout: 30_000,
  });
}

function variant(name, rows, header) {
  return { name, mimeType: "text/csv", buffer: Buffer.from([header, ...rows].join("\n") + "\n") };
}

async function expandIfCollapsed(control) {
  await expect(control).toBeVisible();
  if (await control.getAttribute("aria-expanded") === "false") await control.click();
  await expect(control).toHaveAttribute("aria-expanded", "true");
}

async function captureWellViews(browser, baseURL, request, testInfo, file) {
  // The pump-trip screenshots have already been staged. Use a fresh browser
  // context and project folder so no active investigation or saved UI state
  // can interfere with creation of the multi-treatment sample well.
  await setIsolatedProjectFolder(request, testInfo, "well-workspace");
  const wellContext = await browser.newContext({
    baseURL,
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    colorScheme: "dark",
    reducedMotion: "reduce",
    locale: "en-US",
    timezoneId: "UTC",
  });
  try {
    const wellPage = await wellContext.newPage();
    await wellPage.addInitScript(() => localStorage.setItem("metricbreak-engineering-domain", "frac"));
    await wellPage.goto("/");
    await openAdvancedSample(wellPage, "stage-forensics");
    await expect(wellPage.getByText("Current sample: 0")).toBeVisible({ timeout: 120_000 });
    await expect(wellPage.getByRole("button", { name: /^Well - Stage Forensics/ })).toBeVisible();

    await wellPage.getByRole("button", { name: "Stage investigations", exact: true }).click();
    const tree = wellPage.getByRole("region", { name: "Stage Forensics", exact: true });
    await expandIfCollapsed(tree.getByRole("button", { name: /^(Expand|Collapse) treatment stage-14-process(?:\.csv)?$/ }));
    await expect(tree.getByRole("button", { name: "Channels", exact: true }).first()).toBeVisible();
    await expect(tree.getByRole("button", { name: "Events", exact: true }).first()).toBeVisible();
    await expect(tree.getByRole("button", { name: "Treatment stages", exact: true }).first()).toBeVisible();
    const completed = tree.getByRole("button", { name: "Stage 14 — Completed example", exact: true }).locator("xpath=ancestor::li[1]");
    await expandIfCollapsed(completed.getByRole("button", { name: /^(Expand|Collapse) investigation$/ }));
    await completed.getByRole("button", { name: "Bookmarks", exact: true }).click();
    const bookmarks = wellPage.getByRole("heading", { name: "Bookmarks · Stage 14 — Completed example", exact: true });
    await expect(bookmarks).toBeVisible();
    await expect(bookmarks.locator("..").getByRole("listitem")).toHaveCount(5);
    await capture(wellPage, file("well-investigation-tree.png"));

    await wellPage.getByRole("button", { name: "Well Triage", exact: true }).click();
    await wellPage.getByRole("tab", { name: "Well QA/QC", exact: true }).click();
    await expect(wellPage.getByRole("heading", { name: "Well Treatment Matrix" })).toBeVisible();
    await expect(wellPage.getByText("4 treatments", { exact: true })).toBeVisible();
    await wellPage.getByRole("button", { name: "Scan well", exact: true }).click();
    await expect(wellPage.getByText("4/4 processed", { exact: true })).toBeVisible({ timeout: 90_000 });
    await expect(wellPage.getByRole("button", { name: "Scan well", exact: true })).toBeEnabled();
    const matrix = wellPage.getByRole("table", { name: "Well treatment QA/QC results" });
    await expect(matrix.getByRole("row")).toHaveCount(5);
    const flagged = matrix.getByRole("row").filter({ has: wellPage.getByRole("button", { name: /^stage-16-gaps(?:\.csv)?$/ }) });
    const reference = matrix.getByRole("row").filter({ has: wellPage.getByRole("button", { name: /^stage-13-reference(?:\.csv)?$/ }) });
    await expect(flagged.getByText("Review", { exact: true })).toBeVisible();
    await expect(reference.getByText("No findings", { exact: true })).toBeVisible();
    await capture(wellPage, file("well-treatment-matrix.png"));
  } finally {
    await wellContext.close();
  }
}

test("capture the documentation gallery from the real application", async ({ page, request, context, browser, baseURL }, testInfo) => {
  test.setTimeout(480_000);

  // Capture in a temporary results folder first. A failed workflow must not
  // insert broken images into the public README or overwrite a good gallery.
  const staging = testInfo.outputPath("gallery");
  await mkdir(staging, { recursive: true });
  const originalReadme = await readFile(readmePath, "utf8");
  expect(originalReadme.split(startMarker).length).toBe(2);
  expect(originalReadme.split(endMarker).length).toBe(2);
  const file = name => join(staging, name);

  await setIsolatedProjectFolder(request, testInfo);
  await createSampleProject(page);
  await page.getByRole("button", { name: "Find next hit", exact: true }).click();
  await expect(page.getByText("Current sample: 92")).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("tab", { name: "Breakpoints", exact: true }).click();
  await expect(page.getByRole("switch", { name: /Toggle Slurry rate/ })).toBeChecked();
  await ensurePlot(page);
  await capture(page, file("replay-debugger.png"));

  // Show the real editor, but cancel without changing the pump-trip breakpoint.
  await page.getByRole("button", { name: "Add breakpoint", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Add Breakpoint" });
  await editor.getByRole("combobox").nth(1).click();
  await page.getByRole("option", { name: /Treating pressure/ }).click();
  await editor.getByRole("combobox", { name: "Condition Mode" }).click();
  await page.getByRole("option", { name: "Rate of Change (Δ/s)", exact: true }).click();
  await editor.getByRole("spinbutton", { name: "Lookback Samples" }).fill("3");
  await editor.getByRole("spinbutton", { name: "Min Hold (sec)" }).fill("2");
  await editor.getByRole("combobox").last().click();
  await page.getByRole("option", { name: "<", exact: true }).click();
  await editor.getByRole("spinbutton", { name: "Threshold (Δ/s)" }).fill("-100");
  await expect(editor.getByRole("button", { name: "Create Breakpoint" })).toBeEnabled();
  await capture(page, file("breakpoint-editor.png"));
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(editor).toHaveCount(0);

  await page.getByRole("button", { name: "Bookmark hit", exact: true }).click();
  await expect(page.getByText(/1 bookmark/).first()).toBeVisible();
    await page.getByRole("alert")
        .filter({ hasText: "Step 4 of 4. Save the investigation" })
        .getByRole("button", {
            name: "Save investigation",
            exact: true
        })
        .click();
  const save = page.getByRole("dialog", { name: "Save investigation" });
  await save.getByRole("textbox", { name: "Investigation name" }).fill("Pump trip investigation");
  await save.getByRole("textbox", { name: "Description (optional)" }).fill(
    "Synthetic demo: inspect the pump-trip event and the first slurry-rate reading below 50. Recorded chronology does not establish root cause.");
  const exported = page.waitForResponse(response =>
    response.request().method() === "POST" &&
    /\/sessions\/[^/]+\/export$/.test(new URL(response.url()).pathname));
  await save.getByRole("button", { name: "Save investigation", exact: true }).click();
  const savedResponse = await exported;
  expect(savedResponse.ok()).toBe(true);
  const { investigationId } = await savedResponse.json();
  const projectId = new URL(savedResponse.url()).searchParams.get("projectId");
  expect(investigationId).toBeTruthy();
  expect(projectId).toBeTruthy();
  await expect(save).toHaveCount(0);

  // Fetch the actual saved HTML report and display its offline content in a
  // separate browser page. No fabricated HTML and no customer data.
  const report = await request.get(`/api/investigations/${investigationId}/report.html?projectId=${projectId}`);
  expect(report.ok()).toBe(true);
  const reportPage = await context.newPage();
  try {
    await reportPage.setViewportSize({ width: 1280, height: 1440 });
    await reportPage.setContent(await report.text());
    await expect(reportPage.getByRole("heading", { name: "Pump trip investigation", exact: true })).toBeVisible();
    await expect(reportPage.locator("svg").first()).toBeVisible();
    await capture(reportPage, file("investigation-report.png"));
  } finally {
    await reportPage.close();
  }

  await page.getByRole("button", { name: "Stage investigations", exact: true }).click();
  const sampleProject = page.getByRole("region", { name: "Sample project", exact: true });
  await expandIfCollapsed(sampleProject.getByRole("button", { name: /^(Expand|Collapse) treatment / }).first());
  const row = sampleProject.getByRole("button", { name: /^Pump trip investigation/ }).locator("xpath=ancestor::li[1]");
  await expect(row).toBeVisible();
  await expandIfCollapsed(row.getByRole("button", { name: /^(Expand|Collapse) investigation$/ }));
  await row.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Bookmarks/ }).first()).toBeVisible();
  await capture(page, file("investigation-workspace.png"));

  // Import the anomaly example after preserving the prior
  // investigation. The API is still the isolated test backend.
  await page.getByRole("button", { name: "Treatments", exact: true }).click();
  await page.getByRole("button", { name: "Import CSV", exact: true }).click();
  const discard = page.getByRole("dialog", { name: "Save investigation before leaving this treatment?" });
  if (await discard.isVisible()) await discard.getByRole("button", { name: "Discard and continue", exact: true }).click();
  await page.locator('input[type="file"]').first().setInputFiles(anomalyCsv);
  const wizard = page.getByRole("dialog", { name: /anomaly-regression\.csv/ });
  const timestamp = wizard.getByRole("combobox", { name: "Timestamp column", exact: true });
  const pressure = wizard.getByRole("checkbox", { name: "Treating_Pressure_psi", exact: true });
  await expect(timestamp.or(pressure)).toBeVisible();
  if (await timestamp.isVisible()) await wizard.getByRole("button", { name: "Continue", exact: true }).click();
  await pressure.check();
  await wizard.getByRole("button", { name: "Configure breakpoints", exact: true }).click();
  await wizard.getByRole("button", { name: "Continue", exact: true }).click();
  await wizard.getByRole("button", { name: /^Debug/ }).click();
  await expect(page.getByText("Current sample: 0")).toBeVisible({
     timeout: 30_000,
  });
  await page.getByRole("tab", { name: "Anomalies", exact: true }).click();
  await page.getByRole("button", { name: "Find anomalies", exact: true }).click();
  const episodes = page.getByRole("list", { name: "Anomaly episodes" });
  await expect(episodes).toBeVisible({ timeout: 90_000 });
  await expect(episodes.locator(":scope > li").first()).toBeVisible();
  await ensurePlot(page);
  await capture(page, file("anomaly-detection.png"));

  // Create small variants of the bundled synthetic CSV in memory. Default
  // triage rules detect missing rows and duplicate timestamps. The source
  // file and any real recordings are left unchanged.
  const lines = (await readFile(pumpCsv, "utf8")).split(/\r?\n/);
  const end = lines.findIndex(line => line.trim() === "");
  const [header, ...rows] = lines.slice(0, end);
  expect(rows.length).toBe(181);
  const files = [
    variant("stage-01-complete.csv", rows, header),
    variant("stage-02-gap.csv", rows.filter((_, i) => i < 50 || i > 60), header),
    variant("stage-03-duplicate.csv", [...rows.slice(0, 75), rows[74], ...rows.slice(75)], header),
    variant("stage-04-complete.csv", rows.slice(0, 121), header),
  ];
  await page.getByRole("button", { name: "Well Triage", exact: true }).click();
  await page.getByRole("tab", { name: "Manual file triage", exact: true }).click();
  await page.locator('input[type="file"][multiple]').setInputFiles(files);
  await expect(page.getByRole("button", { name: "stage-02-gap.csv, matched", exact: true })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole("button", { name: "stage-03-duplicate.csv, matched", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "stage-01-complete.csv, no match", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "stage-04-complete.csv, no match", exact: true })).toBeVisible();
  await capture(page, file("triage.png"));

  // Refresh the well-focused views in the same staged gallery transaction.
  await page.close();
  await captureWellViews(browser, baseURL, request, testInfo, file);

  // Only replace the marked README block after all captures exist.
  const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  for (const [name] of captures) {
    const bytes = await readFile(file(name));
    expect(bytes.subarray(0, 8).equals(pngSignature)).toBe(true);
  }
  await mkdir(screenshotDirectory, { recursive: true });
  for (const [name] of captures) await copyFile(file(name), join(screenshotDirectory, name));

  const current = await readFile(readmePath, "utf8");
  const start = current.indexOf(startMarker);
  const endIndex = current.indexOf(endMarker);
  if (start < 0 || endIndex < start ||
      current.split(startMarker).length !== 2 || current.split(endMarker).length !== 2) {
    throw new Error("README screenshot markers are missing, duplicated or out of order.");
  }
  // Preserve all README changes outside the gallery, including edits made
  // while the capture was running.
  const gallery = readmeGallery();
  await writeFile(readmePath, current.slice(0, start) + gallery + current.slice(endIndex + endMarker.length), "utf8");
  console.info(`Captured ${captures.length} screenshots and refreshed the README gallery.`);
});
