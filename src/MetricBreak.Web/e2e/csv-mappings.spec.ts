import { expect, test } from "@playwright/test";

test("saves timestamp mapping and recognizes it in another file", async ({ page, request, browser, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const opened = await request.get("/api/projects/open");
  expect(opened.ok()).toBe(true);
  for (const project of await opened.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
  expect((await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } })).ok()).toBe(true);
  const schema = `MappingPressure_${testInfo.retry}_${Date.now()}`;
  const data = Buffer.from(`opaque_counter,${schema}\n,[psi]\n0,100\n1,101\n`);
  await page.goto("/");
  await page.locator('input[type="file"]').first().setInputFiles({
    name: "first-logger.csv", mimeType: "text/csv", buffer: data,
  });
  const first = page.getByRole("dialog", { name: /first-logger.csv/ });
  await first.getByRole("combobox", { name: "Timestamp format" }).click();
  await page.getByRole("option", { name: "Relative elapsed seconds" }).click();
  await expect(first.getByText("Normalized preview")).toBeVisible();
  await first.getByRole("checkbox", { name: "Save CSV mapping for matching files" }).check();
  await first.getByRole("textbox", { name: "Mapping name" }).fill("Demo logger");
  await first.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(first.getByRole("checkbox", { name: schema })).toBeVisible({ timeout: 30_000 });

  const list = await request.get("/api/csv-mappings");
  expect(list.ok()).toBe(true);
  const profiles = await list.json() as { id: string; name: string; columns: { name: string }[] }[];
  const profile = profiles.find(item => item.columns.some(column => column.name === schema));
  expect(profile?.name).toBe("Demo logger");

  // A new browser has no local browser state; mappings belong to the API.
  const other = await browser.newContext({ baseURL });
  try {
    const secondPage = await other.newPage();
    await secondPage.goto("/");
    await secondPage.locator('input[type="file"]').first().setInputFiles({
      name: "second-logger.csv", mimeType: "text/csv", buffer: data,
    });
    const second = secondPage.getByRole("dialog", { name: /second-logger.csv/ });
    await expect(second.getByText(/Matching CSV mapping: Demo logger/)).toBeVisible();
    await expect(second.getByRole("combobox", { name: "Timestamp format" })).toContainText("Relative elapsed seconds");
    await expect(second.getByRole("checkbox", { name: "Update saved CSV mapping" })).not.toBeChecked();
    await second.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(second.getByRole("checkbox", { name: schema })).toBeVisible({ timeout: 30_000 });
  } finally {
    await other.close();
    if (profile) await request.delete(`/api/csv-mappings/${profile.id}`);
  }
});

test("suggests and confirms canonical frac aliases, then reuses the saved mapping", async ({ page, request, browser, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const opened = await request.get("/api/projects/open");
  expect(opened.ok()).toBe(true);
  for (const project of await opened.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
  expect((await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } })).ok()).toBe(true);
  const unique = `AliasRun_${testInfo.retry}_${Date.now()}`;
  const data = Buffer.from(`opaque_counter,TR_PRESS,SLRY_RATE,${unique}\n,[kPa],[L/min],\n0,689.4757293168,158.987294928,0\n1,700,317.974589856,1\n`);
  let profileId: string | undefined;
  try {
    await page.goto("/");
    await page.locator('input[type="file"]').first().setInputFiles({
      name: "first-alias-logger.csv", mimeType: "text/csv", buffer: data,
    });
    const first = page.getByRole("dialog", { name: /first-alias-logger.csv/ });
    await first.getByRole("combobox", { name: "Timestamp format" }).click();
    await page.getByRole("option", { name: "Relative elapsed seconds" }).click();
    await expect(first.getByText("Normalized preview")).toBeVisible();
    await first.getByRole("button", { name: /Map channel names and units.*2 suggested/ }).click();
    await expect(first.getByText("TR_PRESS [kPa] → Treating_Pressure [psi]")).toBeVisible();
    await expect(first.getByText("SLRY_RATE [L/min] → Slurry_Rate [bbl/min]")).toBeVisible();
    await first.getByRole("button", { name: "Apply suggested mappings (2)" }).click();
    await expect(first.getByRole("textbox", { name: "Target unit for TR_PRESS" })).toHaveValue("psi");
    await first.getByRole("checkbox", { name: "Save CSV mapping for matching files" }).check();
    await first.getByRole("textbox", { name: "Mapping name" }).fill("Frac example aliases");
    const imported = page.waitForResponse(response =>
      response.request().method() === "POST" && new URL(response.url()).pathname === "/api/sessions");
    await first.getByRole("button", { name: "Continue", exact: true }).click();
    const response = await imported;
    expect(response.ok()).toBe(true);
    const { sessionId } = await response.json();
    await expect(first.getByRole("checkbox", { name: "Treating_Pressure", exact: true })).toBeVisible({ timeout: 30_000 });
    const channelsResponse = await request.get(`/api/sessions/${sessionId}/channels`);
    expect(channelsResponse.ok()).toBe(true);
    expect(await channelsResponse.json()).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "Treating_Pressure", unit: "psi", sourceMapping: expect.objectContaining({ sourceName: "TR_PRESS", sourceUnit: "kPa" }) }),
      expect.objectContaining({ name: "Slurry_Rate", unit: "bbl/min", sourceMapping: expect.objectContaining({ sourceName: "SLRY_RATE", sourceUnit: "L/min" }) }),
    ]));
    const list = await request.get("/api/csv-mappings");
    expect(list.ok()).toBe(true);
    const profiles = await list.json() as { id: string; name: string; columns: { name: string }[] }[];
    const profile = profiles.find(item => item.columns.some(column => column.name === unique));
    expect(profile?.name).toBe("Frac example aliases");
    profileId = profile!.id;

    const other = await browser.newContext({ baseURL });
    try {
      const secondPage = await other.newPage();
      await secondPage.goto("/");
      await secondPage.locator('input[type="file"]').first().setInputFiles({
        name: "second-alias-logger.csv", mimeType: "text/csv", buffer: data,
      });
      const second = secondPage.getByRole("dialog", { name: /second-alias-logger.csv/ });
      await expect(second.getByText(/Matching CSV mapping: Frac example aliases/)).toBeVisible();
      await expect(second.getByRole("textbox", { name: "Canonical name for TR_PRESS" })).toHaveValue("Treating_Pressure");
      await expect(second.getByRole("textbox", { name: "Target unit for TR_PRESS" })).toHaveValue("psi");
      await expect(second.getByRole("button", { name: "Apply suggested mappings", exact: true })).toBeDisabled();
      await second.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(second.getByRole("checkbox", { name: "Slurry_Rate", exact: true })).toBeVisible({ timeout: 30_000 });
    } finally {
      await other.close();
    }
  } finally {
    if (profileId) await request.delete(`/api/csv-mappings/${profileId}`);
  }
});
