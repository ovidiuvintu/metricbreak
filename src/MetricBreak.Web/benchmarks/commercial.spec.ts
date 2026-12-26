import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { cpus, totalmem, platform, release } from "node:os";
import { performance } from "node:perf_hooks";
import { generate, sha, samples, channels } from "./workload";

const count = Number(process.env.METRICBREAK_BENCH_TREATMENTS ?? "1");
if (![1, 10, 40, 60, 100].includes(count)) throw new Error("Choose 1, 10, 40, 60 or 100 treatments.");

test("commercial workload: bulk intake, scan, evidence and replay", async ({ page, request }, info) => {
  const folder = info.outputPath("treatments");
  const answer = generate(folder, count);
  const report: Record<string, unknown> = { count, samplesPerTreatment: samples, channels: channels.length,
    hardware: { platform: platform(), release: release(), cpu: cpus()[0]?.model, logicalCpus: cpus().length, ramBytes: totalmem() },
    timingsMs: {}, browserHeap: {}, outcome: "failed" };
  const timings = report.timingsMs as Record<string, number>;
  const heap = report.browserHeap as Record<string, unknown>;
  const cdp = await page.context().newCDPSession(page);
  const measure = async (name: string, action: () => Promise<void>) => {
    const start = performance.now();
    await action();
    timings[name] = performance.now() - start;
    heap[name] = await cdp.send("Runtime.getHeapUsage");
  };
  writeFileSync(info.outputPath("answer-key.json"), JSON.stringify(answer, null, 2));
  try {
    expect((await request.put("/api/projects/location", { data: { folder: info.outputPath("workspace") } })).ok()).toBe(true);
    const create = await request.post("/api/projects", { data: { projectName: "Benchmark well" } });
    expect(create.ok()).toBe(true);
    const { projectId } = await create.json();
    expect((await request.post(`/api/projects/${projectId}/activate`)).ok()).toBe(true);
    await page.addInitScript(() => localStorage.setItem("metricbreak-engineering-domain", "frac"));
    await page.goto("/");
    await expect(page.getByRole("button", { name: /^Well - Benchmark well/ })).toBeVisible();
    heap.baseline = await cdp.send("Runtime.getHeapUsage");
    await page.getByRole("button", { name: "Treatments", exact: true }).click();
    await page.getByRole("button", { name: "Bulk import treatments", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Import treatments" });
    await measure("mappingPreview", async () => {
      await dialog.getByLabel("Select folder").setInputFiles(folder);
      await expect(dialog.getByRole("button", { name: `Import ${count} ${count === 1 ? "file" : "files"}`, exact: true })).toBeEnabled({ timeout: 120_000 });
    });
    await measure("bulkImport", async () => {
      await dialog.getByRole("button", { name: `Import ${count} ${count === 1 ? "file" : "files"}`, exact: true }).click();
      await expect(dialog.getByText(`${count} imported · 0 skipped · 0 failed`, { exact: true })).toBeVisible({ timeout: 600_000 });
    });
    await dialog.getByRole("button", { name: "Review in Well QA/QC" }).click();
    const scan = page.getByRole("button", { name: "Scan well", exact: true });
    await expect(page.getByText(`${count} treatments`, { exact: true })).toBeVisible();
    for (const label of ["firstScan", "repeatScan"]) {
      await measure(label, async () => {
        await scan.click();
        await expect(page.getByText(`${count}/${count} processed`, { exact: true })).toBeVisible({ timeout: 600_000 });
        await expect(scan).toBeEnabled();
      });
      const matrix = page.getByRole("table", { name: "Well treatment QA/QC results" });
      for (const item of answer) {
        const row = matrix.getByRole("row").filter({ has: page.getByRole("button", { name: item.name, exact: true }) });
        await expect(row.getByText(item.duplicate ? "Review" : "No findings", { exact: true })).toBeVisible();
        await expect(row.getByRole("button", { name: /duplicate timestamp groups/i })).toHaveCount(item.duplicate ? 1 : 0);
      }
    }
    for (let cycle = 0; cycle < 3; cycle++) {
      await measure(`openEvidence${cycle}`, async () => {
        const row = page.getByRole("row").filter({ has: page.getByRole("button", { name: answer[0].name, exact: true }) });
        await row.getByRole("button", { name: /duplicate timestamp groups/i }).click();
        await expect(page.getByText("Current sample: 2")).toBeVisible({ timeout: 60_000 });
      });
      await measure(`step${cycle}`, async () => {
        await page.getByRole("button", { name: "Step forward", exact: true }).click();
        await expect(page.getByText("Current sample: 3")).toBeVisible();
      });
      await page.getByRole("button", { name: "Well Triage", exact: true }).click();
      await expect(scan).toBeEnabled();
    }
    if (count > 1) {
      await scan.click();
      const cancel = page.getByRole("button", { name: "Cancel scan" });
      await measure("cancelScan", async () => {
        await cancel.click();
        await expect(cancel).toBeHidden();
        await expect(scan).toBeEnabled();
      });
      await expect(page.getByText(/Partial scan/)).toBeVisible();
    }
    await measure("closeWell", async () => {
      await page.getByRole("button", { name: /^Well - Benchmark well/ }).click();
      await page.getByRole("menuitem", { name: "Close well…" }).click();
      await page.getByRole("dialog", { name: "Close well?" }).getByRole("button", { name: "Close well", exact: true }).click();
      await expect.poll(async () => (await (await request.get("/api/projects/open")).json()).length).toBe(0);
    });
    for (const item of answer) expect(sha(item.path)).toBe(item.sha256);
    report.outcome = "passed";
  } finally {
    writeFileSync(info.outputPath("benchmark-report.json"), JSON.stringify(report, null, 2));
    await cdp.detach();
  }
});
