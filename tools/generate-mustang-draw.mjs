// Node.js 24+; same deterministic generator as the offline demo launcher.
// Usage: node tools/generate-mustang-draw.mjs <new-output-directory>
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { generateMustangTreatment, mustangSchedule, mustangWells, mustangChannels } from "../src/MetricBreak.Web/src/features/demo/mustangDrawData.ts";
import { createMustangDemoProfile, mustangCalculations, mustangBreakpoint } from "../src/MetricBreak.Web/src/features/demo/mustangDrawProfile.ts";
const out = resolve(process.argv[2] ?? "mustang-draw-demo");
mkdirSync(out, { recursive: false });
const csvPath = join(out, "treatments");
mkdirSync(csvPath);
const manifest = [];
const truth = [];
const rules = createMustangDemoProfile();
const json = (name, data) => writeFileSync(join(out, name), JSON.stringify(data, null, 2) + "\n");
const expected = {
  "dry-fr": ["Dry FR feeder interruption"],
  "biocide": ["Biocide delivery interruption"],
  "sand-surge": ["Blender sand surge", "High treating pressure while pumping"],
  "frozen-rows": ["Missing rows", "Frozen telemetry row"],
  "offset-pressure": ["Elevated annulus pressure while shut in"],
};
for (const t of mustangSchedule()) {
  const { csv, samples, evidence, events } = generateMustangTreatment(t);
  const lines = csv.split("\n");
  const header = lines.findIndex(line => line.startsWith("Timestamp,Treating"));
  const data = lines.slice(header + 2, header + 2 + samples).map(line => line.split(","));
  assert.equal(data.length, t.seconds - (t.issue === "frozen-rows" ? 4 : 0));
  assert.ok(data.every(row => row.length === 25 && row.slice(1).every(v => v !== "" && Number.isFinite(Number(v)))));
  assert.equal(new Set(data.map(row => row[0])).size, data.length);
  assert.ok(events.every(([at]) => data.some(row => Date.parse(row[0]) === t.startMs + at * 1000)));
  // Independent fixture validation of the exact exported values; not the .NET scan.
  const index = Object.fromEntries(mustangChannels.map(([name], i) => [name, i + 1]));
  const matched = new Map();
  for (const rule of rules) {
    if (rule.kind !== "Condition") continue;
    const compare = (a, op, b) => op === "GreaterThan" ? a > Number(b) : a < Number(b);
    let start = null;
    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      const hit = compare(+row[index[rule.channelName]], rule.operator, rule.threshold) &&
        compare(+row[index[rule.gate.channelName]], rule.gate.operator, rule.gate.threshold);
      if (!hit) { start = null; continue; }
      start ??= i;
      if (Date.parse(row[0]) - Date.parse(data[start][0]) >= +rule.holdSeconds * 1000) {
        matched.set(rule.name, { firstSequence: start, confirmedSequence: i, firstTimestamp: data[start][0] }); break;
      }
    }
  }
  let gapCount = 0, frozenStart = null, maxFrozen = 0, run = 1;
  for (let i = 1; i < data.length; i++) {
    const gap = Date.parse(data[i][0]) - Date.parse(data[i-1][0]);
    if (gap > 1000) { gapCount += gap / 1000 - 1; if (!matched.has("Missing rows")) matched.set("Missing rows", { firstSequence: i, firstTimestamp: data[i][0] }); }
    if (gap === 1000 && data[i].slice(1).join(",") === data[i-1].slice(1).join(",")) {
      run++; if (run > maxFrozen) { maxFrozen = run; frozenStart = i - run + 1; }
    } else run = 1;
  }
  if (maxFrozen >= 31) matched.set("Frozen telemetry row", { firstSequence: frozenStart, firstTimestamp: data[frozenStart][0] });
  const required = t.issue ? expected[t.issue] : [];
  assert.ok(required.every(name => matched.has(name)), t.filename + ": expected " + required + " got " + [...matched.keys()]);
  assert.ok(t.issue || matched.size === 0, t.filename + ": unexpected findings " + [...matched.keys()]);
  if (t.issue === "frozen-rows") { assert.equal(gapCount, 4); assert.equal(maxFrozen, 195); }
  if (t.issue === "sand-surge") assert.ok(evidence.firstPressureMatch < 4385);
  writeFileSync(join(csvPath, t.filename), csv);
  manifest.push({ ...t, startUtc: new Date(t.startMs).toISOString(), samples, sha256: createHash("sha256").update(csv).digest("hex"), evidence });
  if (t.issue) truth.push({ filename: t.filename, issue: t.issue, findings: Object.fromEntries(matched), evidence,
    ...(t.issue === "frozen-rows" ? { missingRows: gapCount, frozenRows: maxFrozen } : {}) });
}
assert.equal(manifest.length, 48);
assert.equal(truth.length, 5);
json("mustang_draw_stage_schedule.json", { synthetic: true, wells: mustangWells, treatments: manifest });
json("mustang_draw_events.json", { plantedExceptions: truth });
json("mustang_draw_calculated_channels.json", mustangCalculations());
json("mustang_draw_triage_rules.json", rules);
json("mustang_draw_breakpoints.json", [mustangBreakpoint]);
json("mustang_draw_forensics_preset.json", { schemaVersion: 1, name: "Mustang Draw demo", calculatedChannels: mustangCalculations(), breakpoints: [mustangBreakpoint], anomalyScans: [] });
console.log(`Verified ${manifest.length} CSVs; ${truth.length} flagged, 43 clean under independent fixture checks; ${manifest.reduce((sum, x) => sum + x.samples, 0)} samples.`);
console.log(JSON.stringify(truth, null, 2));
