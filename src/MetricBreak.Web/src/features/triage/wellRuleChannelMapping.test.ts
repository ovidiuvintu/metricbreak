import { afterEach, describe, expect, it } from "vitest";
import { createFracQaQcProfile } from "./fracQaQcProfile";
import { rulesFromDrafts } from "./triageRules";
import type { TriageChannelSchema, TriageRuleRequest } from "./triageApi";
import { applyChannelMappings, buildChannelMappingRows, loadChannelMappings, mergeChannelMappings,
  mappingStorageKey, ruleChannelRequirements, saveChannelMappings } from "./wellRuleChannelMapping";

const pressure = { name: "Treating_Pressure_psi", unit: "psi", valueType: "Numeric" };
const slurry = { name: "Slurry_Rate_bpm", unit: "bbl/min", valueType: "Numeric" };
const unrelated = { name: "Wellhead_Pressure_psi", unit: "psi", valueType: "Numeric" };
function schema(channels: TriageChannelSchema[], id = "t1") { return { recordingId: id, channels }; }
const parsed = rulesFromDrafts(createFracQaQcProfile());
if ("error" in parsed) throw new Error(parsed.error);
const rules = parsed.rules;
const requirements = ruleChannelRequirements(rules);
afterEach(() => localStorage.clear());

describe("well rule channel mapping", () => {
  it("groups the five generic rules and both gates into two requirements, suggests the Falcon channels, and requires confirmation", () => {
    const schemas = [schema([pressure, slurry, unrelated]), schema([pressure, slurry], "t2")];
    const rows = buildChannelMappingRows(requirements, schemas, []);
    expect(rows.map(row => [row.requirement.requested, row.suggested?.name, row.resolved])).toEqual([
      ["Treating_Pressure", pressure.name, false], ["Slurry_Rate", slurry.name, false],
    ]);
    expect(rows.map(row => row.requirement.uses.length)).toEqual([3, 4]);
    expect(() => applyChannelMappings(rules, rows)).toThrow("Resolve channel mappings");
    const saved = rows.map(row => ({ requested: row.requirement.requested, channel: row.suggested! }));
    const confirmed = buildChannelMappingRows(requirements, schemas, saved);
    const effective = applyChannelMappings(rules, confirmed);
    expect(effective.map(rule => rule.channelName)).toEqual([pressure.name, pressure.name, slurry.name, pressure.name, slurry.name]);
    expect(effective.slice(0, 2).map(rule => rule.gate?.channelName)).toEqual([slurry.name, slurry.name]);
    expect(effective[0]).toMatchObject({ expectedUnit: "psi", threshold: 100, gate: { expectedUnit: "bbl/min", threshold: 0 } });
    expect(rules[0].channelName).toBe("Treating_Pressure");
    expect(rules[0].gate?.channelName).toBe("Slurry_Rate");
  });

  it("auto accepts exact names only if all treatments agree on units and types", () => {
    const p = { ...pressure, name: "Treating_Pressure" };
    const r = { ...slurry, name: "Slurry_Rate" };
    expect(buildChannelMappingRows(requirements, [schema([p, r]), schema([{ ...p, unit: "PSI" }, r], "t2")], [])
      .every(row => row.resolved)).toBe(true);
    for (const invalid of [{ ...p, unit: "kPa" }, { ...p, unit: null }, { ...p, valueType: "Categorical" }]) {
      const rows = buildChannelMappingRows(requirements, [schema([p, r]), schema([invalid, r], "t2")], []);
      expect(rows[0].resolved).toBe(false);
      expect(rows[0].candidates).toHaveLength(0);
    }
  });

  it("does not infer a unit from a name, guess an unrelated pressure signal or suggest an ambiguous alias", () => {
    const rows = buildChannelMappingRows(requirements, [schema([
      { ...pressure, unit: "kPa" }, unrelated, slurry,
    ])], []);
    expect(rows[0].suggested).toBeUndefined();
    expect(rows[0].candidates).toEqual([unrelated]); // explicit user override only
    const ambiguous = buildChannelMappingRows(requirements, [schema([
      pressure, { ...pressure, name: "Treating Pressure" }, slurry,
    ])], []);
    expect(ambiguous[0].suggested).toBeUndefined();
    expect(ambiguous[0].resolved).toBe(false);
  });

  it("requires a common compatible channel and invalidates a previously confirmed selection when the catalog changes", () => {
    const saved = [{ requested: "Treating_Pressure", channel: pressure }];
    const rows = buildChannelMappingRows(requirements, [schema([pressure, slurry]), schema([unrelated, slurry], "t2")], saved);
    expect(rows[0]).toMatchObject({ candidates: [], invalidConfirmation: true, resolved: false });
    const changed = buildChannelMappingRows(requirements, [schema([{ ...pressure, unit: "kPa" }, slurry])], saved);
    expect(changed[0].invalidConfirmation).toBe(true);
    const exact = buildChannelMappingRows(requirements, [schema([{ ...pressure, name: "Treating_Pressure" }, slurry])], saved);
    expect(exact[0].resolved).toBe(false); // review rather than silently fall back from a stale confirmation
  });

  it("preserves literal presence/absence rules and timestamp gaps", () => {
    const literals: TriageRuleRequest[] = [
      { kind: "RequiredChannel", channelName: "Treating_Pressure" },
      { kind: "AbsentChannel", channelName: "Slurry_Rate" },
      { kind: "MissingData", minimumSeconds: 2 },
    ];
    expect(ruleChannelRequirements(literals)).toEqual([]);
    expect(applyChannelMappings(literals, [])).toEqual(literals);
  });

  it("checks gate units and types, case-sensitive SI prefixes and typed operators", () => {
    const requests: TriageRuleRequest[] = [
      { kind: "Condition", channelName: "pressure", expectedUnit: "MPa", operator: "GreaterThan", threshold: 1 },
      { kind: "Condition", channelName: "state", operator: "Equal", value: "true", threshold: 0 },
      { kind: "Condition", channelName: "state", operator: "GreaterThan", threshold: 2 },
    ];
    const rows = buildChannelMappingRows(ruleChannelRequirements(requests), [schema([
      { name: "pressure", unit: "mPa", valueType: "Numeric" },
      { name: "state", unit: null, valueType: "Boolean" },
    ])], []);
    expect(rows.every(row => !row.resolved)).toBe(true);
  });

  it("persists confirmed aliases per well, keeps disabled mappings, resets exact names and ignores malformed storage", () => {
    const old = [{ requested: "Treating_Pressure", channel: pressure }];
    const selected = [{ requested: "Slurry_Rate", channel: slurry }];
    const merged = mergeChannelMappings(old, selected);
    expect(saveChannelMappings("well-a", merged)).toBe(true);
    expect(loadChannelMappings("well-a")).toEqual(merged);
    expect(loadChannelMappings("well-b")).toEqual([]);
    expect(mergeChannelMappings(merged, [{ requested: "Slurry_Rate", channel: { ...slurry, name: "Slurry_Rate" } }])).toEqual(old);
    localStorage.setItem(mappingStorageKey("well-a"), "{");
    expect(loadChannelMappings("well-a")).toEqual([]);
  });
});
