import { expect, test } from "@playwright/test";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../../../", import.meta.url));
const screenshotDirectory = join(repository, "docs", "screenshots");
const readmePath = join(repository, "README.md");
const startMarker = "<!-- metricbreak-screenshots:start -->";
const endMarker = "<!-- metricbreak-screenshots:end -->";
const wellName = "MetricBreak Synthetic Falcon 61H";
const sampleFolder = join(repository, "samples", "well");
const captures = [
  ["well-treatment-matrix.png", "Well-wide QA/QC", "Scan archived treatments and navigate each matching rule to its recorded evidence.", "MetricBreak Well Treatment Matrix with nine synthetic three-hour treatments"],
  ["import-channel-mapping.png", "Treatment import", "Review channel mapping, timestamps and well destinations before importing.", "Bulk treatment import with the Channel mapping tab selected"],
  ["rule-library.png", "Rule library", "Choose data quality, hydraulic fracturing, user-defined or demonstration profiles.", "MetricBreak rule library showing the four categories"],
  ["user-rule-profiles.png", "Reusable rule profiles", "Save a named copy of editable rules and reuse it in other wells.", "A locally saved synthetic Falcon review rule profile"],
  ["replay-debugger.png", "Replay debugger", "Open the exact sample and channel for a QA/QC finding.", "Replay chart at a synthetic friction reducer interruption"],
  ["breakpoint-editor.png", "Stateful breakpoints", "Configure a rate-of-change rule and its hold time.", "MetricBreak breakpoint editor showing a rate-of-change condition"],
  ["well-investigation-tree.png", "Stage investigations", "Browse archived treatments and open saved investigation evidence.", "Active well's treatment and investigation hierarchy"],
  ["investigation-report.png", "Investigation report", "Read the actual saved HTML evidence offline or print it to PDF.", "Generated offline HTML report for the synthetic investigation"],
];

function readmeGallery() {
  const [hero, ...details] = captures;
  const image = ([name, , , alt]) => `![${alt}](docs/screenshots/${name})`;
  return [
    startMarker, "## See MetricBreak in action", "", image(hero), "", hero[2], "",
    "All screenshots use synthetic data and the real application; findings and demonstration thresholds are not validated field diagnoses.", "",
    ...details.flatMap(entry => [
      `<details><summary><strong>${entry[1]}</strong> — ${entry[2]}</summary>`,
      "", image(entry), "", "</details>", "",
    ]),
    endMarker,
  ].join("\n");
}

async function capture(page, path) {
  await page.mouse.move(2, 2);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await page.screenshot({ path, animations: "disabled", caret: "hide", fullPage: false });
}

async function createWell(request, testInfo) {
  const opened = await request.get("/api/projects/open");
  expect(opened.ok()).toBe(true);
  for (const project of await opened.json()) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
  expect((await request.put("/api/projects/location", {
    data: { folder: testInfo.outputPath("workspace") },
  })).ok()).toBe(true);
  const created = await request.post("/api/projects", { data: { projectName: wellName, apiUwi: "42-999-00061" } });
  expect(created.ok()).toBe(true);
  const { projectId } = await created.json();
  expect((await request.post(`/api/projects/${projectId}/activate`)).ok()).toBe(true);
  return projectId;
}

test("capture current well-centric documentation gallery from real application", async ({ page, request, context }, testInfo) => {
  test.setTimeout(480_000);
  // Stage all images first: a failed capture must not create missing image
  // links or overwrite a previously complete gallery.
  const staging = testInfo.outputPath("gallery");
  await mkdir(staging, { recursive: true });
  const original = await readFile(readmePath, "utf8");
  expect(original.split(startMarker).length).toBe(2);
  expect(original.split(endMarker).length).toBe(2);
  const file = name => join(staging, name);
  const projectId = await createWell(request, testInfo);
  await page.addInitScript(() => {
    localStorage.setItem("metricbreak-engineering-domain", "frac");
    localStorage.setItem("metricbreak-theme", "dark");
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: /^Well - MetricBreak Synthetic Falcon 61H/ })).toBeVisible();

  // Use the nine checked-in Falcon CSVs, including real metadata, stages and events.
  // Keep original channel names: the demonstration profile uses these exact headers.
  await page.getByRole("button", { name: "Treatments", exact: true }).click();
  await page.getByRole("button", { name: "Bulk import treatments", exact: true }).click();
  const intake = page.getByRole("dialog", { name: "Import treatments" });
  await intake.getByLabel("Select folder").setInputFiles(sampleFolder);
  await expect(intake.getByText(/9 to existing wells · 0 unassigned/)).toBeVisible({ timeout: 90_000 });
  const tabs = intake.getByRole("tablist", { name: "Import review sections" });
  await tabs.getByRole("tab", { name: /Channel mapping/ }).click();
  await expect(intake.getByRole("tabpanel", { name: /Channel mapping/ })
    .getByRole("button", { name: /Map channel names and units/ })).toHaveAttribute("aria-expanded", "true");
  await capture(page, file("import-channel-mapping.png"));
  await intake.getByRole("button", { name: "Import 9 files", exact: true }).click();
  await expect(intake.getByText("9 imported · 0 skipped · 0 failed")).toBeVisible({ timeout: 180_000 });
  await expect(intake.getByText("9 assigned · 0 unassigned · 0 assignment unconfirmed")).toBeVisible();
  await intake.getByRole("button", { name: "Review in Well QA/QC", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Well Treatment Matrix" })).toBeVisible();
  await expect(page.getByText("9 treatments", { exact: true })).toBeVisible();
  const rulesToggle = page.getByRole("button", { name: /^QA\/QC rules/ });
  await rulesToggle.click();
  await page.getByRole("button", { name: "Rule library" }).click();
  const library = page.getByRole("dialog", { name: "Rule library" });
  await expect(library.getByRole("tab")).toHaveCount(4);
  await library.getByRole("tab", { name: "Hydraulic fracturing", exact: true }).click();
  await expect(library.getByText("Hydraulic fracturing QA/QC", { exact: true })).toBeVisible();
  await capture(page, file("rule-library.png"));
  await library.getByRole("tab", { name: "Demonstration profiles", exact: true }).click();
  await library.getByRole("button", { name: "Add Falcon 61H — Demonstration QA/QC profile" }).click();
  await library.getByRole("tab", { name: "User-defined profiles", exact: true }).click();
  await library.getByRole("textbox", { name: "Profile name" }).fill("Falcon — synthetic review");
  await library.getByRole("button", { name: "Save current rules" }).click();
  await expect(library.getByRole("button", { name: "Load Falcon — synthetic review profile" })).toBeVisible();
  await capture(page, file("user-rule-profiles.png"));
  await library.getByRole("button", { name: "Done", exact: true }).click();
  await expect(library).not.toBeVisible();
  await expect(rulesToggle).toHaveText("QA/QC rules (12/12 enabled)");
  await rulesToggle.click();
  await page.getByRole("button", { name: "Scan well", exact: true }).click();
  await expect(page.getByText("9/9 processed", { exact: true })).toBeVisible({ timeout: 90_000 });
  const matrix = page.getByRole("table", { name: "Well treatment QA/QC results" });
  await expect(matrix.getByRole("row")).toHaveCount(10);
  const flagged = matrix.getByRole("row").filter({ has: page.getByText("Treatment_062_3hr.csv", { exact: true }) });
  const clean = matrix.getByRole("row").filter({ has: page.getByText("Treatment_061_3hr.csv", { exact: true }) });
  await expect(flagged.getByText("Review", { exact: true })).toBeVisible();
  await expect(clean.getByText("No findings", { exact: true })).toBeVisible();
  const match = flagged.getByRole("button", { name: /^Friction reducer underdelivery · / });
  await expect(match).toBeVisible();
  await capture(page, file("well-treatment-matrix.png"));

  const matchText = await match.locator("..").getByText(/^First sample /).innerText();
  const sample = Number(matchText.replace("First sample ", "").replaceAll(",", ""));
  expect(sample).toBeGreaterThan(5000);
  const label = sample.toLocaleString("en-US");
  await match.click();
  await expect(page.getByText(`Current sample: ${label}`)).toBeVisible({ timeout: 30_000 });
  const cursor = page.locator('[aria-label^="Replay cursor."]');
  await expect(cursor).toBeInViewport();
  await expect(cursor).toHaveText(label);
  await expect(page.getByRole("checkbox", { name: "Friction_Reducer_gpt", exact: true })).toBeChecked();
  const plot = page.locator('[data-chart-plot="true"]').first();
  await expect(plot.locator("canvas, svg").first()).toBeVisible();
  await capture(page, file("replay-debugger.png"));

  await page.getByRole("button", { name: "Add breakpoint", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Add Breakpoint" });
  await editor.getByRole("combobox").nth(1).click();
  await page.getByRole("option", { name: /Friction_Reducer_gpt/ }).click();
  await editor.getByRole("combobox", { name: "Condition Mode" }).click();
  await page.getByRole("option", { name: "Rate of Change (Δ/s)", exact: true }).click();
  await editor.getByRole("spinbutton", { name: "Lookback Samples" }).fill("1");
  await editor.getByRole("spinbutton", { name: "Min Hold (sec)" }).fill("2");
  await editor.getByRole("combobox").last().click();
  await page.getByRole("option", { name: "<", exact: true }).click();
  await editor.getByRole("spinbutton", { name: "Threshold (Δ/s)" }).fill("-0.03");
  await expect(editor.getByRole("button", { name: "Create Breakpoint" })).toBeEnabled();
  await capture(page, file("breakpoint-editor.png"));
  await editor.getByRole("button", { name: "Create Breakpoint" }).click();
  await expect(editor).not.toBeVisible();

  await page.getByRole("button", { name: "Save as investigation", exact: true }).click();
  const save = page.getByRole("dialog", { name: "Save as investigation" });
  await save.getByRole("textbox", { name: "Investigation name" }).fill("Friction reducer delivery review");
  await save.getByRole("textbox", { name: "Description (optional)" }).fill("Synthetic treatment: review the additive delivery deviation at the recorded evidence sample. No equipment diagnosis is implied.");
  const exported = page.waitForResponse(response => response.request().method() === "POST" &&
    /\/sessions\/[^/]+\/export$/.test(new URL(response.url()).pathname));
  await save.getByRole("button", { name: "Save as investigation", exact: true }).click();
  const response = await exported;
  expect(response.ok()).toBe(true);
  const { investigationId } = await response.json();
  expect(investigationId).toBeTruthy();
  await expect(save).not.toBeVisible();

  await page.getByRole("button", { name: "Stage investigations", exact: true }).click();
  const tree = page.getByRole("region", { name: wellName, exact: true });
  const treatment = tree.getByRole("button", { name: /^(Expand|Collapse) treatment Treatment[_ ]062(?:_3hr)?(?:\.csv)?$/ });
  await expect(treatment).toBeVisible();
  if (await treatment.getAttribute("aria-expanded") === "false") await treatment.click();
  const investigation = tree.getByRole("button", { name: /^Friction reducer delivery review/ });
  await expect(investigation).toBeVisible();
  await capture(page, file("well-investigation-tree.png"));

  const report = await request.get(`/api/investigations/${investigationId}/report.html?projectId=${projectId}`);
  expect(report.ok()).toBe(true);
  const reportPage = await context.newPage();
  try {
    await reportPage.setViewportSize({ width: 1280, height: 1440 });
    await reportPage.setContent(await report.text());
    await expect(reportPage.getByRole("heading", { name: "Friction reducer delivery review", exact: true })).toBeVisible();
    await capture(reportPage, file("investigation-report.png"));
  } finally {
    await reportPage.close();
  }

  // Only publish screenshot links after every capture succeeds.
  await mkdir(screenshotDirectory, { recursive: true });
  for (const [name] of captures) await copyFile(file(name), join(screenshotDirectory, name));
  const start = original.indexOf(startMarker);
  const end = original.indexOf(endMarker) + endMarker.length;
  await writeFile(readmePath, original.slice(0, start) + readmeGallery() + original.slice(end));
});
