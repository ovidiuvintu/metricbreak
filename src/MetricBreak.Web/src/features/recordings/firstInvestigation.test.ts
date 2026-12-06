import { describe, expect, it } from "vitest";

import {
  firstInvestigationBreakpointRequest,
  firstInvestigationProgress,
  firstInvestigationStep,
} from "./firstInvestigation";

const ready = {
  breakpointCount: 1,
  hasHit: true,
  bookmarkCount: 1,
  saved: true,
  unsavedEvidence: false,
};

describe("firstInvestigationStep", () => {
  it("follows breakpoint, hit, bookmark, then save", () => {
    expect(firstInvestigationStep({ ...ready, breakpointCount: 0, hasHit: false, bookmarkCount: 0, saved: false }))
      .toBe("breakpoint");
    expect(firstInvestigationStep({ ...ready, hasHit: false, bookmarkCount: 0, saved: false }))
      .toBe("hit");
    expect(firstInvestigationStep({ ...ready, bookmarkCount: 0, saved: false }))
      .toBe("bookmark");
    expect(firstInvestigationStep({ ...ready, saved: false }))
      .toBe("save");
    expect(firstInvestigationStep({ ...ready, unsavedEvidence: true }))
      .toBe("save");
    expect(firstInvestigationStep(ready)).toBe("done");
  });

  it("builds the sample breakpoint on Pressure", () => {
    expect(firstInvestigationBreakpointRequest([
      { channelId: "rate", name: "Rate" },
      { channelId: "pressure", name: "pressure" },
    ])).toEqual({
      channelId: "pressure",
      operator: "GreaterThan",
      threshold: 150,
    });
    expect(firstInvestigationBreakpointRequest([
      { channelId: "rate", name: "Rate" },
    ])).toBeNull();
  });

  it("numbers the four actions and leaves the finished step unnumbered", () => {
    expect(firstInvestigationProgress("breakpoint")).toBe("Step 1 of 4");
    expect(firstInvestigationProgress("bookmark")).toBe("Step 3 of 4");
    expect(firstInvestigationProgress("save")).toBe("Step 4 of 4");
    expect(firstInvestigationProgress("done")).toBeNull();
  });
});
