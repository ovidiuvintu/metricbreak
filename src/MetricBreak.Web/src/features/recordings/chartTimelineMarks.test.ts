import { describe, expect, it } from "vitest";
import { resolveStageRange } from "./chartTimelineMarks";

const stages = [
  { sampleSequence: 20, name: "Second", description: null },
  { sampleSequence: 5, name: "First", description: null },
  { sampleSequence: 20, name: "Replacement", description: null },
  { sampleSequence: 100, name: "Outside", description: null },
];

describe("stage chart ranges", () => {
  it("uses the latest stage and the next distinct boundary regardless of order", () => {
    expect(resolveStageRange(stages, 5, 50)).toEqual({ stage: stages[1], start: 5, end: 20 });
    expect(resolveStageRange(stages, 19, 50)).toEqual({ stage: stages[1], start: 5, end: 20 });
    expect(resolveStageRange(stages, 20, 50)).toEqual({ stage: stages[2], start: 20, end: 50 });
    expect(resolveStageRange(stages, 49, 50)).toEqual({ stage: stages[2], start: 20, end: 50 });
  });

  it("has no range before the first stage or outside the recording", () => {
    expect(resolveStageRange(stages, 4, 50)).toBeNull();
    expect(resolveStageRange(stages, null, 50)).toBeNull();
    expect(resolveStageRange(stages, 50, 50)).toBeNull();
    expect(resolveStageRange([], 0, 50)).toBeNull();
  });
});
