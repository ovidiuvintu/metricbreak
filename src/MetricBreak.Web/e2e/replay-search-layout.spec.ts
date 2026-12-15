/// <reference lib="dom" />

import { expect, test } from "@playwright/test";

const noticeText = "No enabled breakpoints. Add or enable a breakpoint to find a hit.";

test("next-hit notices do not resize or move the chart and replay controls", async ({ page, request }, testInfo) => {
  const projects = await request.get("/api/projects/open");
  expect(projects.ok()).toBe(true);
  for (const project of await projects.json() as { projectId: string }[]) {
    expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
  }
  expect((await request.put("/api/projects/location", { data: { folder: testInfo.outputPath("workspace") } })).ok()).toBe(true);
  await page.goto("/");
  await page.locator('input[type="file"]').first().setInputFiles({
    name: "search-layout.csv", mimeType: "text/csv", buffer: Buffer.from([
      "Timestamp,Pressure", ...Array.from({ length: 20 }, (_, sequence) =>
        `2026-11-22T10:00:${String(sequence).padStart(2, "0")}Z,${100 + sequence}`),
    ].join("\n")),
  });
  const chooser = page.getByRole("dialog", { name: "Choose a project" });
  await chooser.getByRole("textbox", { name: "New project name" }).fill("Search layout project");
  await chooser.getByRole("button", { name: "Create project" }).click();
  const wizard = page.getByRole("dialog", { name: /search-layout\.csv/ });
  const timestamp = wizard.getByRole("combobox", { name: "Timestamp column", exact: true });
  if (await timestamp.isVisible()) await wizard.getByRole("button", { name: "Continue", exact: true }).click();
  await wizard.getByRole("checkbox", { name: "Pressure", exact: true }).check();
  await wizard.getByRole("button", { name: "Configure breakpoints", exact: true }).click();
  await wizard.getByRole("button", { name: "Continue", exact: true }).click();
  await wizard.getByRole("button", { name: /^Debug/ }).click();
  await expect(page.getByText("Current sample: 0")).toBeVisible();
  const nextHit = page.getByRole("button", { name: "Find next hit", exact: true });
  const plot = page.locator('[data-chart-plot="true"]');
  await expect(plot).toBeVisible();
  await expect(nextHit).toBeEnabled();
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();

  await page.evaluate(() => {
    const plot = document.querySelector<HTMLElement>('[data-chart-plot="true"]');
    const button = [...document.querySelectorAll("button")].find(element => element.textContent?.trim() === "Find next hit");
    if (!plot || !button) throw new Error("Replay chart and controls must be mounted");
    const bounds = () => [plot, button].flatMap(element => {
      const rect = element.getBoundingClientRect();
      return [rect.x, rect.y, rect.width, rect.height];
    });
    const state = window as Window & { replayLayout?: { initial: number[]; maximumShift: number; frames: number; stop: boolean } };
    const measurement = state.replayLayout = { initial: bounds(), maximumShift: 0, frames: 0, stop: false };
    const measure = () => {
      bounds().forEach((value, index) => {
        measurement.maximumShift = Math.max(measurement.maximumShift, Math.abs(value - measurement.initial[index]));
      });
      measurement.frames++;
      if (!measurement.stop) requestAnimationFrame(measure);
    };
    requestAnimationFrame(measure);
  });

  let finishRequest: (() => void) | undefined;
  let requests = 0;
  await page.route("**/api/sessions/*/continue", async route => {
    const response = await route.fetch();
    requests++;
    await new Promise<void>(resolve => { finishRequest = resolve; });
    await route.fulfill({ response });
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    await nextHit.click();
    await expect.poll(() => requests).toBe(attempt + 1);
    await expect(nextHit).toBeDisabled();
    finishRequest!();
    await expect(page.getByRole("alert").filter({ hasText: noticeText })).toBeVisible();
    await expect(nextHit).toBeEnabled();
    await expect(page.getByText("Current sample: 0")).toBeVisible();
  }
  const notice = page.getByRole("alert").filter({ hasText: noticeText });
  await notice.getByRole("button", { name: "Close", exact: true }).click();
  await expect(notice).toBeHidden();
  const result = await page.evaluate(async () => {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const measurement = (window as Window & { replayLayout?: { maximumShift: number; frames: number; stop: boolean } }).replayLayout;
    if (!measurement) throw new Error("Layout measurement was not started");
    measurement.stop = true;
    return { maximumShift: measurement.maximumShift, frames: measurement.frames };
  });
  expect(result.frames).toBeGreaterThan(2);
  expect(result.maximumShift).toBeLessThanOrEqual(1);
});
