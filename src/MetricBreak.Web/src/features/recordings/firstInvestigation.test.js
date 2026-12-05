import { describe, expect, it } from "vitest";
import { firstInvestigationProgress, firstInvestigationStep } from "./firstInvestigation";
const ready = {
    breakpointCount: 1,
    hasHit: true,
    inspectedChange: true,
    bookmarkCount: 1,
    saved: true,
    unsavedEvidence: false,
};
describe("firstInvestigationStep", () => {
    it("follows breakpoint, hit, change, bookmark, then save", () => {
        expect(firstInvestigationStep({ ...ready, breakpointCount: 0, hasHit: false, inspectedChange: false, bookmarkCount: 0, saved: false }))
            .toBe("breakpoint");
        expect(firstInvestigationStep({ ...ready, hasHit: false, inspectedChange: false, bookmarkCount: 0, saved: false }))
            .toBe("hit");
        expect(firstInvestigationStep({ ...ready, inspectedChange: false, bookmarkCount: 0, saved: false }))
            .toBe("inspect");
        expect(firstInvestigationStep({ ...ready, bookmarkCount: 0, saved: false }))
            .toBe("bookmark");
        expect(firstInvestigationStep({ ...ready, saved: false }))
            .toBe("save");
        expect(firstInvestigationStep({ ...ready, unsavedEvidence: true }))
            .toBe("save");
        expect(firstInvestigationStep(ready)).toBe("done");
    });
    it("numbers the five actions and leaves the finished step unnumbered", () => {
        expect(firstInvestigationProgress("breakpoint")).toBe("Step 1 of 5");
        expect(firstInvestigationProgress("save")).toBe("Step 5 of 5");
        expect(firstInvestigationProgress("done")).toBeNull();
    });
});
