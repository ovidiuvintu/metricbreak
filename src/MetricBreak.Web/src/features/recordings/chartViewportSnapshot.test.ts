import { describe, expect, it } from "vitest";
import { snapshotSequenceViewport, viewportToFocusRange, viewportToRevealSequence, type SequenceViewport } from "./chartDataZoom";

function viewport(overrides: Partial<SequenceViewport> = {}): SequenceViewport {
  return {
    pageStart: 100, pageEnd: 200, startPercent: 25, endPercent: 75,
    fullMin: 100, fullMax: 199, visibleMin: 124.75, visibleMax: 174.25, visibleWidth: 49.5,
    ...overrides,
  };
}

describe("chart viewport snapshots", () => {
  it("zooms to a short anomaly with at least twenty samples of surrounding context", () => {
    const focused = viewportToFocusRange(0, 5000, { startSequence: 300, endSequence: 319 });
    expect(focused.startPercent / 100 * 4999).toBeLessThanOrEqual(280);
    expect(focused.endPercent / 100 * 4999).toBeGreaterThanOrEqual(339);
    expect(focused.endPercent - focused.startPercent).toBeCloseTo(1.5);
    expect((focused.startPercent + focused.endPercent) / 200 * 4999).toBeCloseTo(309.5);
  });

  it("includes extended anomaly ranges with proportional context and clamps to the page", () => {
    expect(viewportToFocusRange(0, 1001, { startSequence: 300, endSequence: 600 }))
      .toEqual({ startPercent: 24, endPercent: 66 });
    expect(viewportToFocusRange(0, 101, { startSequence: 0, endSequence: 1 }).startPercent).toBe(0);
    expect(viewportToFocusRange(5000, 10000, { startSequence: 4999, endSequence: 5100 }).startPercent).toBe(0);
    expect(viewportToFocusRange(0, 101, { startSequence: 99, endSequence: 100 }).endPercent).toBe(100);
    expect(viewportToFocusRange(0, 101, { startSequence: 0, endSequence: 1000 }))
      .toEqual({ startPercent: 0, endPercent: 100 });
  });

  it("frames single-sample findings and handles a one-sample page", () => {
    expect(viewportToFocusRange(0, 101, { startSequence: 50, endSequence: 50 }))
      .toEqual({ startPercent: 30, endPercent: 70 });
    expect(viewportToFocusRange(0, 1, { startSequence: 0, endSequence: 0 }))
      .toEqual({ startPercent: 0, endPercent: 100 });
  });

  it("does not move or zoom a viewport containing the target sample", () => {
    for (const sequence of [124.75, 150, 174.25]) {
      expect(viewportToRevealSequence(viewport(), sequence)).toBeNull();
    }
  });

  it("reveals an offscreen sample with the same zoom width and clamps at page boundaries", () => {
    const right = viewportToRevealSequence(viewport(), 195);
    expect(right).toEqual({ startPercent: 50, endPercent: 100 });
    const left = viewportToRevealSequence(viewport(), 105);
    expect(left).toEqual({ startPercent: 0, endPercent: 50 });
    expect(viewportToRevealSequence(viewport(), 500)).toBeNull();
  });

  it("preserves a stage viewport when restored against a full chart page", () => {
    const saved = snapshotSequenceViewport(viewport(), 10000);
    expect(saved.pageStart).toBe(100);
    expect(saved.dataZoomStartPercent).toBeCloseTo(24.75 / 4999 * 100);
    expect(saved.dataZoomEndPercent).toBeCloseTo(74.25 / 4999 * 100);
  });

  it("retains the original percentages for an unrestricted page", () => {
    expect(snapshotSequenceViewport(viewport({ pageEnd: 5100 }), 10000)).toEqual({
      pageStart: 100, dataZoomStartPercent: 25, dataZoomEndPercent: 75,
    });
  });
});
