import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultTriageRules, createRuleDraft } from "./triageRules";
import { createFracQaQcProfile } from "./fracQaQcProfile";
import { deleteUserRuleProfile, loadUserRuleProfiles, saveUserRuleProfile } from "./userRuleProfiles";

afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe("local user rule profiles", () => {
  it("stores an independent snapshot with names, gates, thresholds and disabled rules", () => {
    const rules = [...createDefaultTriageRules(), ...createFracQaQcProfile()];
    rules[1].enabled = false;
    rules[2].threshold = "200";
    const snapshot = structuredClone(rules);
    const [saved] = saveUserRuleProfile("  My screening  ", rules);
    expect(saved.name).toBe("My screening");
    expect(saved.rules).toEqual(snapshot);
    rules[2].gate!.threshold = "-1";
    saved.rules[2].threshold = "1000";
    expect(loadUserRuleProfiles()[0].rules).toEqual(snapshot);
    const loaded = loadUserRuleProfiles()[0];
    loaded.rules[2].gate!.threshold = "40";
    expect(loadUserRuleProfiles()[0].rules).toEqual(snapshot);
  });

  it("prevents overwriting a saved name, including different capitalization", () => {
    const [saved] = saveUserRuleProfile("Example", createDefaultTriageRules());
    expect(() => saveUserRuleProfile(" example ", createDefaultTriageRules())).toThrow(/already exists/);
    expect(loadUserRuleProfiles()).toEqual([saved]);
  });

  it("rejects empty or invalid enabled configurations, but retains incomplete disabled templates", () => {
    expect(() => saveUserRuleProfile("", createDefaultTriageRules())).toThrow(/profile name/);
    expect(() => saveUserRuleProfile("Empty", [])).toThrow(/at least one rule/);
    expect(() => saveUserRuleProfile("Unconfigured", [createRuleDraft()])).toThrow(/channel name/);
    const rules = Array.from({ length: 21 }, () => ({ ...createRuleDraft(), kind: "MissingRows" as const, sampleCount: "1" }));
    expect(() => saveUserRuleProfile("Too many", rules)).toThrow(/20 enabled/);
    const draft = { ...createRuleDraft(), enabled: false };
    expect(saveUserRuleProfile("Template", [draft])[0].rules).toEqual([draft]);
  });

  it("deletes only the selected saved profile, without changing active rule copies", () => {
    const rules = createDefaultTriageRules();
    const [first] = saveUserRuleProfile("First", rules);
    const [, second] = saveUserRuleProfile("Second", rules);
    expect(deleteUserRuleProfile(first.id)).toEqual([second]);
    expect(loadUserRuleProfiles()).toEqual([second]);
    expect(rules).toEqual(first.rules);
  });

  it("surfaces storage errors instead of promising a successful save", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Quota exceeded"); });
    expect(() => saveUserRuleProfile("Example", createDefaultTriageRules())).toThrow(/No changes were saved/);
    expect(loadUserRuleProfiles()).toEqual([]);
  });

  it("does not overwrite unreadable saved data", () => {
    localStorage.setItem("metricbreak-user-rule-profiles", JSON.stringify({ schemaVersion: 99, profiles: [] }));
    expect(() => saveUserRuleProfile("Example", createDefaultTriageRules())).toThrow(/could not be read/);
    expect(localStorage.getItem("metricbreak-user-rule-profiles")).toBe('{"schemaVersion":99,"profiles":[]}');
  });
});
