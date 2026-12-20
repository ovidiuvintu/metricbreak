import { expect, test, type APIRequestContext, type APIResponse, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadGeneratedSample, scenarioChecks, type ScenarioCheck } from "./generatedSampleContract.ts";
import { bindPresetBreakpoints } from "../src/features/recordings/forensicsPreset.ts";
import type { AnomalyScanResult } from "../src/features/recordings/anomalyScanTypes.ts";
import type { BreakpointHitsResponse } from "../src/features/recordings/breakpointApi.ts";
import type { ChannelMetadata } from "../src/features/recordings/channelMetadata.ts";
import type { CreateSessionResponse } from "../src/features/recordings/recordingTypes.ts";
import type { SessionState } from "../src/features/recordings/sessionTypes.ts";
import type { TypedChannelValues } from "../src/features/recordings/typedChannelTypes.ts";

const generator = fileURLToPath(new URL("../../../tools/MetricBreak.SampleGenerator/MetricBreak.SampleGenerator.csproj", import.meta.url));
const firstTimestamp = BigInt(Date.parse("2026-11-22T14:00:00Z")) * 1_000_000n;

function generate(spec: ScenarioCheck, testInfo: TestInfo) {
  // Each test gets its own output directory. Never modify samples/, the archive,
  // or customer files. The npm script builds the generator before Playwright starts.
  const output = testInfo.outputPath("generated");
  execFileSync("dotnet", ["run", "--project", generator, "--no-build", "--", "--scenario", spec.id, "--output", output],
    { timeout: 60_000, stdio: "pipe" });
  return loadGeneratedSample(output, spec);
}

async function json<T>(response: APIResponse, status = 200): Promise<T> {
  const body = await response.text();
  expect(response.status(), response.url() + "\n" + body.slice(0, 1000)).toBe(status);
  return JSON.parse(body) as T;
}

interface RangeResponse {
  totalSamples: number;
  samples: {
    sequence: number;
    timestampNanoseconds: string;
    channels: Partial<Record<string, number | null>>;
    typedChannels: TypedChannelValues;
  }[];
  discontinuities: { classification: string; previousSequence: number; nextSequence: number; observedIntervalNanoseconds: string }[];
}
interface ContinueResult {
  executed: boolean;
  hitBreakpoint: boolean;
  reachedEndOfRecording: boolean;
  reachedStartOfRecording: boolean;
  stop: { sequence: number; hits: { breakpointId: string }[] } | null;
  session: SessionState;
}

async function range(request: APIRequestContext, path: string, start: number, count: number) {
  const data = await json<RangeResponse>(await request.get(`${path}/samples?start=${start}&count=${count}`));
  expect(data.samples.map(row => row.sequence)).toEqual(Array.from({ length: count }, (_, i) => start + i));
  return data;
}

function expectMissing(sample: RangeResponse["samples"][number], channelId: string) {
  // Missing values are absent from the numeric compatibility projection.
  // The typed response must still explicitly contain the missing channel.
  expect(sample.channels).not.toHaveProperty(channelId);
  expect(sample.typedChannels[channelId]).toEqual({ valueType: "Missing", value: null });
}

async function checkDataQuality(request: APIRequestContext, path: string, channel: (name: string) => string) {
  const missing = await range(request, path, 3999, 32);
  const suction = channel("Suction_Pressure_psi");
  expect(typeof missing.samples[0].channels[suction]).toBe("number");
  for (const row of missing.samples.slice(1, 31)) expectMissing(row, suction);
  expect(typeof missing.samples[31].channels[suction]).toBe("number");

  const held = await range(request, path, 2999, 121);
  const temperature = channel("Wellhead_Temp_F");
  const anchor = held.samples[0].channels[temperature];
  expect(typeof anchor).toBe("number");
  expect(held.samples.slice(1).map(row => row.channels[temperature])).toEqual(Array(120).fill(anchor));

  const gap = await range(request, path, 4859, 2);
  expect(BigInt(gap.samples[1].timestampNanoseconds) - BigInt(gap.samples[0].timestampNanoseconds)).toBe(16_000_000_000n);
  expect(gap.discontinuities).toContainEqual(expect.objectContaining({
    classification: "RecordingGap", previousSequence: 4859, nextSequence: 4860, observedIntervalNanoseconds: "16000000000",
  }));
  const derivative = channel("Pressure_Rate_of_Change_psi_sec");
  expectMissing(gap.samples[1], derivative);
  const duplicate = await range(request, path, 6644, 2);
  expect(duplicate.samples[1].timestampNanoseconds).toBe(duplicate.samples[0].timestampNanoseconds);
  expectMissing(duplicate.samples[1], derivative);

  // Missing values/gaps are concrete evidence, not a statistical diagnosis.
  const before = await json<SessionState>(await request.get(path));
  const dropout = await json<AnomalyScanResult>(await request.post(`${path}/anomaly-scan`, {
    data: { sensitivity: "Balanced", anomalyType: "Dropout", channelId: suction, maximumSuggestions: 100 },
  }));
  expect(dropout.samplesAnalyzed).toBe(10_785);
  expect(dropout.suggestions).toContainEqual(expect.objectContaining({
    scope: "Channel", channelId: suction, type: "Dropout", startSequence: 4000, endSequence: 4029,
    evidenceType: "ChannelDropoutEvidence", evidence: expect.objectContaining({ invalidSampleCount: 30 }),
  }));
  const recording = await json<AnomalyScanResult>(await request.post(`${path}/anomaly-scan`, {
    data: { sensitivity: "Balanced", anomalyType: "Dropout", maximumSuggestions: 100 },
  }));
  expect(recording.suggestions).toContainEqual(expect.objectContaining({
    scope: "Recording", type: "Dropout", evidenceType: "RecordingGapEvidence",
    evidence: expect.objectContaining({ previousSequence: 4859, nextSequence: 4860, estimatedMissingSampleCount: 15 }),
  }));
  const after = await json<SessionState>(await request.get(path));
  expect(after.currentSample.sequence).toBe(before.currentSample.sequence);
  expect(after.currentSample.channels).toEqual(before.currentSample.channels);
}

async function checkHplcQuality(request: APIRequestContext, path: string, channel: (name: string) => string) {
  const uv = channel("UV_254_mAU");
  const held = await range(request, path, 2199, 101);
  const anchor = held.samples[0].channels[uv];
  expect(typeof anchor).toBe("number");
  expect(held.samples.slice(1).map(row => row.channels[uv])).toEqual(Array(100).fill(anchor));

  const uv280 = channel("UV_280_mAU");
  const missing = await range(request, path, 8299, 12);
  expect(typeof missing.samples[0].channels[uv280]).toBe("number");
  for (const row of missing.samples.slice(1, 11)) expectMissing(row, uv280);
  expect(typeof missing.samples[11].channels[uv280]).toBe("number");
  const dropout = await json<AnomalyScanResult>(await request.post(`${path}/anomaly-scan`, {
    data: { sensitivity: "Balanced", anomalyType: "Dropout", channelId: uv280, maximumSuggestions: 100 },
  }));
  expect(dropout.samplesAnalyzed).toBe(9000);
  expect(dropout.suggestions).toContainEqual(expect.objectContaining({
    scope: "Channel", channelId: uv280, type: "Dropout", startSequence: 8300, endSequence: 8309,
    evidenceType: "ChannelDropoutEvidence", evidence: expect.objectContaining({ invalidSampleCount: 10 }),
  }));
}

for (const spec of scenarioChecks) {
  test(`${spec.id}: real API import, native rules, complete hit windows and replay`, async ({ request }, testInfo) => {
    const sample = generate(spec, testInfo);
    const created = await json<CreateSessionResponse>(await request.post("/api/sessions", {
      multipart: {
        file: { name: spec.id + ".csv", mimeType: "text/csv", buffer: sample.csv },
        calculatedChannels: JSON.stringify(sample.preset.calculatedChannels),
      },
    }), 201);
    const path = `/api/sessions/${created.sessionId}`;
    try {
      expect(created.sampleCount).toBe(spec.recordedSamples);
      expect(created.warnings ?? []).toEqual([]);
      const channels = await json<ChannelMetadata[]>(await request.get(`${path}/channels`));
      expect(channels.map(item => item.name).sort()).toEqual([
        ...sample.recordedNames, ...sample.preset.calculatedChannels.map(item => item.name),
      ].sort());
      for (const item of channels) {
        expect(item.valueType).toBe("Numeric");
        expect(item.unit).toBe(sample.unitByName.get(item.name) ?? sample.preset.calculatedChannels.find(c => c.name === item.name)?.unit);
      }
      const channel = (name: string) => {
        const item = channels.find(candidate => candidate.name === name);
        if (!item) throw new Error("Missing API channel: " + name);
        return item.channelId;
      };
      const timeline = await json<{ stages: { sampleSequence: number }[]; events: { sampleSequence: number }[] }>(
        await request.get(`${path}/timeline`));
      expect(timeline.stages).toHaveLength(spec.stageCount);
      expect(timeline.events).toHaveLength(spec.eventCount);
      expect(timeline.stages[0].sampleSequence).toBe(0);
      expect(timeline.events.at(-1)?.sampleSequence).toBe(spec.recordedSamples - 1);
      const start = await range(request, path, 0, 1);
      const end = await range(request, path, spec.recordedSamples - 1, 1);
      expect(BigInt(start.samples[0].timestampNanoseconds)).toBe(firstTimestamp);
      expect(BigInt(end.samples[0].timestampNanoseconds)).toBe(firstTimestamp + BigInt(spec.nominalSamples - 1) * BigInt(spec.intervalMilliseconds) * 1_000_000n);

      const calculationRows = (await range(request, path, 1799, 2)).samples;
      const current = calculationRows[1].channels;
      const value = (name: string) => {
        const n = current[channel(name)];
        if (typeof n !== "number" || !Number.isFinite(n)) throw new Error("Missing calculated value: " + name);
        return n;
      };
      if (spec.domain === "fracturing") {
        expect(value("Hydraulic_Horsepower_HHP")).toBeCloseTo(value("Treating_Pressure_psi") * value("Slurry_Rate_bpm") / 40.8, 8);
        expect(value("Proppant_Delivery_Rate_lb_min")).toBeCloseTo(value("Slurry_Rate_bpm") * 42 * value("Proppant_Conc_ppg"), 8);
        expect(value("Pressure_Rate_of_Change_psi_sec")).toBeCloseTo(value("Treating_Pressure_psi") - calculationRows[0].channels[channel("Treating_Pressure_psi")]!, 8);
      } else {
        expect(value("Flow_Deviation_mL_min")).toBeCloseTo(value("Pump_Flow_mL_min") - value("Pump_Flow_Setpoint_mL_min"), 8);
      }

      // Bind the portable preset through the production frontend binder,
      // creating the same real backend rules as the browser import wizard.
      const rules = bindPresetBreakpoints(sample.preset, channels);
      const ids = new Map<string, string>();
      for (const rule of rules) {
        const composite = rule.conditions.length > 1;
        const response = await json<{ breakpointId: string }>(await request.post(
          `${path}/breakpoints${composite ? "/composite" : ""}`, {
            data: composite ? { logicalOperator: rule.logicalOperator, conditions: rule.conditions } : rule.conditions[0],
          }), 201);
        ids.set(rule.name, response.breakpointId);
      }
      expect(new Set(ids.values()).size).toBe(rules.length);
      const hits = await json<BreakpointHitsResponse>(await request.get(`${path}/breakpoint-hits?from=0&to=${spec.recordedSamples}&maxHits=10000`));
      expect(hits.truncated).toBe(false);
      for (const hit of hits.hits) expect([...ids.values()]).toContain(hit.breakpointId);
      const seek = async (sequenceNumber: number) => {
        const moved = await json<{ session: SessionState }>(await request.post(`${path}/seek`, { data: { sequenceNumber } }));
        expect(moved.session.currentSample.sequence).toBe(sequenceNumber);
      };
      for (const [name, id] of ids) {
        const window = spec.windows[name];
        const expected = window ? Array.from({ length: window[1] - window[0] + 1 }, (_, i) => window[0] + i) : [];
        expect(hits.hits.filter(hit => hit.breakpointId === id).map(hit => hit.sampleSequence).sort((a, b) => a - b), name).toEqual(expected);

        // Navigate from both ends through the real replay API. The result must
        // agree with the full index AND the independent predeclared window.
        for (const direction of ["Forward", "Backward"] as const) {
          await seek(direction === "Forward" ? 0 : spec.recordedSamples - 1);
          const moved = await json<ContinueResult>(await request.post(`${path}/breakpoints/${id}/run`, { data: { direction } }));
          expect(moved.executed).toBe(true);
          expect(moved.hitBreakpoint, name + " " + direction).toBe(Boolean(window));
          if (window) {
            const sequence = window[direction === "Forward" ? 0 : 1];
            expect(moved.session.currentSample.sequence).toBe(sequence);
            expect(moved.stop?.sequence).toBe(sequence);
            expect(moved.stop?.hits.map(hit => hit.breakpointId)).toContain(id);
          } else {
            expect(moved.stop).toBeNull();
            expect(direction === "Forward" ? moved.reachedEndOfRecording : moved.reachedStartOfRecording).toBe(true);
          }
        }
      }

      if (spec.id === "frac-data-quality") await checkDataQuality(request, path, channel);
      if (spec.id === "hplc-instrument-faults") await checkHplcQuality(request, path, channel);
    } finally {
      const closed = await request.delete(path);
      expect(closed.status()).toBe(204);
    }
  });
}

async function openWithPreset(page: Page, spec: ScenarioCheck, testInfo: TestInfo, displayChannels: string[]) {
  const sample = generate(spec, testInfo);
  await page.goto("/");
  // Explicit wizard path is required for portable presets, not quick import.
  await page.getByRole("button", { name: "Recordings", exact: true }).click();
  await page.getByRole("button", { name: /^(Import recording|Import CSV)$/ }).first().click();
  await page.getByRole("dialog", { name: /Open a CSV/ }).locator('input[type="file"]').setInputFiles(sample.csvPath);
  const wizard = page.getByRole("dialog", { name: new RegExp(spec.id + "\\.csv") });
  await wizard.getByLabel("Choose forensics preset").setInputFiles(sample.presetPath);
  await expect(wizard.getByText(`${sample.preset.calculatedChannels.length} calculations and ${sample.preset.breakpoints.length} breakpoints will be created on import.`, { exact: false })).toBeVisible();
  await wizard.getByRole("button", { name: "Continue", exact: true }).click();
  for (const name of displayChannels) await wizard.getByRole("checkbox", { name, exact: true }).check();
  await wizard.getByRole("button", { name: "Configure breakpoints", exact: true }).click();
  await expect(wizard.getByText(`Breakpoints (${sample.preset.breakpoints.length})`, { exact: true })).toBeVisible();
  await wizard.getByRole("button", { name: "Continue", exact: true }).click();
  await wizard.getByRole("button", { name: /^Debug/ }).click();
  await expectSample(page, 0);
  await page.getByRole("tab", { name: "Breakpoints", exact: true }).click();
}
async function expectSample(page: Page, sample: number) {
  await expect(page.getByText(new RegExp(`^Current sample: ${sample.toLocaleString("en-US")}\\b`))).toBeVisible();
}
async function navigate(page: Page, label: RegExp, sample: number) {
  // A hit may change the active Inspector tab. Re-select the breakpoint list.
  await page.getByRole("tab", { name: "Breakpoints", exact: true }).click();
  await page.getByRole("button", { name: label }).click();
  await expectSample(page, sample);
}

test("generated fracturing demo loads a real preset and navigates three disturbances", async ({ page }, testInfo) => {
  await openWithPreset(page, scenarioChecks.find(item => item.id === "frac-multiple-faults")!, testInfo,
    ["Treating_Pressure_psi", "Slurry_Rate_bpm", "Hydraulic_Horsepower_HHP"]);
  await navigate(page, /^Next hit for Blender_Tub_Level_pct/, 2400);
  await navigate(page, /^Next hit for Active_Pump_Count/, 3600);
  await navigate(page, /^Next hit for Treating_Pressure_psi > 8,500 AND/, 7200);
  await navigate(page, /^Next hit for Treating_Pressure_psi >= 9,200$/, 7240);
  await navigate(page, /^Previous hit for Treating_Pressure_psi > 8,500 AND/, 7239);
});

test("generated chromatography demo navigates imported instrument fault rules both ways", async ({ page }, testInfo) => {
  await openWithPreset(page, scenarioChecks.find(item => item.id === "hplc-instrument-faults")!, testInfo,
    ["UV_254_mAU", "Column_Pressure_bar", "Pump_Flow_mL_min", "Flow_Deviation_mL_min"]);
  await navigate(page, /^Next hit for Column_Pressure_bar/, 1000);
  await navigate(page, /^Next hit for Pump_Flow_mL_min/, 1800);
  await navigate(page, /^Next hit for Column_Temperature_degC/, 6000);
  await navigate(page, /^Next hit for Solvent_B_pct/, 7000);
  await navigate(page, /^Previous hit for Column_Temperature_degC/, 6149);
});
