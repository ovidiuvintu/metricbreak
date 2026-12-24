import { expect, test } from "@playwright/test";

test("opening another well closes the previous well and preserves its independent treatment", async ({ page, request }, testInfo) => {
  test.setTimeout(90_000);
  const opened = await request.get("/api/projects/open");
  expect(opened.ok()).toBe(true);
  for (const well of await opened.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${well.projectId}/close`)).ok()).toBe(true);
  }
  expect((await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } })).ok()).toBe(true);
  const makeWell = async (projectName: string) => {
    const response = await request.post("/api/projects", { data: { projectName } });
    expect(response.ok()).toBe(true);
    return await response.json() as { projectId: string };
  };
  const a = await makeWell("Eagle Ford A");
  const b = await makeWell("Eagle Ford B");
  const imported = await request.post("/api/sessions", { multipart: {
    file: { name: "Treatment01.csv", mimeType: "text/csv", buffer: Buffer.from("Timestamp,Pressure\n2026-12-20T11:00:00Z,100\n2026-12-20T11:00:01Z,200\n2026-12-20T11:00:02Z,300\n") },
  } });
  expect(imported.ok()).toBe(true);
  const { recordingId, sessionId } = await imported.json();
  expect((await request.post(`/api/projects/${a.projectId}/recordings/${recordingId}`)).ok()).toBe(true);
  await request.delete(`/api/sessions/${sessionId}`);
  expect((await request.post(`/api/projects/${a.projectId}/activate`)).ok()).toBe(true);

  await page.addInitScript(() => localStorage.setItem("metricbreak-engineering-domain", "frac"));
  await page.goto("/");
  await expect(page.getByRole("button", { name: /^Well - Eagle Ford A/ })).toBeVisible();
  await page.getByRole("button", { name: "Stage investigations", exact: true }).click();
  const tree = page.getByRole("region", { name: "Eagle Ford A", exact: true });
  await expect(tree.getByRole("button", { name: "Treatment01", exact: true })).toBeVisible();
  await tree.getByRole("button", { name: "Expand treatment Treatment01", exact: true }).click();
  await expect(tree.getByText("Investigations (0)", { exact: true })).toBeVisible();
  await tree.getByRole("button", { name: "Treatment01", exact: true }).click();
  await expect(page.getByText("Current sample: 0")).toBeVisible();

  await page.getByRole("button", { name: "Wells", exact: true }).click();
  await page.getByRole("button", { name: "Open well", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Well - Eagle Ford B/ })).toBeVisible();
  await expect.poll(async () => (await (await request.get("/api/projects/open")).json()).map((well: { projectId: string }) => well.projectId)).toEqual([b.projectId]);

  await page.getByRole("button", { name: "Stage investigations", exact: true }).click();
  await expect(page.getByRole("region", { name: "Eagle Ford A", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Wells", exact: true }).click();
  await page.getByRole("button", { name: "Open well", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Well - Eagle Ford A/ })).toBeVisible();
  await page.getByRole("button", { name: "Stage investigations", exact: true }).click();
  await expect(page.getByRole("region", { name: "Eagle Ford A", exact: true }).getByRole("button", { name: "Treatment01", exact: true })).toBeVisible();
});
