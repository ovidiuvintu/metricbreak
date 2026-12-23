import { expect, test } from "@playwright/test";

test("exports a saved investigation as a ZIP and imports an independent project copy", async ({ page, request }, testInfo) => {
  test.setTimeout(120_000);
  const opened = await request.get("/api/projects/open");
  expect(opened.ok()).toBe(true);
  for (const project of await opened.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
  expect((await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } })).ok()).toBe(true);
  const destination = await request.post("/api/projects", { data: { projectName: "ZIP recipient" } });
  expect(destination.ok()).toBe(true);
  const { projectId } = await destination.json();
  const csv = "Timestamp,Pressure,Rate\n2026-11-08T10:00:00Z,100,40\n2026-11-08T10:00:01Z,200,42\n";
  const created = await request.post("/api/sessions", { multipart: {
    file: { name: "share.csv", mimeType: "text/csv", buffer: Buffer.from(csv) },
  } });
  expect(created.ok()).toBe(true);
  const { sessionId } = await created.json();
  const saved = await request.post(`/api/sessions/${sessionId}/export`, { data: {
    name: "Portable pressure review", description: "Share the original evidence.",
  } });
  expect(saved.ok()).toBe(true);
  const { investigationId } = await saved.json();
  expect((await request.delete(`/api/sessions/${sessionId}`)).ok()).toBe(true);

  await page.goto("/");
  await page.getByRole("button", { name: "Investigations", exact: true }).click();
  const workspace = page.getByRole("region", { name: "No project", exact: true });
  await workspace.getByRole("button", { name: "Portable pressure review", exact: true }).click();
  await page.getByRole("button", { name: "Export selected ZIP", exact: true }).click();
  const exporting = page.getByRole("dialog", { name: "Export investigation ZIP" });
  const downloadPromise = page.waitForEvent("download");
  await exporting.getByRole("button", { name: "Download ZIP", exact: true }).click();
  const download = await downloadPromise;
  const zipPath = testInfo.outputPath("investigation.zip");
  await download.saveAs(zipPath);
  expect(await download.failure()).toBeNull();

  await page.getByRole("button", { name: "Import investigation ZIP", exact: true }).click();
  const importing = page.getByRole("dialog", { name: "Import investigation ZIP" });
  await importing.getByRole("combobox", { name: "Destination project" }).click();
  await page.getByRole("option", { name: "ZIP recipient", exact: true }).click();
  await importing.getByLabel("Investigation ZIP file").setInputFiles(zipPath);
  const importedPromise = page.waitForResponse(response => response.request().method() === "POST" &&
    new URL(response.url()).pathname === "/api/investigations/import-zip");
  await importing.getByRole("button", { name: "Import ZIP", exact: true }).click();
  const imported = await importedPromise;
  expect(imported.ok()).toBe(true);
  const copy = await imported.json();
  expect(copy.investigationId).not.toBe(investigationId);
  expect(copy.projectId).toBe(projectId);
  const group = page.getByRole("region", { name: "ZIP recipient", exact: true });
  await group.getByRole("button", { name: "Portable pressure review", exact: true }).click();
    const reopenedPromise = page.waitForResponse(response =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname ===
        `/api/investigations/${copy.investigationId}/open`
    );

    await page.getByRole("button", {
        name: "Open investigation",
        exact: true
    }).click();

    const reopened = await reopenedPromise;
    expect(reopened.status()).toBe(201);

    await expect(page.getByRole("status"))
        .toHaveText("Investigation - Portable pressure review");

    await page.getByRole("button", {
        name: "Recordings",
        exact: true
    }).click();

    await expect(page.getByText(/^Current sample: 0\b/))
        .toBeVisible({ timeout: 30_000 });
});
