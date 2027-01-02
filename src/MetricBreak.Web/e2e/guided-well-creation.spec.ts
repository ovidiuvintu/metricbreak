import { expect, test } from "@playwright/test";

test("creates a reviewed well from an unassigned CSV and assigns related recordings without reimport", async ({ page, request }, testInfo) => {
  test.setTimeout(90_000);
  const opened = await request.get("/api/projects/open");
  expect(opened.ok()).toBe(true);
  for (const well of await opened.json() as { projectId: string }[])
    expect((await request.post(`/api/projects/${well.projectId}/close`)).ok()).toBe(true);
  expect((await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } })).ok()).toBe(true);

  const suffix = Date.now().toString();
  const wellName = `Guided well ${suffix}`;
  const importRecording = async (name: string, preamble: string) => {
    const response = await request.post("/api/sessions", { multipart: {
      file: { name: `${name}.csv`, mimeType: "text/csv", buffer: Buffer.from(
        preamble + "Timestamp,Pressure\n2026-12-20T11:00:00Z,100\n2026-12-20T11:00:01Z,200\n") },
    } });
    expect(response.ok()).toBe(true);
    const result = await response.json() as { recordingId: string; recordingName: string; sessionId: string };
    expect((await request.delete(`/api/sessions/${result.sessionId}`)).ok()).toBe(true);
    return result;
  };
  const seed = await importRecording(`GuidedSeed-${suffix}`, `Well_Name,${wellName}\n\n`);
  const related = await importRecording(`GuidedRelated-${suffix}`, `Well_Name,${wellName}\n\n`);
  const other = await importRecording(`GuidedOther-${suffix}`, "");
  const ids = [seed.recordingId, related.recordingId];
  const allBefore = await request.get("/api/recordings");
  const before = (await allBefore.json()).recordings.filter((item: { recordingId: string }) => ids.includes(item.recordingId));

  await page.addInitScript(() => localStorage.setItem("metricbreak-engineering-domain", "frac"));
  await page.goto("/");
  await page.getByRole("button", { name: "Treatments", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Unassigned recordings" })).toBeVisible();
  await page.getByRole("button", { name: `Assign ${seed.recordingName} to well`, exact: true }).click();
  const create = page.getByRole("dialog", { name: "Assign recording to a well" });
  await expect(create.getByRole("textbox", { name: /Well name/ })).toHaveValue(wellName);
  const createButton = create.getByRole("button", { name: "Create well from CSV metadata" });
  await expect(createButton).toBeDisabled();
  await create.getByRole("checkbox", { name: "I confirm this well identity" }).check();
  await createButton.click();

  const review = page.getByRole("dialog", { name: "Review related recordings" });
  await expect(review.getByText("Well created. It remains closed until you open it.")).toBeVisible();
  await expect(review.getByRole("checkbox", { name: new RegExp(seed.recordingName) })).toBeChecked();
  await expect(review.getByRole("checkbox", { name: new RegExp(related.recordingName) })).not.toBeChecked();
  await expect(review.getByRole("checkbox", { name: new RegExp(other.recordingName) })).toHaveCount(0);
  await review.getByRole("button", { name: "Select all", exact: true }).click();
  await review.getByRole("button", { name: "Assign selected (2)" }).click();
  await expect(review.getByText("2 recordings assigned.")).toBeVisible({ timeout: 30_000 });
  await review.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("button", { name: `Assign ${seed.recordingName} to well`, exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: `Assign ${related.recordingName} to well`, exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: `Assign ${other.recordingName} to well`, exact: true })).toBeVisible();

  expect(await (await request.get("/api/projects/open")).json()).toEqual([]);
  const destinations = await (await request.get("/api/recordings/well-destinations")).json() as { projectId: string; wellName: string; rootPath: string }[];
  const created = destinations.find(well => well.wellName === wellName);
  expect(created).toBeDefined();
  expect((await request.post("/api/projects/open", { data: { rootPath: created!.rootPath } })).ok()).toBe(true);
  const saved = await (await request.get(`/api/projects/${created!.projectId}/recordings`)).json();
  expect(saved.recordings).toHaveLength(2);
  expect(saved.recordings).toEqual(expect.arrayContaining(before.map((item: { recordingId: string; sourceContentHash: string; sourceSizeInBytes: number }) =>
    expect.objectContaining({ recordingId: item.recordingId, sourceContentHash: item.sourceContentHash, sourceSizeInBytes: item.sourceSizeInBytes }))));
});

test("creates one explicitly confirmed well during a nine-treatment bulk import", async ({ page, request }, testInfo) => {
  test.setTimeout(120_000);
  const opened = await request.get("/api/projects/open");
  expect(opened.ok()).toBe(true);
  for (const well of await opened.json() as { projectId: string }[])
    expect((await request.post(`/api/projects/${well.projectId}/close`)).ok()).toBe(true);
  expect((await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("bulk-workspace") } })).ok()).toBe(true);

  const suffix = Date.now().toString();
  const wellName = `Bulk confirmed ${suffix}`;
  const apiUwi = suffix; // Unique, synthetic 13-digit test identifier.
  const files = Array.from({ length: 9 }, (_, index) => ({
    name: `Bulk-${suffix}-Treatment${index + 1}.csv`,
    mimeType: "text/csv",
    buffer: Buffer.from(`Well_Name,${wellName}\nWell_API,${apiUwi}\n\nTimestamp,Pressure\n2026-12-20T11:00:00Z,${100 + index}\n2026-12-20T11:00:01Z,200\n`),
  }));
  const destinationList = async () => {
    const response = await request.get("/api/recordings/well-destinations");
    expect(response.ok()).toBe(true);
    return await response.json() as { projectId: string; wellName: string; rootPath: string; apiUwi: string | null }[];
  };

  await page.addInitScript(() => localStorage.setItem("metricbreak-engineering-domain", "frac"));
  await page.goto("/");
  await page.getByRole("button", { name: "Treatments", exact: true }).click();
  await page.getByRole("button", { name: "Bulk import treatments", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Import treatments" });
  await dialog.getByLabel("Select CSV files").setInputFiles(files);
  await expect(dialog.getByRole("button", { name: `Create well for ${files[0].name}` })).toBeVisible();
  await expect(dialog.getByText("No existing well", { exact: true })).toHaveCount(9);
  await dialog.getByRole("button", { name: `Create well for ${files[0].name}` }).click();

  const review = page.getByRole("dialog", { name: "Create well from CSV metadata" });
  await expect(review.getByRole("textbox", { name: "Well name" })).toHaveValue(wellName);
  await expect(review.getByRole("textbox", { name: "API / UWI" })).toHaveValue(apiUwi);
  await expect(review.getByText(/assign 9 selected treatments/)).toBeVisible();
  await expect(review.getByRole("button", { name: "Create on import" })).toBeDisabled();
  await review.getByRole("checkbox", { name: "I confirm this well identity" }).check();
  await review.getByRole("button", { name: "Create on import" }).click();
  await expect(dialog.getByText(/9 to 1 new well · 0 unassigned/)).toBeVisible();
  expect((await destinationList()).filter(well => well.wellName === wellName)).toHaveLength(0);

  await dialog.getByRole("button", { name: "Import 9 files" }).click();
  await expect(dialog.getByText("9 imported · 0 skipped · 0 failed")).toBeVisible({ timeout: 60_000 });
  await expect(dialog.getByText("9 assigned · 0 unassigned · 0 assignment unconfirmed")).toBeVisible();
  await expect(dialog.getByText(/1 new well created/)).toBeVisible();

  const createdWells = (await destinationList()).filter(well => well.wellName === wellName);
  expect(createdWells).toHaveLength(1);
  expect(createdWells[0].apiUwi).toBe(apiUwi);
  expect(await (await request.get("/api/projects/open")).json()).toEqual([]);
  // Even after dismissing the completion dialog, the successful import
  // must stay visible and offer the destination instead of a dead end.
  await expect(dialog.getByRole("button", { name: `View treatments in ${wellName}` })).toBeVisible();
  await dialog.getByRole("button", { name: "Stay here", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  const notice = page.getByRole("alert").filter({ hasText: `9 treatments imported. 9 assigned to ${wellName}.` });
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "View treatments", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Treatments", exact: true })).toBeVisible();
  const catalog = page.getByRole("region", { name: "Recording catalog content" });
  for (const file of files) await expect(catalog.getByText(file.name, { exact: false })).toBeVisible();
  expect((await (await request.get("/api/projects/open")).json()).map((well: { projectId: string }) => well.projectId))
    .toEqual([createdWells[0].projectId]);
  const saved = await request.get(`/api/projects/${createdWells[0].projectId}/recordings`);
  expect(saved.ok()).toBe(true);
  const assigned = (await saved.json()).recordings as { sourceName: string; sampleCount: number }[];
  expect(assigned).toHaveLength(9);
  expect(assigned.map(item => item.sourceName).sort()).toEqual(files.map(file => file.name).sort());
  expect(assigned.every(item => item.sampleCount === 2)).toBe(true);
});
