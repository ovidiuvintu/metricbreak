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

test("saves breakpoints, bookmarks, notes, replay position and selected channels without a project", async ({ page }) => {
  test.setTimeout(120_000);
  await openPressureWithoutProject(page);
  await page.getByRole("button", { name: "Find next hit" }).click();
  await expect(page.getByText("Current sample: 10")).toBeVisible();
  await page.getByRole("button", { name: "Bookmark hit" }).click();
  await expect(page.getByText(/1 bookmark/)).toBeVisible();

  await page.getByRole("button", { name: "Save as investigation", exact: true }).click();
  const save = page.getByRole("dialog", { name: "Save as investigation" });
  await expect(save.getByRole("combobox", { name: "Project" })).toContainText("No project");
  await save.getByRole("textbox", { name: "Investigation name" }).fill("Ad hoc pressure");
  await save.getByRole("textbox", { name: "Description (optional)" }).fill("Pressure crossed 150.");
  const exported = page.waitForResponse(response =>
    response.request().method() === "POST" && /\/api\/sessions\/[^/]+\/export$/.test(new URL(response.url()).pathname));
  await save.getByRole("button", { name: "Save as investigation", exact: true }).click();
  const exportResponse = await exported;
  expect(exportResponse.ok()).toBe(true);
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
  await expect(page.getByRole("status")).toHaveText("Investigation - Ad hoc pressure");
  await page.getByRole("tab", { name: "Channels", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Pressure" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Rate" })).not.toBeChecked();
  await page.getByRole("tab", { name: "Breakpoints", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Toggle Pressure > 150" })).toBeChecked();
  await page.getByRole("button", { name: "Investigations", exact: true }).click();
  const group = page.getByRole("region", { name: "No project", exact: true });
  await expect(group).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Description / notes" })).toHaveValue("Pressure crossed 150.");
  const toggle = group.getByRole("button", { name: /^No project \(/ });
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  const row = group.getByRole("button", { name: /^Ad hoc pressure/ }).locator("xpath=ancestor::li[1]");
  const expand = row.getByRole("button", { name: /^(Expand|Collapse) investigation$/ });
  if (await expand.getAttribute("aria-expanded") === "false") await expand.click();
  await row.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bookmarks (1)", exact: true })).toBeVisible();
});

test("cancel and failed saves leave the ad hoc investigation unpublished", async ({ page }) => {
  test.setTimeout(60_000);
  await openPressureWithoutProject(page);
  await page.getByRole("button", { name: "Save as investigation", exact: true }).click();
  const save = page.getByRole("dialog", { name: "Save as investigation" });
  await save.getByRole("textbox", { name: "Investigation name" }).fill("Discarded name");
  await save.getByRole("textbox", { name: "Description (optional)" }).fill("Keep these notes");
  await save.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(save).toHaveCount(0);
  await page.getByRole("button", { name: "Save as investigation", exact: true }).click();
  await expect(save.getByRole("textbox", { name: "Investigation name" })).toHaveValue("pressure");
  await expect(save.getByRole("textbox", { name: "Description (optional)" })).toHaveValue("");
  await save.getByRole("button", { name: "Cancel", exact: true }).click();
  const cancelled = await page.request.get("/api/investigations");
  expect((await cancelled.json() as { investigations: unknown[] }).investigations).toHaveLength(0);

  await page.route(/\/api\/sessions\/[^/]+\/export(?:\?.*)?$/, route =>
    route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Save failed" }) }));
  await page.getByRole("button", { name: "Save as investigation", exact: true }).click();
  const failed = page.getByRole("dialog", { name: "Save as investigation" });
  await failed.getByRole("textbox", { name: "Investigation name" }).fill("Should not publish");
  await failed.getByRole("button", { name: "Save as investigation", exact: true }).click();
  await expect(failed.getByRole("alert")).toHaveText("Save failed");
  await expect(failed).toBeVisible();
  const unpublished = await page.request.get("/api/investigations");
  expect((await unpublished.json() as { investigations: unknown[] }).investigations).toHaveLength(0);
});

test("a closed session can be restored from the saved ad hoc investigation", async ({ page }) => {
  test.setTimeout(60_000);
  await openPressureWithoutProject(page);
  await page.getByRole("button", { name: "Find next hit" }).click();
  await expect(page.getByText("Current sample: 10")).toBeVisible();
  const sessionText = await page.getByText(/^Session: /).textContent();
  const sessionId = sessionText?.replace("Session: ", "").trim();
  expect(sessionId).toBeTruthy();
  await page.getByRole("button", { name: "Save as investigation", exact: true }).click();
  const save = page.getByRole("dialog", { name: "Save as investigation" });
  await save.getByRole("textbox", { name: "Investigation name" }).fill("Restored pressure");
  await save.getByRole("button", { name: "Save as investigation", exact: true }).click();
  await expect(page.getByText("Saved investigation Restored pressure.")).toBeVisible();

  const closed = await page.request.delete(`/api/sessions/${sessionId}`);
  expect(closed.status()).toBe(204);
  await page.getByRole("button", { name: "Save investigation", exact: true }).click();
  const stale = page.getByRole("dialog", { name: "Save investigation" });
  await stale.getByRole("button", { name: "Save investigation", exact: true }).click();
  await expect(stale.getByRole("alert")).toBeVisible();

  await page.getByRole("button", { name: "Investigations", exact: true }).click();
  const group = page.getByRole("region", { name: "No project", exact: true });
  const toggle = group.getByRole("button", { name: /^No project \(/ });
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  await group.getByRole("button", { name: /^Restored pressure/ }).click();
  await page.getByRole("button", { name: "Open investigation", exact: true }).click();
  await expect(page.getByText("Current sample: 10")).toBeVisible();
  const restored = await page.getByText(/^Session: /).textContent();
  expect(restored?.replace("Session: ", "").trim()).not.toBe(sessionId);
});
