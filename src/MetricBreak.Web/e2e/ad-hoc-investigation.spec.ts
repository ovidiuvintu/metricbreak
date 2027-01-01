import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

const pressureCsv = fileURLToPath(new URL("./fixtures/pressure.csv", import.meta.url));

test.beforeEach(async ({ request }, testInfo) => {
  const openProjects = await request.get("/api/projects/open");
  expect(openProjects.ok()).toBe(true);
  for (const project of await openProjects.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
  const response = await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } });
  expect(response.ok()).toBe(true);
  const saved = await request.get("/api/investigations");
  expect(saved.ok()).toBe(true);
  for (const item of (await saved.json() as { investigations: { investigationId: string }[] }).investigations) {
    expect((await request.delete(`/api/investigations/${item.investigationId}`)).ok()).toBe(true);
  }
});

async function openPressureWithoutProject(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  await expect(page.getByRole("dialog", { name: "Choose a project" })).toHaveCount(0);
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await wizard.getByRole("checkbox", { name: "Pressure" }).check();
  await expect(wizard.getByRole("checkbox", { name: "Rate" })).not.toBeChecked();
  await wizard.getByRole("button", { name: "Configure breakpoints" }).click();
  await wizard.getByRole("button", { name: "Add", exact: true }).click();
  const breakpointDialog = page.getByRole("dialog", { name: "Add Breakpoint" });
  await breakpointDialog.getByRole("combobox").nth(1).click();
  await page.getByRole("option", { name: "Pressure" }).click();
  await breakpointDialog.getByRole("spinbutton", { name: "Threshold" }).fill("150");
  await breakpointDialog.getByRole("button", { name: "Create Breakpoint" }).click();
  await wizard.getByRole("button", { name: "Continue" }).click();
  await wizard.getByRole("button", { name: /^Debug/ }).click();
  await expect(page.getByText("Current sample: 0")).toBeVisible();
}

async function openSaveDialog(page: import("@playwright/test").Page, name: "Save as investigation" | "Save investigation") {
  const dialog = page.getByRole("dialog", { name });
  // The dialog button reuses this name. A retried click can submit the save, so target the toolbar in the page.
  await page.locator("main").getByRole("button", { name, exact: true }).click({ force: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("dashboard offers CSV import without requiring a project", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("drop a CSV here to investigate it without a project.")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Choose a project" })).toHaveCount(0);
});

test("saves breakpoints, bookmarks, notes, replay position and selected channels without a project", async ({ page }) => {
  test.setTimeout(120_000);
  await openPressureWithoutProject(page);
  await page.getByRole("button", { name: "Find next hit" }).click();
  await expect(page.getByText("Current sample: 10")).toBeVisible();
  await page.getByRole("button", { name: "Bookmark hit" }).click();
  await expect(page.getByText(/1 bookmark/)).toBeVisible();

  const save = await openSaveDialog(page, "Save as investigation");
  await expect(save.getByRole("combobox", { name: "Project" })).toContainText("No project");
  await save.getByRole("textbox", { name: "Investigation name" }).fill("Ad hoc pressure");
  await save.getByRole("textbox", { name: "Description (optional)" }).fill("Pressure crossed 150.");
  const exported = page.waitForResponse(response =>
    response.request().method() === "POST" && /\/api\/sessions\/[^/]+\/export$/.test(new URL(response.url()).pathname));
  await save.getByRole("button", { name: "Save as investigation", exact: true }).click();
  const exportResponse = await exported;
  expect(exportResponse.ok()).toBe(true);
  await expect(page.getByText(/1 bookmark/)).toBeVisible();
  const saved = exportResponse.request().postDataJSON() as {
    description: string;
    projectId: string | null;
    uiState?: { selectedChannelNames?: string[] };
    bookmarks?: { sampleSequence: number; title?: string }[];
  };
  expect(saved.projectId ?? null).toBeNull();
  expect(saved.description).toBe("Pressure crossed 150.");
  expect(saved.uiState?.selectedChannelNames).toEqual(["Pressure"]);
  expect(saved.bookmarks?.[0]?.sampleSequence).toBe(10);
  await expect(page.getByText("Saved investigation Ad hoc pressure.")).toBeVisible();

  const listed = await page.request.get("/api/investigations");
  expect(listed.ok()).toBe(true);
  const investigations = (await listed.json() as { investigations: { investigationId: string }[] }).investigations;
  expect(investigations).toHaveLength(1);
  const document = await page.request.get(`/api/investigations/${investigations[0].investigationId}`);
  expect(document.ok()).toBe(true);
  const body = await document.json() as {
    metadata: { description: string };
    session: { sequenceNumber: number };
    breakpoints: { channelName: string; threshold: number }[];
    bookmarks: { sampleSequence: number }[];
    uiState: { selectedChannelNames: string[] };
  };
  expect(body.metadata.description).toBe("Pressure crossed 150.");
  expect(body.session.sequenceNumber).toBe(10);
  expect(body.breakpoints).toEqual([expect.objectContaining({ channelName: "Pressure", threshold: 150 })]);
  expect(body.bookmarks.map(bookmark => bookmark.sampleSequence)).toEqual([10]);
  expect(body.uiState.selectedChannelNames).toEqual(["Pressure"]);

  await page.reload();
  await expect(page.getByText("Current sample: 10")).toBeVisible();
  await expect(page.getByRole("button", { name: "Investigation: Ad hoc pressure" })).toBeVisible();
  await page.getByRole("tab", { name: "Channels", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Pressure" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Rate" })).not.toBeChecked();
  await page.getByRole("tab", { name: "Breakpoints", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Toggle Pressure > 150" })).toBeChecked();
  await page.getByRole("button", { name: "Investigations", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Investigation - Ad hoc pressure");
  const group = page.getByRole("region", { name: "No project", exact: true });
  await expect(group).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Description / notes" })).toHaveValue("Pressure crossed 150.");
  const toggle = group.getByRole("button", { name: /^No project \(/ });
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  const row = group.getByRole("button", { name: /^Ad hoc pressure/ }).locator("xpath=ancestor::li[1]");
  const expand = row.getByRole("button", { name: /^(Expand|Collapse) investigation$/ });
  if (await expand.getAttribute("aria-expanded") === "false") await expand.click();
  await row.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await expect(page.getByText("Bookmarks (1)", { exact: true })).toBeVisible();
});

test("exports a saved breakpoint hit to Excel without requiring a bookmark", async ({ page }) => {
  test.setTimeout(120_000);
  await openPressureWithoutProject(page);
  await page.getByRole("button", { name: "Find next hit" }).click();
  await expect(page.getByText("Current sample: 10")).toBeVisible();
  const save = await openSaveDialog(page, "Save as investigation");
  await save.getByRole("textbox", { name: "Investigation name" }).fill("Hit-only audit");
  const exported = page.waitForResponse(response =>
    response.request().method() === "POST" && /\/api\/sessions\/[^/]+\/export$/.test(new URL(response.url()).pathname));
  await save.getByRole("button", { name: "Save as investigation", exact: true }).click();
  const response = await exported;
  expect(response.ok()).toBe(true);
  const { investigationId } = await response.json() as { investigationId: string };
  const saved = await page.request.get(`/api/investigations/${investigationId}`);
  const document = await saved.json() as { session: { breakpointHit: { sequenceNumber: number } }; bookmarks: unknown[] };
  expect(document.session.breakpointHit.sequenceNumber).toBe(10);
  expect(document.bookmarks).toHaveLength(0);
  await expect(page.getByText("Saved investigation Hit-only audit.")).toBeVisible();
  await page.getByRole("button", { name: "Investigations", exact: true }).click();
  const group = page.getByRole("region", { name: "No project", exact: true });
  const toggle = group.getByRole("button", { name: /^No project \(/ });
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  const row = group.getByRole("button", { name: /^Hit-only audit/ }).locator("xpath=ancestor::li[1]");
  const expand = row.getByRole("button", { name: /^(Expand|Collapse) investigation$/ });
  if (await expand.getAttribute("aria-expanded") === "false") await expand.click();
  await row.getByRole("button", { name: "Bookmarks", exact: true }).click();
  const excel = page.getByRole("button", { name: "Excel", exact: true });
  await expect(excel).toBeEnabled();
  const download = page.waitForEvent("download");
  await excel.click();
  const dialog = page.getByRole("dialog", { name: "Export Excel workbook" });
  const choice = await Promise.race([
    download.then(() => false),
    dialog.waitFor({ state: "visible" }).then(() => true),
  ]);
  if (choice)
    await dialog.getByRole("button", { name: "Export last saved revision" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.xlsx$/i);
});

test("hidden breakpoint channels stay hidden in both directions and in saved investigations", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await wizard.getByRole("checkbox", { name: "Pressure", exact: true }).check();
  await expect(wizard.getByRole("checkbox", { name: "Rate", exact: true })).not.toBeChecked();
  await wizard.getByRole("button", { name: "Configure breakpoints" }).click();
  await wizard.getByRole("button", { name: "Add", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Add Breakpoint" });
  await editor.getByRole("combobox").nth(1).click();
  await page.getByRole("option", { name: /Rate.*Not on chart/ }).click();
  await editor.getByRole("spinbutton", { name: "Threshold" }).fill("14");
  await editor.getByRole("button", { name: "Create Breakpoint" }).click();
  await wizard.getByRole("button", { name: "Continue", exact: true }).click();
  await wizard.getByRole("button", { name: /^Debug/ }).click();
  await expect(page.getByText("Current sample: 0")).toBeVisible();

  const hit = page.getByRole("alert").filter({ has: page.getByRole("button", { name: "Dismiss breakpoint hit", exact: true }) });
  const channels = page.getByRole("tabpanel", { name: "Channels", exact: true });
  const rate = channels.getByRole("checkbox", { name: "Rate", exact: true });
  await page.getByRole("button", { name: "Find next hit", exact: true }).click();
  await expect(hit).toContainText("Breakpoint hit at sample 10");
  await expect(hit).toContainText("Rate is not on chart.");
  await page.getByRole("tab", { name: "Channels", exact: true }).click();
  await expect(rate).not.toBeChecked();
  await expect(channels.getByRole("checkbox", { name: "Pressure", exact: true })).toBeChecked();

  await hit.getByRole("button", { name: "Show channel", exact: true }).click();
  await expect(rate).toBeChecked();
  await expect(hit.getByRole("button", { name: "Show channel", exact: true })).toHaveCount(0);
  await rate.uncheck();
  await expect(hit.getByRole("button", { name: "Show channel", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Find next hit", exact: true }).click();
  await expect(hit).toContainText("Breakpoint hit at sample 11");
  await page.getByRole("tab", { name: "Breakpoints", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Toggle Rate > 14", exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Previous hit for Rate > 14", exact: true }).click();
  await expect(hit).toContainText("Breakpoint hit at sample 10");
  await page.getByRole("tab", { name: "Channels", exact: true }).click();
  await expect(rate).not.toBeChecked();

  await hit.getByRole("button", { name: "Bookmark hit", exact: true }).click();
  await expect(page.getByText(/1 bookmark/)).toBeVisible();
  const save = await openSaveDialog(page, "Save as investigation");
  await save.getByRole("textbox", { name: "Investigation name" }).fill("Hidden rate investigation");
  const exported = page.waitForResponse(response =>
    response.request().method() === "POST" && /\/api\/sessions\/[^/]+\/export$/.test(new URL(response.url()).pathname));
  await save.getByRole("button", { name: "Save as investigation", exact: true }).click();
  const exportResponse = await exported;
  expect(exportResponse.ok()).toBe(true);
  const saved = exportResponse.request().postDataJSON();
  expect(saved.uiState.selectedChannelNames).toEqual(["Pressure"]);
  expect(saved.bookmarks[0].sampleSequence).toBe(10);
  expect(saved.bookmarks[0].chart.channelNames).toEqual(expect.arrayContaining(["Pressure", "Rate"]));
  await expect(page.getByText("Saved investigation Hidden rate investigation.")).toBeVisible();

  await page.reload();
  await expect(page.getByText("Current sample: 10")).toBeVisible();
  await expect(hit.getByRole("button", { name: "Show channel", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Channels", exact: true }).click();
  await expect(rate).not.toBeChecked();
  await page.getByRole("tab", { name: "Breakpoints", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Toggle Rate > 14", exact: true })).toBeChecked();
});

test("a composite breakpoint can run with no channels on the chart", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.locator('input[type="file"]').first().setInputFiles(pressureCsv);
  const wizard = page.getByRole("dialog", { name: /pressure\.csv/ });
  await expect(wizard.getByRole("checkbox", { name: "Pressure", exact: true })).not.toBeChecked();
  await expect(wizard.getByRole("checkbox", { name: "Rate", exact: true })).not.toBeChecked();
  await wizard.getByRole("button", { name: "Configure breakpoints" }).click();
  await wizard.getByRole("button", { name: "Add Composite", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Create composite breakpoint" });
  await editor.getByRole("combobox", { name: "Channel" }).nth(1).click();
  await page.getByRole("option", { name: /Rate.*Not on chart/ }).click();
  await editor.getByRole("spinbutton", { name: "Threshold" }).nth(0).fill("150");
  await editor.getByRole("spinbutton", { name: "Threshold" }).nth(1).fill("16");
  await editor.getByRole("button", { name: "Create breakpoint" }).click();
  await expect(editor).toHaveCount(0);
  await wizard.getByRole("button", { name: "Continue", exact: true }).click();
  await wizard.getByRole("button", { name: /^Run/ }).click();

  const hit = page.getByRole("alert").filter({ hasText: "Breakpoint hit at sample 10" });
  await expect(hit).toContainText("2 related channels are not on chart.");
  await expect(page.getByText("No channels on chart", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Channels", exact: true }).click();
  const pressure = page.getByRole("checkbox", { name: "Pressure", exact: true });
  const rate = page.getByRole("checkbox", { name: "Rate", exact: true });
  await expect(pressure).not.toBeChecked();
  await expect(rate).not.toBeChecked();
  await hit.getByRole("button", { name: "Show related channels", exact: true }).click();
  await expect(pressure).toBeChecked();
  await expect(rate).toBeChecked();
});

test("cancel and failed saves leave the ad hoc investigation unpublished", async ({ page }) => {
  test.setTimeout(120_000);
  await openPressureWithoutProject(page);
  const save = await openSaveDialog(page, "Save as investigation");
  await save.getByRole("textbox", { name: "Investigation name" }).fill("Discarded name");
  await save.getByRole("textbox", { name: "Description (optional)" }).fill("Keep these notes");
  await save.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(save).toHaveCount(0);
  await openSaveDialog(page, "Save as investigation");
  await expect(save.getByRole("textbox", { name: "Investigation name" })).toHaveValue("pressure");
  await expect(save.getByRole("textbox", { name: "Description (optional)" })).toHaveValue("");
  await save.getByRole("button", { name: "Cancel", exact: true }).click();
  const cancelled = await page.request.get("/api/investigations");
  expect((await cancelled.json() as { investigations: unknown[] }).investigations).toHaveLength(0);

  await page.route(/\/api\/sessions\/[^/]+\/export(?:\?.*)?$/, route =>
    route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Save failed" }) }));
  const failed = await openSaveDialog(page, "Save as investigation");
  await failed.getByRole("textbox", { name: "Investigation name" }).fill("Should not publish");
  await failed.getByRole("button", { name: "Save as investigation", exact: true }).click();
  await expect(failed.getByRole("alert")).toHaveText("Save failed");
  await expect(failed).toBeVisible();
  const unpublished = await page.request.get("/api/investigations");
  expect((await unpublished.json() as { investigations: unknown[] }).investigations).toHaveLength(0);
});

test("a saved ad hoc investigation can later be placed in a project", async ({ page }) => {
  test.setTimeout(120_000);
  await openPressureWithoutProject(page);
  const save = await openSaveDialog(page, "Save as investigation");
  await save.getByRole("textbox", { name: "Investigation name" }).fill("Later project");
  await save.getByRole("button", { name: "Save as investigation", exact: true }).click();
  await expect(page.getByText("Saved investigation Later project.")).toBeVisible();

  const later = await openSaveDialog(page, "Save investigation");
  await later.getByRole("combobox", { name: "Project" }).click();
  await page.getByRole("option", { name: "New project…" }).click();
  await later.getByRole("textbox", { name: "Project name" }).fill("Later project folder");
  await later.getByRole("button", { name: "Save investigation", exact: true }).click();
  await expect(page.getByText("Saved investigation Later project.")).toBeVisible();

  const workspace = await page.request.get("/api/investigations");
  expect((await workspace.json() as { investigations: unknown[] }).investigations).toHaveLength(0);
  await page.getByRole("button", { name: "Investigations", exact: true }).click();
  await expect(page.getByRole("region", { name: "Later project folder", exact: true }).getByText("Later project", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "No project", exact: true })).toHaveCount(0);
});

test("a closed session can be restored from the saved ad hoc investigation", async ({ page }) => {
  test.setTimeout(120_000);
  await openPressureWithoutProject(page);
  await page.getByRole("button", { name: "Find next hit" }).click();
  await expect(page.getByText("Current sample: 10")).toBeVisible();
  const sessionText = await page.getByText(/^Session: /).textContent();
  const sessionId = sessionText?.replace("Session: ", "").trim();
  expect(sessionId).toBeTruthy();
  const save = await openSaveDialog(page, "Save as investigation");
  await save.getByRole("textbox", { name: "Investigation name" }).fill("Restored pressure");
  await save.getByRole("button", { name: "Save as investigation", exact: true }).click();
  await expect(page.getByText("Saved investigation Restored pressure.")).toBeVisible();

  const closed = await page.request.delete(`/api/sessions/${sessionId}`);
  expect(closed.status()).toBe(204);
  const stale = await openSaveDialog(page, "Save investigation");
  await stale.getByRole("button", { name: "Save investigation", exact: true }).click();
  await expect(stale.getByRole("alert")).toBeVisible();
  await stale.getByRole("button", { name: "Cancel", exact: true }).click();

  await page.reload();
  await expect(page.getByText("Current sample: 10")).toBeVisible();
  await expect(page.getByRole("button", { name: "Investigation: Restored pressure" })).toBeVisible();
  const restored = await page.getByText(/^Session: /).textContent();
  expect(restored?.replace("Session: ", "").trim()).not.toBe(sessionId);
});

test("catalog replacement releases cancelled and failed candidates, preserving the active investigation", async ({ page }) => {
  test.setTimeout(120_000);
  const firstImport = page.waitForResponse(response =>
    response.request().method() === "POST" && new URL(response.url()).pathname === "/api/sessions");
  await openPressureWithoutProject(page);
  const oldId = (await (await firstImport).json() as { sessionId: string }).sessionId;

  const seed = await page.request.post("/api/sessions", {
    multipart: { file: {
      name: "lifecycle-second.csv", mimeType: "text/csv",
      buffer: Buffer.from("Timestamp,Pressure,Rate\n2026-11-09T10:00:00Z,8500,40\n2026-11-09T10:00:01Z,8700,42\n")
    } }
  });
  expect(seed.ok()).toBe(true);
  const catalog = await seed.json() as { sessionId: string; recordingId: string };
  expect((await page.request.delete(`/api/sessions/${catalog.sessionId}`)).ok()).toBe(true);
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();

  const openCandidate = async () => {
    const response = page.waitForResponse(r => r.request().method() === "POST" &&
      new URL(r.url()).pathname === `/api/recordings/${catalog.recordingId}/open`);
    await page.getByRole("button", { name: /lifecycle-second/ }).click();
    const result = await (await response).json() as { sessionId: string };
    await expect(page.getByText("Save investigation before leaving this recording?")).toBeVisible();
    return result.sessionId;
  };

  const cancelled = await openCandidate();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect.poll(async () => (await page.request.get(`/api/sessions/${cancelled}`)).status()).toBe(404);
  expect((await page.request.get(`/api/sessions/${oldId}`)).ok()).toBe(true);

  const failed = await openCandidate();
  const channelPath = `**/api/sessions/${failed}/channels`;
  await page.route(channelPath, route => route.fulfill({ status: 500, json: { error: "Test load failure" } }));
  await page.getByRole("button", { name: "Discard and continue" }).click();
  await expect.poll(async () => (await page.request.get(`/api/sessions/${failed}`)).status()).toBe(404);
  expect((await page.request.get(`/api/sessions/${oldId}`)).ok()).toBe(true);
  await page.unroute(channelPath);

  const accepted = await openCandidate();
  await page.getByRole("button", { name: "Discard and continue" }).click();
  await expect.poll(async () => (await page.request.get(`/api/sessions/${oldId}`)).status()).toBe(404);
  await page.getByRole("button", { name: "Recordings", exact: true }).click();
  expect((await page.request.get(`/api/sessions/${accepted}`)).ok()).toBe(true);
});
