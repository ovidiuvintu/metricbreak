import { describe, expect, it, vi } from "vitest";
import type { EChartsType } from "echarts/core";
import { applyYAxisWheelZoom, panYAxisRange, readPlotYAxisWheelTargets, readYAxisWheelTarget, yAxisZoomKey, zoomYAxisRange } from "./chartYAxisZoom";

describe("Y-axis zoom", () => {
  it("keeps the pointer's value at the same relative height without imposing a zero baseline", () => {
    const zoom = zoomYAxisRange({ min: 9999, max: 10001 }, 10000.5, 0.2)!;
    expect(zoom.min).toBeCloseTo(10000.2, 8);
    expect(zoom.max).toBeCloseTo(10000.6, 8);
    expect((10000.5 - zoom.min) / (zoom.max - zoom.min)).toBeCloseTo(0.75, 8);
    const reversed = zoomYAxisRange(zoom, 10000.5, 5)!;
    expect(reversed.min).toBeCloseTo(9999, 8);
    expect(reversed.max).toBeCloseTo(10001, 8);
  });

  it("snaps broad zoom bounds to integers without moving the anchor by more than one unit", () => {
    const range = { min: 0, max: 10000 };
    const anchor = 5681.32864;
    const zoom = zoomYAxisRange(range, anchor, 0.85)!;
    expect(Number.isInteger(zoom.min)).toBe(true);
    expect(Number.isInteger(zoom.max)).toBe(true);
    expect(zoom.max - zoom.min).toBe(8500);
    expect(Math.abs(zoom.min - (anchor - (anchor / 10000) * 8500))).toBeLessThanOrEqual(1);
    expect(zoomYAxisRange({ min: -100, max: -1 }, -62.4, 0.85)).toEqual({ min: -94, max: -10 });
  });

  it("does not stall at small integer spans and switches to clean decimal bounds below one unit", () => {
    const oneUnit = zoomYAxisRange({ min: 11, max: 13 }, 12, 0.85)!;
    expect(oneUnit.max - oneUnit.min).toBe(1);
    const decimal = zoomYAxisRange(oneUnit, 12, 0.85)!;
    expect(decimal.max - decimal.min).toBeCloseTo(0.85, 12);
    expect(decimal.min).toBeLessThanOrEqual(12);
    expect(decimal.max).toBeGreaterThanOrEqual(12);
    const wider = zoomYAxisRange(oneUnit, 12, 1 / 0.85)!;
    expect(wider.max - wider.min).toBe(2);
    const fractional = zoomYAxisRange({ min: 0.113498362, max: 0.18739516 }, 0.16, 0.85)!;
    expect(fractional.min).toBe(Number(fractional.min.toFixed(3)));
    expect(fractional.max).toBe(Number(fractional.max.toFixed(3)));
    expect(fractional.max - fractional.min).toBeLessThan(0.073896798);
  });

  it("supports negative values and rejects invalid or numerically collapsed spans", () => {
    expect(zoomYAxisRange({ min: -30, max: -10 }, -20, 0.5)).toEqual({ min: -25, max: -15 });
    expect(zoomYAxisRange({ min: 1e15, max: 1e15 + 1 }, 1e15, 0.85)).toBeNull();
    expect(zoomYAxisRange({ min: 0, max: 0 }, 0, 0.85)).toBeNull();
    expect(zoomYAxisRange({ min: 0, max: Infinity }, 0, 0.85)).toBeNull();
    expect(zoomYAxisRange({ min: 0, max: 1 }, NaN, 0.85)).toBeNull();
    expect(zoomYAxisRange({ min: 0, max: 1 }, 0.5, -1)).toBeNull();
  });

  it("pans by screen distance with a fixed span and whole-unit limits", () => {
    const range = { min: 2725, max: 8866 };
    const down = panYAxisRange(range, 120, 400)!;
    expect(down).toEqual({ min: 4567, max: 10708 });
    expect(down.max - down.min).toBe(range.max - range.min);
    expect(panYAxisRange(range, -120, 400)).toEqual({ min: 883, max: 7024 });
    expect(panYAxisRange(range, 0, 400)).toEqual(range);
    expect(panYAxisRange({ min: -50, max: -10 }, 100, 200)).toEqual({ min: -30, max: 10 });
  });

  it("pans fractional and initially non-integer axes without changing their span", () => {
    const fraction = panYAxisRange({ min: 0.11, max: 0.29 }, 60, 200)!;
    expect(fraction.min).toBeCloseTo(0.164, 10);
    expect(fraction.max - fraction.min).toBeCloseTo(0.18, 10);
    // Do not feed ECharts 0.12000000000000001 or 0.21000000000000002.
    expect(panYAxisRange({ min: 0.1, max: 0.2 }, 40, 200)).toEqual({ min: 0.12, max: 0.22 });
    expect(panYAxisRange({ min: 0.1, max: 0.2 }, 20, 200)).toEqual({ min: 0.11, max: 0.21 });
    const automatic = panYAxisRange({ min: 0.5, max: 2.7 }, -40, 200)!;
    expect(automatic.max - automatic.min).toBeCloseTo(2.2, 10);
    expect(panYAxisRange({ min: 0, max: 1 }, 2, 0)).toBeNull();
    expect(panYAxisRange({ min: 0, max: 1 }, Infinity, 10)).toBeNull();
  });

  it("keeps axis identity independent of channel order and distinguishes axes and layouts", () => {
    expect(yAxisZoomKey("left", ["a", "b"])).toBe(yAxisZoomKey("left", ["b", "a"]));
    expect(yAxisZoomKey("left", ["a"])).not.toBe(yAxisZoomKey("right", ["a"]));
    expect(yAxisZoomKey("stacked", ["a"])).not.toBe(yAxisZoomKey("left", ["a"]));
    expect(yAxisZoomKey("left", [])).toBeNull();
  });

  const createChart = () => {
    const convert = vi.fn(({ yAxisIndex }: { yAxisIndex: number }, y: number) =>
      yAxisIndex === 0 ? 260 - y : 1000 - y);
    const chart = {
      isDisposed: () => false,
      getWidth: () => 800,
      getModel: () => ({
        getComponent: (_type: string, index: number) => ({
          coordinateSystem: { getRect: () => ({ x: 80, y: index * 250 + 40, width: 640, height: 200 }) },
        }),
      }),
      convertFromPixel: convert,
    } as unknown as EChartsType;
    return { chart, convert };
  };

  it("routes the independent left and right gutters and Alt+wheel", () => {
    const { chart, convert } = createChart();
    const keys = ["left", "right"];
    expect(readYAxisWheelTarget(chart, keys, false, 40, 140, false)).toEqual({
      key: "left", range: { min: 20, max: 220 }, anchor: 120, plotHeight: 200,
    });
    expect(readYAxisWheelTarget(chart, keys, false, 760, 140, false)?.key).toBe("right");
    expect(convert).toHaveBeenLastCalledWith({ yAxisIndex: 1 }, 140);
    expect(readYAxisWheelTarget(chart, keys, false, 400, 140, false)).toBeNull();
    expect(readYAxisWheelTarget(chart, keys, false, 82, 140, false, 4)?.key).toBe("left");
    expect(readYAxisWheelTarget(chart, keys, false, 85, 140, false, 4)).toBeNull();
    expect(readYAxisWheelTarget(chart, keys, false, 40, 20, false)).toBeNull();
    expect(readYAxisWheelTarget(chart, [null, "right"], false, 40, 140, false)).toBeNull();
    expect(readYAxisWheelTarget(chart, keys, false, 200, 140, true)?.key).toBe("left");
    expect(readYAxisWheelTarget(chart, keys, false, 600, 140, true)?.key).toBe("right");
    expect(readYAxisWheelTarget(chart, [null, "right"], false, 200, 140, true)?.key).toBe("right");
  });

  it("targets all populated overlay axes for combined wheel zoom, using each axis's own scale", () => {
    const { chart } = createChart();
    const targets = readPlotYAxisWheelTargets(chart, ["left", "right"], false, 0, 140);
    expect(targets).toEqual([
      { key: "left", range: { min: 20, max: 220 }, anchor: 120, plotHeight: 200 },
      { key: "right", range: { min: 760, max: 960 }, anchor: 860, plotHeight: 200 },
    ]);
    expect(readPlotYAxisWheelTargets(chart, [null, "right"], false, 0, 140)).toEqual([targets[1]]);
    const ranges = applyYAxisWheelZoom({}, targets, 0.85);
    expect(ranges).toEqual({ left: { min: 35, max: 205 }, right: { min: 775, max: 945 } });
    // A second wheel tick can happen before ECharts renders the first.
    const twice = applyYAxisWheelZoom(ranges, targets, 0.85);
    expect(twice.left.max - twice.left.min).toBeLessThan(ranges.left.max - ranges.left.min);
    expect(twice.right.max - twice.right.min).toBeLessThan(ranges.right.max - ranges.right.min);
    const wider = applyYAxisWheelZoom(ranges, targets, 1 / 0.85);
    expect(wider).toEqual({ left: targets[0].range, right: targets[1].range });
  });

  it("targets just the hovered stacked Y axis for combined wheel zoom", () => {
    const { chart } = createChart();
    const keys = ["psi", "bpm"];
    const targets = readPlotYAxisWheelTargets(chart, keys, true, 1, 350);
    expect(targets.map(t => t.key)).toEqual(["bpm"]);
    const ranges = { psi: { min: 10, max: 50 } };
    expect(applyYAxisWheelZoom(ranges, targets, 0.85).psi).toBe(ranges.psi);
    expect(readPlotYAxisWheelTargets(chart, keys, true, 1, 260)).toEqual([]);
  });

  it("targets only the stacked group under the pointer and leaves inter-grid gaps alone", () => {
    const { chart } = createChart();
    const keys = ["psi", "bpm"];
    expect(readYAxisWheelTarget(chart, keys, true, 40, 100, false)?.key).toBe("psi");
    expect(readYAxisWheelTarget(chart, keys, true, 40, 350, false)?.key).toBe("bpm");
    expect(readYAxisWheelTarget(chart, keys, true, 400, 350, true)?.key).toBe("bpm");
    expect(readYAxisWheelTarget(chart, keys, true, 40, 260, false)).toBeNull();
    expect(readYAxisWheelTarget(chart, keys, true, 760, 350, false)).toBeNull();
  });
});
