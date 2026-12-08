import { describe, expect, it } from "vitest";
import { snapshotSequenceViewport, type SequenceViewport } from "./chartDataZoom";

function viewport(overrides: Partial<SequenceViewport> = {}): SequenceViewport {
  return {
    pageStart: 100, pageEnd: 200, startPercent: 25, endPercent: 75,
    fullMin: 100, fullMax: 199, visibleMin: 124.75, visibleMax: 174.25, visibleWidth: 49.5,
    ...overrides,
  };
}

describe("chart viewport snapshots", () => {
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
