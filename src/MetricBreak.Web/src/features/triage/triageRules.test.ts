import { describe, expect, it } from "vitest";
import { createDefaultTriageRules, createRuleDraft, isRuleEnabled, ruleDraftError, rulesFromDrafts, withDefaultTriageRules } from "./triageRules";

describe("triage rule enable state", () => {
  it("defaults new rules and legacy saved rules to enabled", () => {
    expect(createRuleDraft().enabled).toBe(true);
    const legacy = { ...createDefaultTriageRules()[0], enabled: undefined };
    expect(isRuleEnabled(legacy)).toBe(true);
    expect(rulesFromDrafts([legacy])).toEqual({ rules: [{ kind: "MissingRows", sampleCount: 1 }] });
  });

  it("omits disabled rules and does not validate unfinished disabled drafts", () => {
    const [missing, duplicate] = createDefaultTriageRules();
    const incomplete = { ...createRuleDraft(), enabled: false };
    const disabled = { ...missing, enabled: false };
    expect(ruleDraftError(incomplete, 3)).toBeNull();
    expect(rulesFromDrafts([disabled, duplicate, incomplete])).toEqual({
      rules: [{ kind: "DuplicateTimestamps", sampleCount: 1 }],
    });
    expect(rulesFromDrafts([disabled, incomplete])).toEqual({ rules: [] });
    expect(rulesFromDrafts([disabled, duplicate, { ...incomplete, enabled: true }])).toEqual({
      error: "Rule 3 needs a channel name.",
    });
    expect(rulesFromDrafts([{ ...disabled, enabled: true }, duplicate])).toEqual({
      rules: [{ kind: "MissingRows", sampleCount: 1 }, { kind: "DuplicateTimestamps", sampleCount: 1 }],
    });
  });

  it("does not recreate disabled default rules", () => {
    const [missing, duplicate] = createDefaultTriageRules();
    const saved = [{ ...missing, enabled: false }, duplicate];
    expect(withDefaultTriageRules(saved)).toEqual(saved);
  });
});

describe("triage rule names", () => {
  it("keeps names optional, trims named requests, and leaves legacy requests unchanged", () => {
    const [missing] = createDefaultTriageRules();
    expect(rulesFromDrafts([{ ...missing, name: "  Missing samples  " }])).toEqual({
      rules: [{ kind: "MissingRows", sampleCount: 1, name: "Missing samples" }],
    });
    expect(rulesFromDrafts([{ ...missing, name: " " }])).toEqual(rulesFromDrafts([missing]));
    expect(rulesFromDrafts([{ ...missing, name: "x".repeat(101) }])).toHaveProperty("error");
  });
});
