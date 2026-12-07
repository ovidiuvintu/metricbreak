import { describe, expect, it } from "vitest";
import { alignedPageStarts, PAGE_SIZE, pageStartForSequence, slidingWindowStart } from "./chartPaging";

describe("chart paging", () => {
  it("uses exclusive window ends at page boundaries", () => {
    expect(alignedPageStarts(0, PAGE_SIZE)).toEqual([0]);
    expect(alignedPageStarts(PAGE_SIZE - 1, PAGE_SIZE + 1)).toEqual([0, PAGE_SIZE]);
    expect(alignedPageStarts(4, 4)).toEqual([]);
  });

  it("clamps replay positions to the first and last pages", () => {
    expect(pageStartForSequence(-1, 10_001)).toBe(0);
    expect(pageStartForSequence(PAGE_SIZE, 10_001)).toBe(PAGE_SIZE);
    expect(pageStartForSequence(99_999, 10_001)).toBe(10_000);
    expect(pageStartForSequence(0, 0)).toBe(0);
  });

  it("follows forward only after reaching the slide anchor", () => {
    expect(slidingWindowStart(0, 3000, 20_000, true)).toBeNull();
    expect(slidingWindowStart(0, 4000, 20_000, true)).toBe(250);
    expect(slidingWindowStart(1000, 4000, 20_000, true)).toBeNull();
  });

  it("follows backward and clamps to recording boundaries", () => {
    expect(slidingWindowStart(5000, 6000, 20_000, false)).toBe(4750);
    expect(slidingWindowStart(5000, 7000, 20_000, false)).toBeNull();
    expect(slidingWindowStart(0, 19_999, 20_000, true)).toBe(15_000);
    expect(slidingWindowStart(5000, 0, 20_000, false)).toBe(0);
    expect(slidingWindowStart(0, 10, 20, true)).toBeNull();
    expect(slidingWindowStart(0, 0, 0, true)).toBeNull();
  });
});
