// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { bindPresetBreakpoints, parseForensicsPreset } from "./forensicsPreset";

const sample = new URL("../../../../../samples/frac_forensics_presets.json", import.meta.url);
const csv = new URL("../../../../../samples/frac_stage_14_screenout_cavitation.csv", import.meta.url);
const text = readFileSync(sample, "utf8");
const recordedNames = readFileSync(csv, "utf8").split(/\r?\n/)[0].split(",").slice(1);

describe("portable forensics preset", () => {
  it("loads the shipped file and binds all rules to current session channel IDs", () => {
    const preset = parseForensicsPreset(text, recordedNames);
    expect(preset.calculatedChannels).toHaveLength(3);
    expect(preset.breakpoints).toHaveLength(4);
    expect(preset.anomalyScans).toHaveLength(2);
    const channels = [...recordedNames, ...preset.calculatedChannels.map(d => d.name)]
      .map((name, index) => ({ name, channelId: `session-channel-${index}`, unit: null, valueType: "Numeric" as const }));
    const rules = bindPresetBreakpoints(preset, channels);
    expect(rules[0].conditions[0]).toMatchObject({ channelId: "session-channel-0", operator: "GreaterThanOrEqual", threshold: 9200 });
    expect(rules[1].conditions[1]).toMatchObject({
      channelId: "session-channel-1", operator: "LessThan", threshold: -2,
      stateful: { kind: "RateOfChange", lookbackSamples: 1 },
    });
    expect(rules[1].logicalOperator).toBe("And");
    expect(() => bindPresetBreakpoints(preset, channels.filter(c => c.name !== "Bottomhole_Proppant_ppg"))).toThrow(/Bottomhole/);
    expect(() => bindPresetBreakpoints(preset, [...channels, channels[0]])).toThrow(/exactly one/);
  });
  it("rejects mismatched channels, ambiguous mappings, invalid operations and versions", () => {
    expect(() => parseForensicsPreset(text, recordedNames.slice(1))).toThrow(/Treating_Pressure_psi/);
    expect(() => parseForensicsPreset(text, [...recordedNames, recordedNames[0]])).toThrow(/exactly one/);
    expect(() => parseForensicsPreset(text.replace('"Multiply"', '"eval"'), recordedNames)).toThrow();
    expect(() => parseForensicsPreset(text.replace('"schemaVersion": 1', '"schemaVersion": 2'), recordedNames)).toThrow();
    expect(() => parseForensicsPreset(text.replace('"maximumIntervalSeconds": 1.5', '"maximumIntervalSeconds": 0'), recordedNames)).toThrow();
  });
});
