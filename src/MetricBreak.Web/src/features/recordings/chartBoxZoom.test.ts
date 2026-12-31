import { describe, expect, it } from "vitest";
import { boxZoomYAxisRange, resolveBoxZoomSelection } from "./chartBoxZoom";

describe("rectangular chart zoom", () => {
  const grid = { x: 80, y: 300, width: 640, height: 200 };

  it("creates the same rectangle in either drag direction", () => {
    const a = { x: 180, y: 340 };
    const b = { x: 600, y: 460 };
    const selection = { left: 180, top: 340, right: 600, bottom: 460, zoomX: true, zoomY: true };
    expect(resolveBoxZoomSelection(grid, a, b)).toEqual(selection);
    expect(resolveBoxZoomSelection(grid, b, a)).toEqual(selection);
  });

  it("clips a drag leaving the starting subplot to its grid", () => {
    expect(resolveBoxZoomSelection(grid, { x: 180, y: 340 }, { x: 1000, y: 900 })).toEqual({
      left: 180, top: 340, right: 720, bottom: 500, zoomX: true, zoomY: true,
    });
    expect(resolveBoxZoomSelection(grid, { x: 180, y: 340 }, { x: 0, y: 0 })).toEqual({
      left: 80, top: 300, right: 180, bottom: 340, zoomX: true, zoomY: true,
    });
  });

  it("keeps a nearly single-axis gesture full-sized in the other dimension", () => {
    expect(resolveBoxZoomSelection(grid, { x: 180, y: 340 }, { x: 600, y: 344 })).toEqual({
      left: 180, top: 300, right: 600, bottom: 500, zoomX: true, zoomY: false,
    });
    expect(resolveBoxZoomSelection(grid, { x: 180, y: 340 }, { x: 183, y: 470 })).toEqual({
      left: 80, top: 340, right: 720, bottom: 470, zoomX: false, zoomY: true,
    });
    expect(resolveBoxZoomSelection(grid, { x: 180, y: 340 }, { x: 183, y: 343 })).toBeNull();
  });

  it("snaps selected whole-unit ranges outward without cropping data", () => {
    expect(boxZoomYAxisRange(2724.84, 8866.09)).toEqual({ min: 2724, max: 8867 });
    expect(boxZoomYAxisRange(-18.6, -32.9)).toEqual({ min: -33, max: -18 });
  });

  it("keeps sub-unit selections precise, including near the one-unit boundary", () => {
    expect(boxZoomYAxisRange(0.123456, 0.184321)).toEqual({ min: 0.123, max: 0.185 });
    const almostOne = boxZoomYAxisRange(0.011, 1.005)!;
    expect(almostOne.min).toBeLessThanOrEqual(0.011);
    expect(almostOne.max).toBeGreaterThanOrEqual(1.005);
    expect(almostOne.max - almostOne.min).toBeLessThan(1);
    expect(boxZoomYAxisRange(1e15, 1e15 + 1)).toBeNull();
    expect(boxZoomYAxisRange(10, 10)).toBeNull();
    expect(boxZoomYAxisRange(NaN, 1)).toBeNull();
    expect(boxZoomYAxisRange(-Infinity, 1)).toBeNull();
  });
});
