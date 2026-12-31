import type { EChartsType } from "echarts/core";

export type YAxisRange = { min: number; max: number };
export type YAxisRanges = Readonly<Record<string, YAxisRange>>;

export const EMPTY_Y_AXIS_RANGES: YAxisRanges = {};

/** Use series membership rather than a transient grid index to identify an axis. */
export function yAxisZoomKey(layout: "left" | "right" | "stacked", channelIds: string[]): string | null {
  return channelIds.length ? JSON.stringify([layout, ...channelIds.slice().sort()]) : null;
}

/**
 * Keep the value underneath the mouse approximately at the same relative
 * height while snapping the viewport to readable boundaries. Whole-unit
 * viewports use integer bounds; narrower ones retain sub-unit precision.
 */
export function zoomYAxisRange(range: YAxisRange, anchor: number, factor: number): YAxisRange | null {
  const span = range.max - range.min;
  if (!(span > 0) || !Number.isFinite(span) || !Number.isFinite(anchor) ||
      !(factor > 0) || !Number.isFinite(factor)) return null;

  const relative = Math.max(0, Math.min(1, (anchor - range.min) / span));
  const value = range.min + relative * span;
  const width = span * factor;
  const minWidth = Math.max(Number.MIN_VALUE * 64,
    Math.max(Math.abs(range.min), Math.abs(range.max)) * Number.EPSILON * 64);
  if (!Number.isFinite(width) || width < minWidth) return null;

  // A 0.8-unit viewport needs decimal bounds, but a 6,000-unit viewport
  // does not. Keep two decimal places of zoom resolution within the span's
  // magnitude so repeated fine zooms remain useful.
  const digits = width >= 1 ? 0 : 1 - Math.floor(Math.log10(width));
  if (digits > 100) {
    // toFixed only accepts up to 100 decimal places; scientific-scale
    // channels can use the original floating-point calculation.
    const min = value - relative * width;
    const max = value + (1 - relative) * width;
    return Number.isFinite(min) && Number.isFinite(max) && max > min ? { min, max } : null;
  }

  const step = 10 ** -digits;
  const snap = (v: number) => Number(v.toFixed(digits));
  let snappedWidth = snap(width);
  if (width < 1 && snappedWidth >= 1) snappedWidth = snap(1 - step);
  // Near a one-unit step, ordinary rounding can repeatedly return the
  // current integer span. Directional rounding prevents wheel zoom stalls.
  if (factor < 1 && snappedWidth >= span) {
    snappedWidth = snap(Math.floor(width / step) * step);
  } else if (factor > 1 && snappedWidth <= span) {
    snappedWidth = snap(Math.ceil(width / step) * step);
  }
  if (!(snappedWidth > 0) || snappedWidth < minWidth) return null;

  let min = snap(value - relative * snappedWidth);
  let max = snap(min + snappedWidth);
  // Snap without losing the mouse's anchor at the top or bottom edge.
  if (min > value) {
    min = snap(min - step);
    max = snap(min + snappedWidth);
  } else if (max < value) {
    min = snap(min + step);
    max = snap(min + snappedWidth);
  }
  return Number.isFinite(min) && Number.isFinite(max) && max > min ? { min, max } : null;
}

/**
 * Shift a fixed Y viewport by a screen distance. Positive delta moves the
 * traces down with the pointer, increasing both axis limits. Quantize the
 * translation (not the span), so dragging does not change the zoom scale.
 */
export function panYAxisRange(range: YAxisRange, deltaY: number, plotHeight: number): YAxisRange | null {
  const span = range.max - range.min;
  if (!(span > 0) || !Number.isFinite(span) || !(plotHeight > 0) ||
      !Number.isFinite(plotHeight) || !Number.isFinite(deltaY)) return null;
  const shift = (deltaY / plotHeight) * span;
  if (!Number.isFinite(shift)) return null;
  const wholeUnits = span >= 1 && Number.isInteger(range.min) && Number.isInteger(range.max);
  const digits = wholeUnits ? 0 : Math.max(2, 2 - Math.floor(Math.log10(span)));
  const offset = digits <= 100 ? Number(shift.toFixed(digits)) : shift;
  if (offset === 0) return range;
  const rawMin = range.min + offset;
  const rawMax = range.max + offset;
  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax) || rawMax <= rawMin) return null;

  // Floating-point sums such as 0.1 + 0.02 can be slightly off a tick
  // boundary. Normalize only roundoff, preserving any finer precision
  // present in an initially automatic range.
  const precision = Number.EPSILON * Math.max(Math.abs(rawMin), Math.abs(rawMax),
    Math.abs(range.min), Math.abs(range.max), Math.abs(offset)) * 8;
  const clean = (bound: number) => {
    const snapped = digits <= 100 ? Number(bound.toFixed(digits)) : bound;
    if (Math.abs(snapped - bound) <= precision) return snapped;
    const precise = Number(bound.toPrecision(15));
    return Math.abs(precise - bound) <= precision ? precise : bound;
  };
  const min = clean(rawMin);
  const max = clean(rawMax);
  // At extreme magnitudes a translation can lose representable precision.
  // Reject material scale changes rather than collapsing or widening the view.
  const scaleError = Math.abs((max - min) - span);
  if (max <= min || scaleError > Math.max(span * 1e-9, precision) || scaleError > span * 0.01) return null;
  return { min, max };
}

type PlotRect = { x: number; y: number; width: number; height: number };
/** Rendered grid margins, captured once so label reflow cannot move a plot mid-pan. */
export type YAxisPanLayout = readonly {
  left: number; right: number; top: number; bottom: number; height: number;
}[];

export function readYAxisPanLayout(chart: EChartsType, gridCount: number): YAxisPanLayout | null {
  if (chart.isDisposed() || gridCount < 1) return null;
  try {
    const width = chart.getWidth();
    const height = chart.getHeight();
    const model = (chart as unknown as {
      getModel: () => {
        getComponent: (type: string, index: number) => {
          coordinateSystem?: { getRect: () => PlotRect };
        } | null;
      };
    }).getModel();
    const grids: YAxisPanLayout[number][] = [];
    for (let index = 0; index < gridCount; index++) {
      const rect = model.getComponent("grid", index)?.coordinateSystem?.getRect();
      if (!rect || ![rect.x, rect.y, rect.width, rect.height, width, height].every(Number.isFinite) ||
          rect.width <= 0 || rect.height <= 0) return null;
      grids.push({ left: rect.x, right: width - rect.x - rect.width,
        top: rect.y, bottom: height - rect.y - rect.height, height: rect.height });
    }
    return grids;
  } catch {
    return null;
  }
}

export type AxisWheelTarget = { key: string; range: YAxisRange; anchor: number; plotHeight: number };

function readWheelTarget(chart: EChartsType, key: string, index: number, rect: PlotRect, y: number): AxisWheelTarget | null {
  const finder = { yAxisIndex: index };
  const min = chart.convertFromPixel(finder, rect.y + rect.height) as number;
  const max = chart.convertFromPixel(finder, rect.y) as number;
  const anchor = chart.convertFromPixel(finder, y) as number;
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(anchor) || max <= min) return null;
  return { key, range: { min, max }, anchor, plotHeight: rect.height };
}

/** All populated Y axes of the hovered plot, without touching other stacked groups. */
export function readPlotYAxisWheelTargets(
  chart: EChartsType,
  keys: readonly (string | null)[],
  stackedByUnit: boolean,
  gridIndex: number,
  y: number,
): AxisWheelTarget[] {
  if (chart.isDisposed()) return [];
  try {
    const model = (chart as unknown as {
      getModel: () => {
        getComponent: (type: string, index: number) => {
          coordinateSystem?: { getRect: () => PlotRect };
        } | null;
      };
    }).getModel();
    const rect = model.getComponent("grid", gridIndex)?.coordinateSystem?.getRect();
    if (!rect || rect.width <= 0 || rect.height <= 0 || y < rect.y || y > rect.y + rect.height) return [];
    return keys.flatMap((key, index) => {
      if (!key || (stackedByUnit && index !== gridIndex)) return [];
      const target = readWheelTarget(chart, key, index, rect, y);
      return target ? [target] : [];
    });
  } catch {
    return [];
  }
}

/** Compose wheel ticks against pending React ranges as well as rendered ranges.
 * If several ticks arrive before React commits, preserve the pointer's relative
 * height rather than repeatedly zooming from the same stale chart extent.
 */
export function applyYAxisWheelZoom(
  ranges: YAxisRanges,
  targets: readonly AxisWheelTarget[],
  factor: number,
): YAxisRanges {
  const next = { ...ranges };
  let changed = false;
  for (const target of targets) {
    const base = next[target.key] ?? target.range;
    const relative = (target.anchor - target.range.min) / (target.range.max - target.range.min);
    const anchor = base.min + Math.max(0, Math.min(1, relative)) * (base.max - base.min);
    const zoomed = zoomYAxisRange(base, anchor, factor);
    if (zoomed && (zoomed.min !== base.min || zoomed.max !== base.max)) {
      next[target.key] = zoomed;
      changed = true;
    }
  }
  return changed ? next : ranges;
}

/**
 * Ordinary wheel over a Y-axis gutter targets that axis. Alt+wheel inside a
 * plot targets its nearest populated Y-axis (the sole axis in stacked plots).
 * No target in legend, X-axis, inter-grid gaps or an empty axis gutter.
 */
export function readYAxisWheelTarget(
  chart: EChartsType,
  keys: readonly (string | null)[],
  stackedByUnit: boolean,
  x: number,
  y: number,
  alt: boolean,
  edgeTolerance = 0,
): AxisWheelTarget | null {
  if (chart.isDisposed() || x < 0 || x > chart.getWidth()) return null;
  try {
    const model = (chart as unknown as {
      getModel: () => {
        getComponent: (type: string, index: number) => {
          coordinateSystem?: { getRect: () => PlotRect };
        } | null;
      };
    }).getModel();
    let best: { key: string; index: number; rect: PlotRect; distance: number } | null = null;
    for (const [index, key] of keys.entries()) {
      if (!key) continue;
      const rect = model.getComponent("grid", stackedByUnit ? index : 0)?.coordinateSystem?.getRect();
      if (!rect || rect.width <= 0 || rect.height <= 0 || y < rect.y || y > rect.y + rect.height) continue;
      const right = !stackedByUnit && index === 1;
      const edge = right ? rect.x + rect.width : rect.x;
      const gutter = right ? x >= edge - edgeTolerance : x <= edge + edgeTolerance;
      const inside = x > rect.x && x < rect.x + rect.width;
      if (!gutter && !(alt && inside)) continue;
      const distance = Math.abs(x - edge);
      if (!best || distance < best.distance) best = { key, index, rect, distance };
    }
    const target = best;
    if (!target) return null;
    return readWheelTarget(chart, target.key, target.index, target.rect, y);
  } catch {
    // A layout or axis can disappear during a channel/page transition.
    return null;
  }
}
