import { expect, test } from "@playwright/test";

test("well QA/QC scans more than eight archived treatments and opens the duplicate timestamp evidence", async ({ page, request }, testInfo) => {
  test.setTimeout(120_000);
  const opened = await request.get("/api/projects/open");
  expect(opened.ok()).toBe(true);
  for (const well of await opened.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${well.projectId}/close`)).ok()).toBe(true);
  }
  expect((await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } })).ok()).toBe(true);
  const create = await request.post("/api/projects", { data: { projectName: "QAQC demo well" } });
  expect(create.ok()).toBe(true);
  const { projectId } = await create.json();
  for (let i = 1; i <= 10; i++) {
    const time = i === 9 ? "10:00:01" : "10:00:02";
    const data = "Timestamp,Pressure\n2026-12-20T10:00:00Z,100\n2026-12-20T10:00:01Z,200\n"
      + `2026-12-20T${time}Z,300\n` + (i === 9 ? "2026-12-20T10:00:02Z,400\n" : "");
    const imported = await request.post("/api/sessions", { multipart: {
      file: { name: `Treatment${String(i).padStart(2, "0")}.csv`, mimeType: "text/csv", buffer: Buffer.from(data) },
    } });
    expect(imported.ok()).toBe(true);
    const { recordingId, sessionId } = await imported.json();
    expect((await request.post(`/api/projects/${projectId}/recordings/${recordingId}`)).ok()).toBe(true);
    expect((await request.delete(`/api/sessions/${sessionId}`)).ok()).toBe(true);
  }
  expect((await request.post(`/api/projects/${projectId}/activate`)).ok()).toBe(true);
  await page.addInitScript(() => localStorage.setItem("metricbreak-engineering-domain", "frac"));
  await page.goto("/");
  await expect(page.getByRole("button", { name: /^Well - QAQC demo well/ })).toBeVisible();
  await page.getByRole("button", { name: "Well Triage", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Well Treatment Matrix" })).toBeVisible();
  await expect(page.getByText("10 treatments", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Scan well", exact: true }).click();
  await expect(page.getByText("10/10 processed", { exact: true })).toBeVisible({ timeout: 90_000 });
  const exportButton = page.getByRole("button", { name: "Export QA/QC report", exact: true });
  await expect(exportButton).toBeEnabled();
  const download = page.waitForEvent("download");
  const report = page.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith("/triage/report.html"));
  await exportButton.click();
  const reportResponse = await report;
  expect(reportResponse.ok()).toBe(true);
  const html = await reportResponse.text();
  expect(html).toContain("Well QA/QC Exception Report");
  expect(html).toContain("Treatment09");
  expect(html.match(/data-verdict=/g)).toHaveLength(10);
  expect(html).toContain("EXCEPTION FLAGGED");
  expect(html).toContain("<svg");
  expect((await download).suggestedFilename()).toMatch(/qaqc-report\.html$/);
  const matrix = page.getByRole("table", { name: "Well treatment QA/QC results" });
  const flagged = matrix.getByRole("row").filter({ has: page.getByRole("button", { name: "Treatment09", exact: true }) });
  await expect(flagged.getByText("Review", { exact: true })).toBeVisible();
  await flagged.getByRole("button", { name: /duplicate timestamp groups/i }).click();
  await expect(page.getByText("Current sample: 2")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[aria-label^="Replay cursor."]')).toHaveText("2");

  await page.getByRole("button", { name: "Well Triage", exact: true }).click();
  await expect(page.getByText("10/10 processed", { exact: true })).toBeVisible();
  // Exercise the split pane using enough rules to overflow the list.
  await page.setViewportSize({ width: 1600, height: 1000 });
  const rulesToggle = page.getByRole("button", { name: /^QA\/QC rules/ });
  await rulesToggle.click();
  await page.getByRole("button", { name: "Rule library" }).click();
  await page.getByRole("tab", { name: "Demonstration profiles" }).click();
  await page.getByRole("button", { name: "Add Falcon 61H — Demonstration QA/QC profile" }).click();
  await page.getByRole("tab", { name: "Hydraulic fracturing" }).click();
  await page.getByRole("button", { name: "Add Hydraulic fracturing QA/QC profile" }).click();
  await page.getByRole("tab", { name: "Data quality" }).click();
  await page.getByRole("button", { name: "Add Timestamp gap from Data quality" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(rulesToggle).toHaveText("QA/QC rules (18/18 enabled)");
  const ruleList = page.getByRole("region", { name: "QA/QC rule list" });
  await expect(ruleList.getByRole("switch")).toHaveCount(18);
  await ruleList.getByRole("button", { name: /^Collapse rule 18:/ }).click();
  await ruleList.evaluate(element => { element.scrollTop = 0; });
  const visibleRows = await ruleList.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return Array.from(element.children).filter(child => {
      const row = child.getBoundingClientRect();
      return row.top >= bounds.top - 1 && row.bottom <= bounds.bottom + 1;
    }).length;
  });
  expect(visibleRows).toBeGreaterThanOrEqual(6);
  const toolbar = page.getByRole("button", { name: "Rule library" });
  const toolbarBounds = await toolbar.boundingBox();
  await ruleList.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect(ruleList.getByRole("switch", { name: /Enable rule 18:/ })).toBeInViewport();
  expect(await toolbar.boundingBox()).toEqual(toolbarBounds);

  const divider = page.getByRole("separator", { name: "Resize QA/QC rules and treatment matrix" });
  const panel = page.getByRole("region", { name: "QA/QC rules panel" });
  const initialHeight = (await panel.boundingBox())!.height;
  const bounds = (await divider.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2 + 80, { steps: 8 });
  await page.mouse.up();
  expect((await panel.boundingBox())!.height).toBeCloseTo(initialHeight + 80, 0);
  await rulesToggle.click();
  await expect(ruleList).toHaveCount(0);
  await expect(matrix).toBeVisible();
  await rulesToggle.click();
  expect((await panel.boundingBox())!.height).toBeCloseTo(initialHeight + 80, 0);
  await expect(page.getByText("10/10 processed", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Manual file triage", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Manual file triage", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("well QA/QC confirms recorded aliases before scanning generic frac rules", async ({ page, request }, testInfo) => {
  test.setTimeout(120_000);
  const opened = await request.get("/api/projects/open");
  expect(opened.ok()).toBe(true);
  for (const well of await opened.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${well.projectId}/close`)).ok()).toBe(true);
  }
  expect((await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } })).ok()).toBe(true);
  const created = await request.post("/api/projects", { data: { projectName: "Alias mapping well" } });
  expect(created.ok()).toBe(true);
  const { projectId } = await created.json();
  for (let index = 1; index <= 2; index++) {
    const data = "Timestamp,Treating_Pressure_psi,Slurry_Rate_bpm\n,[psi],[bbl/min]\n" +
      Array.from({ length: 20 }, (_, i) =>
        `2026-12-20T10:00:${String(i).padStart(2, "0")}Z,${8000 + i},80\n`).join("");
    const imported = await request.post("/api/sessions", { multipart: {
      file: { name: `AliasTreatment${index}.csv`, mimeType: "text/csv", buffer: Buffer.from(data) },
    } });
    expect(imported.ok()).toBe(true);
    const { recordingId, sessionId } = await imported.json();
    expect((await request.post(`/api/projects/${projectId}/recordings/${recordingId}`)).ok()).toBe(true);
    expect((await request.delete(`/api/sessions/${sessionId}`)).ok()).toBe(true);
  }
  expect((await request.post(`/api/projects/${projectId}/activate`)).ok()).toBe(true);
  await page.addInitScript(() => localStorage.setItem("metricbreak-engineering-domain", "frac"));
  await page.goto("/");
  await expect(page.getByRole("button", { name: /^Well - Alias mapping well/ })).toBeVisible();
  await page.getByRole("button", { name: "Well Triage", exact: true }).click();
  await page.getByRole("button", { name: /^QA\/QC rules/ }).click();
  await page.getByRole("button", { name: "Rule library" }).click();
  await page.getByRole("tab", { name: "Hydraulic fracturing" }).click();
  await page.getByRole("button", { name: "Add Hydraulic fracturing QA/QC profile" }).click();
  await page.getByRole("button", { name: "Done" }).click();

  const scanRequests: string[] = [];
  page.on("request", req => { if (req.method() === "POST" && /\/recordings\/[^/]+\/triage$/.test(req.url())) scanRequests.push(req.url()); });
  await page.getByRole("button", { name: "Scan well", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Rule channel mappings" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: "Map Treating_Pressure" })).toContainText("Treating_Pressure_psi");
  await expect(dialog.getByRole("combobox", { name: "Map Slurry_Rate" })).toContainText("Slurry_Rate_bpm");
  await expect(dialog.getByText("Suggested — confirm")).toHaveCount(2);
  expect(scanRequests).toHaveLength(0);
  await dialog.getByRole("button", { name: "Confirm mappings" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Channel mappings (2/2 ready)" })).toBeVisible();
  await page.getByRole("button", { name: "Scan well", exact: true }).click();
  await expect(page.getByText("2/2 processed", { exact: true })).toBeVisible({ timeout: 90_000 });
  expect(scanRequests).toHaveLength(2);
  await expect(page.getByText(/Channel 'Treating_Pressure' was not found/)).toHaveCount(0);
  await expect(page.getByText(/Channel 'Slurry_Rate' was not found/)).toHaveCount(0);
});

test("opens individual late-treatment findings on the exact plotted cursor and channel", async ({ page, request }, testInfo) => {
  test.setTimeout(120_000);
  const opened = await request.get("/api/projects/open");
  expect(opened.ok()).toBe(true);
  for (const well of await opened.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${well.projectId}/close`)).ok()).toBe(true);
  }
  expect((await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } })).ok()).toBe(true);
  const created = await request.post("/api/projects", { data: { projectName: "Finding navigation well" } });
  expect(created.ok()).toBe(true);
  const { projectId } = await created.json();
  const start = Date.UTC(2026, 11, 20, 10);
  const csv = [
    "Timestamp,Treating_Pressure_psi,Wellhead_Pressure_psi,Slurry_Rate_bpm,Friction_Reducer_gpt,Dry_Gel_Additive_lb_min,Proppant_Conc_ppg,Biocide_gpt,Suction_Pressure_psi,Scale_Inhibitor_gpt",
    ",[psi],[psi],[bbl/min],[gpt],[lbs/min],[ppg],[gpt],[psi],[gpt]",
    ...Array.from({ length: 10800 }, (_, sequence) => [
      new Date(start + sequence * 1000).toISOString(), 7000 + sequence % 3, 6800 + sequence % 7, 80,
      (1 - 0.1 * Math.min(4, Math.max(0, sequence - 5948))).toFixed(3),
      10 - Math.min(3, Math.max(0, sequence - 10000)), 2, 0.1, 30, 0.1,
    ].join(",")),
  ].join("\n");
  const imported = await request.post("/api/sessions", { multipart: {
    file: { name: "FindingNavigation.csv", mimeType: "text/csv", buffer: Buffer.from(csv) },
  } });
  expect(imported.ok()).toBe(true);
  const { recordingId, sessionId } = await imported.json();
  expect((await request.post(`/api/projects/${projectId}/recordings/${recordingId}`)).ok()).toBe(true);
  expect((await request.delete(`/api/sessions/${sessionId}`)).ok()).toBe(true);
  expect((await request.post(`/api/projects/${projectId}/activate`)).ok()).toBe(true);
  await page.addInitScript(id => {
    localStorage.setItem("metricbreak-engineering-domain", "frac");
    localStorage.setItem(`metricbreak-replay-resume:${id}`, "123");
  }, recordingId);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /^Well - Finding navigation well/ })).toBeVisible();
  await page.getByRole("button", { name: "Well Triage", exact: true }).click();
  await page.getByRole("button", { name: /^QA\/QC rules/ }).click();
  await page.getByRole("button", { name: "Rule library" }).click();
  await page.getByRole("tab", { name: "Demonstration profiles" }).click();
  await page.getByRole("button", { name: "Add Falcon 61H — Demonstration QA/QC profile" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Scan well", exact: true }).click();
  await expect(page.getByText("1/1 processed", { exact: true })).toBeVisible({ timeout: 90_000 });

  // Scope the finding to this treatment rather than the similarly named rule editor.
  const matrix = page.getByRole("table", { name: "Well treatment QA/QC results" });
  const treatment = matrix.getByRole("row").filter({
    has: page.getByText("FindingNavigation.csv", { exact: true }),
  });
  await expect(treatment).toHaveCount(1);
  for (const { finding, channel, pageText, minimum } of [
    { finding: "Friction reducer underdelivery", channel: "Friction_Reducer_gpt", pageText: "Samples 5,001–10,000", minimum: 5000 },
    { finding: "Dry additive interruption", channel: "Dry_Gel_Additive_lb_min", pageText: "Samples 10,001–10,800", minimum: 10000 },
  ]) {
    const link = treatment.getByRole("button", { name: new RegExp(`^${finding} · `) });
    await expect(link).toBeVisible();
    const text = await link.locator("..").getByText(/^First sample /).innerText();
    const sequence = Number(text.replace("First sample ", "").replaceAll(",", ""));
    expect(sequence).toBeGreaterThanOrEqual(minimum);
    await link.click();
    const label = sequence.toLocaleString("en-US");
    await expect(page.getByText(`Current sample: ${label}`)).toBeVisible({ timeout: 30_000 });
    const cursor = page.locator('[aria-label^="Replay cursor."]');
    await expect(cursor).toBeInViewport();
    await expect(cursor).toHaveText(label);
    await expect(page.getByText(pageText, { exact: false })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: channel, exact: true })).toBeChecked();
    await page.getByRole("button", { name: "Back to Well Triage" }).click();
    await expect(page.getByText("1/1 processed", { exact: true })).toBeVisible();
  }
});
