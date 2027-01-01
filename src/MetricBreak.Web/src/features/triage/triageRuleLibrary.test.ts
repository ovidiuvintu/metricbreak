import { describe, expect, it } from "vitest";
import { addLibraryRules, canAddLibraryRules, createFalconDemoProfile, createRuleLibrary, libraryChannelNotes, resetLibraryRule } from "./triageRuleLibrary";
import { createDefaultTriageRules, createRuleDraft, rulesFromDrafts } from "./triageRules";

describe("built-in triage library", () => {
  it("adds exactly the twelve Falcon checks and preserves the existing defaults", () => {
    const defaults = createDefaultTriageRules();
    const demo = createFalconDemoProfile();
    const added = addLibraryRules(defaults, demo);
    expect(added).toHaveLength(12);
    expect(added.slice(0, 2)).toEqual(defaults);
    expect(rulesFromDrafts(added)).toMatchObject({ rules: [
      { kind: "MissingRows", sampleCount: 1 }, { kind: "DuplicateTimestamps", sampleCount: 1 },
      { name: "Pump interruption", channelName: "Slurry_Rate_bpm", expectedUnit: "bbl/min",
        operator: "LessThan", threshold: -0.7, stateful: { kind: "RateOfChange", lookbackSamples: 1, minHoldSeconds: 5 } },
      { name: "Friction reducer underdelivery", threshold: -0.03, expectedUnit: "gpt" },
      { name: "Dry additive interruption", threshold: -0.3, expectedUnit: "lbs/min" },
      { name: "Proppant delivery recovery", threshold: 0.05, expectedUnit: "ppg" },
      { name: "Biocide underdelivery", threshold: -0.008 },
      { name: "Low suction pressure", threshold: 15 },
      { name: "Scale inhibitor overdelivery", threshold: 0.4 },
      { name: "Treating pressure spike", threshold: 300 },
      { kind: "FrozenChannel", channelName: "Wellhead_Pressure_psi", minimumSeconds: 30 },
      { kind: "FrozenRow", minimumSeconds: 30 },
    ] });
    expect(addLibraryRules(added, demo)).toBe(added);
  });

  it("does not replace customizations or turn disabled rules back on", () => {
    const existing = [{ ...createFalconDemoProfile()[2], threshold: "-2", name: "My pump rule", enabled: false }];
    const added = addLibraryRules(existing, createFalconDemoProfile());
    expect(added[0]).toBe(existing[0]);
    expect(added).toHaveLength(12);
    expect(resetLibraryRule(existing[0], createRuleLibrary(true))).toMatchObject({
      threshold: "-0.7", name: "Pump interruption", enabled: false,
    });
  });

  it("shares the generic frozen row and rejects additions exceeding the enabled rule cap", () => {
    const row = createRuleLibrary(false)[0].rules.find(rule => rule.kind === "FrozenRow")!;
    const added = addLibraryRules([row], createFalconDemoProfile());
    expect(added.filter(rule => rule.kind === "FrozenRow")).toHaveLength(1);
    const full = Array.from({ length: 20 }, createRuleDraft);
    expect(canAddLibraryRules(full, createFalconDemoProfile())).toBe(false);
    expect(addLibraryRules(full, createFalconDemoProfile())).toBe(full);
    full[0].enabled = false;
    expect(canAddLibraryRules(full, [row])).toBe(true);
  });

  it("keeps domain profiles opt-in and clones nested gates independently", () => {
    expect(createRuleLibrary(false).map(profile => profile.id)).toEqual(["data-quality"]);
    const profiles = createRuleLibrary(true);
    const frac = profiles.find(profile => profile.id === "frac-qaqc")!;
    const added = addLibraryRules([], frac.rules);
    added[0].gate!.threshold = "123";
    expect(frac.rules[0].gate!.threshold).toBe("0");
  });

  it("requires explicit channel selection before enabling a missing-channel template", () => {
    const template = createRuleLibrary(false)[0].rules.find(rule => rule.requiresChannel)!;
    expect(rulesFromDrafts([template])).toEqual({ rules: [] });
    expect(rulesFromDrafts([{ ...template, enabled: true }])).toHaveProperty("error");
    expect(rulesFromDrafts([{ ...template, enabled: true, channelName: "Pressure" }])).toMatchObject({
      rules: [{ kind: "MissingData", channelName: "Pressure" }],
    });
  });

  it("reports unavailable channels and incompatible observed units without inventing mappings", () => {
    const rule = createFalconDemoProfile()[2];
    expect(libraryChannelNotes(rule, [], [])[0]).toContain("scan to verify");
    expect(libraryChannelNotes(rule, ["Other"], [])[0]).toContain("not seen");
    expect(libraryChannelNotes(rule, [rule.channelName], [{
      name: rule.channelName, unit: "L/min", valueType: "Numeric",
    }])[0]).toContain("incompatible unit");
  });
});
