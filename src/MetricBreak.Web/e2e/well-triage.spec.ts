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
  const matrix = page.getByRole("table", { name: "Well treatment QA/QC results" });
  const flagged = matrix.getByRole("row").filter({ has: page.getByRole("button", { name: "Treatment09", exact: true }) });
  await expect(flagged.getByText("Review", { exact: true })).toBeVisible();
  await flagged.getByRole("button", { name: /duplicate timestamp groups/i }).click();
  await expect(page.getByText("Current sample: 2")).toBeVisible({ timeout: 30_000 });

  await page.getByRole("button", { name: "Well Triage", exact: true }).click();
  await expect(page.getByText("10/10 processed", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Manual file triage", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Manual file triage", exact: true })).toHaveAttribute("aria-selected", "true");
});
