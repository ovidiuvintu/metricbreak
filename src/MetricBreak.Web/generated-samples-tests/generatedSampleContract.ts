import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseForensicsPreset } from "../src/features/recordings/forensicsPreset.ts";

type HitWindow = readonly [first: number, last: number];
type Windows = Readonly<Record<string, HitWindow>>;
export interface ScenarioCheck {
  id: string;
  domain: "fracturing" | "chromatography";
  nominalSamples: number;
  recordedSamples: number;
  intervalMilliseconds: number;
  stageCount: number;
  eventCount: number;
  windows: Windows;
}

const frac = (id: string, windows: Windows = {}, nominalSamples = 10_800, recordedSamples = nominalSamples): ScenarioCheck =>
  ({ id, domain: "fracturing", nominalSamples, recordedSamples, intervalMilliseconds: 1000, stageCount: 8, eventCount: 1, windows });
const hplc = (id: string, windows: Windows = {}, runs = 2): ScenarioCheck =>
  ({ id, domain: "chromatography", nominalSamples: runs * 4500, recordedSamples: runs * 4500,
    intervalMilliseconds: 200, stageCount: runs * 5, eventCount: runs * 2, windows });

const pump: Windows = { "Pump trip": [3600, 3719] };
const cavitation: Windows = { "Blender suction cavitation": [2400, 2459] };
const screenout: Windows = { "Screenout signature": [7200, 7319], "Over-pressure demonstration limit": [7240, 7319] };
const fracRuleNames = ["Pump trip", "Blender suction cavitation", "Screenout signature", "Over-pressure demonstration limit", "Extreme pressure reading"];
const hplcRuleNames = ["High column pressure", "Low pump flow", "Temperature excursion", "Unexpected solvent composition"];

// These checkpoints intentionally live outside the generator and its answer keys.
// A mistakenly shifted fault and answer key must not silently shift this contract.
export const scenarioChecks: ScenarioCheck[] = [
  frac("frac-clean"),
  frac("frac-pump-trip", pump),
  frac("frac-screenout", screenout),
  frac("frac-cavitation", cavitation),
  frac("frac-data-quality", { "Extreme pressure reading": [1800, 1800], "Over-pressure demonstration limit": [1800, 1800] }, 10_800, 10_785),
  frac("frac-multiple-faults", { ...cavitation, ...pump, ...screenout }),
  frac("frac-extended", {}, 28_800),
  hplc("hplc-reference"),
  hplc("hplc-instrument-faults", { "High column pressure": [1000, 1004], "Low pump flow": [1800, 1859],
    "Temperature excursion": [6000, 6149], "Unexpected solvent composition": [7000, 7119] }),
  hplc("hplc-repeated-injections", {}, 4),
];

interface AnswerKey {
  schemaVersion: number;
  scenarioId: string;
  nominalGridSamples: number;
  recordedSamples: number;
  intervalMilliseconds: number;
  startTimestampUtc: string;
  recordingSha256: string;
  events: {
    breakpointName?: string | null;
    firstRecordedSequence?: number | null;
    lastRecordedSequence?: number | null;
    expectedFirstHitSequence?: number | null;
  }[];
  rulesExpectedNeverToMatch: string[];
}

export function loadGeneratedSample(outputRoot: string, spec: ScenarioCheck) {
  const domainRoot = join(outputRoot, spec.domain);
  const csvPath = join(domainRoot, "recordings", spec.id + ".csv");
  const presetPath = join(domainRoot, "presets", spec.id + ".json");
  const keyPath = join(domainRoot, "answer-keys", spec.id + ".truth.json");
  const csv = readFileSync(csvPath);
  const key = JSON.parse(readFileSync(keyPath, "utf8")) as AnswerKey;

  assert.equal(key.schemaVersion, 1);
  assert.equal(key.scenarioId, spec.id);
  assert.equal(key.nominalGridSamples, spec.nominalSamples);
  assert.equal(key.recordedSamples, spec.recordedSamples);
  assert.equal(key.intervalMilliseconds, spec.intervalMilliseconds);
  assert.equal(Date.parse(key.startTimestampUtc), Date.parse("2026-11-22T14:00:00Z"));
  assert.equal(createHash("sha256").update(csv).digest("hex").toUpperCase(), key.recordingSha256.toUpperCase());

  // The generator's fixed channel names/units never contain CSV delimiters.
  const [header, unitRow] = csv.toString("utf8").split(/\r?\n/, 2);
  const [timestamp, ...recordedNames] = header.split(",");
  assert.equal(timestamp, "Timestamp");
  const [, ...units] = unitRow.split(",");
  assert.equal(units.length, recordedNames.length);
  assert.ok(units.every(unit => /^\[.+\]$/.test(unit)));
  const unitByName = new Map(recordedNames.map((name, index) => [name, units[index].slice(1, -1)]));

  // Exercise the actual production parser; don't invent a second preset schema.
  const preset = parseForensicsPreset(readFileSync(presetPath, "utf8"), recordedNames);
  assert.equal(preset.name, spec.id);
  const ruleNames = spec.domain === "fracturing" ? fracRuleNames : hplcRuleNames;
  assert.deepEqual(preset.breakpoints.map(rule => rule.name).sort(), [...ruleNames].sort());
  assert.deepEqual([...key.rulesExpectedNeverToMatch].sort(), ruleNames.filter(name => !spec.windows[name]).sort());
  const keyWindows = Object.fromEntries(key.events.filter(event => event.breakpointName != null).map(event => {
    assert.equal(event.expectedFirstHitSequence, event.firstRecordedSequence);
    return [event.breakpointName!, [event.firstRecordedSequence, event.lastRecordedSequence]];
  }));
  assert.deepEqual(keyWindows, spec.windows);

  return { csv, csvPath, presetPath, preset, unitByName, recordedNames };
}
