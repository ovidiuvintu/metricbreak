import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generateMustangTreatment, mustangChannels, mustangSchedule } from "../src/features/demo/mustangDrawData.ts";
import { createMustangDemoProfile, mustangCalculations } from "../src/features/demo/mustangDrawProfile.ts";
import { rulesFromDrafts } from "../src/features/triage/triageRules.ts";
import type { TriageScan } from "../src/features/triage/triageApi.ts";
import type { CreateSessionResponse } from "../src/features/recordings/recordingTypes.ts";
import type { ChannelMetadata } from "../src/features/recordings/channelMetadata.ts";

test("Mustang Draw: all 48 raw recordings use real QA/QC rule evaluation and five flag", async ({ request }, info) => {
  test.setTimeout(300_000);
  const folder = info.outputPath("mustang-draw");
  mkdirSync(folder, { recursive: true });
  const schedule = mustangSchedule();
  for (const treatment of schedule) writeFileSync(join(folder, treatment.filename), generateMustangTreatment(treatment).csv);
  const parsed = rulesFromDrafts(createMustangDemoProfile());
  if ("error" in parsed) throw new Error(parsed.error);
  const response = await request.post("/api/triage/scans", { data: { folderPath: folder, rules: parsed.rules }, timeout: 240_000 });
  expect(response.ok(), (await response.text()).slice(0, 1000)).toBe(true);
  const scan = await response.json() as TriageScan;
  expect(scan.truncated).toBe(false);
  expect(scan.files).toHaveLength(48);
  expect(scan.files.filter(f => (f.matchedRuleCount ?? 0) > 0).map(f => f.fileName).sort())
    .toEqual(schedule.filter(t => t.issue).map(t => t.filename).sort());
  for (const file of scan.files) {
    expect(file.status, file.fileName + " " + file.error).toBe("Scanned");
    expect(file.channels.map(c => c.name).sort()).toEqual(mustangChannels.map(c => c[0]).sort());
    expect(file.ruleResults?.length).toBe(parsed.rules.length);
    expect(file.ruleResults?.some(r => r.status === "NotApplicable")).toBe(false);
  }
  const freeze = scan.files.find(f => f.fileName === "Mustang_Draw_4H_Stage_04.csv");
  expect(freeze?.timestampQuality?.missingTimestampCount).toBe(4);
  expect(freeze?.ruleResults?.filter(r => r.status === "Matched").map(r => r.name)).toEqual(expect.arrayContaining(["Missing rows", "Frozen telemetry row"]));
  expect(scan.manifestId).toBeTruthy();
  const report = await request.get(`/api/triage/manifests/${scan.manifestId}/report.html`);
  expect(report.ok()).toBe(true);
  const html = await report.text();
  expect((html.match(/data-verdict="exception"/g) ?? []).length).toBe(5);
  expect((html.match(/data-verdict="clear"/g) ?? []).length).toBe(43);
  expect((html.match(/<article id="treatment-/g) ?? []).length).toBe(5);
  const selected = schedule.find(t => t.issue === "dry-fr")!;
  const created = await request.post("/api/sessions", { multipart: {
    file: { name: selected.filename, mimeType: "text/csv", buffer: Buffer.from(generateMustangTreatment(selected).csv) },
    calculatedChannels: JSON.stringify(mustangCalculations()),
  } });
  expect(created.status(), (await created.text()).slice(0, 1000)).toBe(201);
  const session = await created.json() as CreateSessionResponse;
  try {
    const channelsResponse = await request.get(`/api/sessions/${session.sessionId}/channels`);
    expect(channelsResponse.ok()).toBe(true);
    const channels = await channelsResponse.json() as ChannelMetadata[];
    expect(channels.map(c => c.name).sort()).toEqual([...mustangChannels.map(c => c[0]), ...mustangCalculations().map(c => c.name)].sort());
  } finally {
    await request.delete(`/api/sessions/${session.sessionId}`);
  }
});
