import { describe, expect, it } from "vitest";
import { pickTimelineEventHit, resolveStageRange, type TimelineEventHitCandidate } from "./chartTimelineMarks";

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

describe("timeline event hover", () => {
  const first = { key: "first", name: "First event", description: null, sampleSequence: 10, x: 100, y: 100 };
  const second = { key: "second", name: "Second event", description: null, sampleSequence: 11, x: 105, y: 100 };
  const at = (x: number, y = 100): TimelineEventHitCandidate[] =>
    [first, second].map(event => ({ ...event, distance: Math.hypot(event.x - x, event.y - y) }));

  it("switches directly to the closest event even while inside the previous event's exit radius", () => {
    expect(pickTimelineEventHit(at(100), null)).toEqual(first);
    expect(pickTimelineEventHit(at(105), first.key)).toEqual(second);
    expect(pickTimelineEventHit(at(100), second.key)).toEqual(first);
  });

  it("keeps the previous event on an exact distance tie to avoid flicker", () => {
    expect(pickTimelineEventHit(at(102.5), first.key)).toEqual(first);
    expect(pickTimelineEventHit(at(102.5), second.key)).toEqual(second);
  });

  it("retains a latched event outside the enter radius and clears it outside the exit radius", () => {
    // Neither event is close enough to acquire; the first is still latched.
    expect(pickTimelineEventHit(at(100, 125), null)).toBeNull();
    expect(pickTimelineEventHit(at(100, 125), first.key)).toEqual(first);
    expect(pickTimelineEventHit(at(100, 137), first.key)).toBeNull();
    expect(pickTimelineEventHit([], first.key)).toBeNull();
  });
});
