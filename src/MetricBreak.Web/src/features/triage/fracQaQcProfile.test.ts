import { describe, expect, it } from "vitest";
import { createFracQaQcProfile } from "./fracQaQcProfile";
import { createDefaultTriageRules, rulesFromDrafts } from "./triageRules";

describe("frac QA/QC profile", () => {
  it("produces valid editable rules with unit-checked gates", () => {
    const drafts = [...createDefaultTriageRules(), ...createFracQaQcProfile()];
    const parsed = rulesFromDrafts(drafts);
    expect(parsed).toHaveProperty("rules");
    if ("rules" in parsed) {
      expect(parsed.rules).toHaveLength(7);
      expect(parsed.rules[2]).toMatchObject({ expectedUnit: "psi", gate: { expectedUnit: "bbl/min", threshold: 0 } });
    }
    drafts[2].gate!.threshold = "invalid";
    expect(rulesFromDrafts(drafts)).toHaveProperty("error");
  });
});
