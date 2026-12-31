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

type PlotRect = { x: number; y: number; width: number; height: number };
type AxisWheelTarget = { key: string; range: YAxisRange; anchor: number };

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
      const gutter = right ? x >= edge : x <= edge;
      const inside = x > rect.x && x < rect.x + rect.width;
      if (!gutter && !(alt && inside)) continue;
      const distance = Math.abs(x - edge);
      if (!best || distance < best.distance) best = { key, index, rect, distance };
    }
    const target = best;
    if (!target) return null;
    const finder = { yAxisIndex: target.index };
    const min = chart.convertFromPixel(finder, target.rect.y + target.rect.height) as number;
    const max = chart.convertFromPixel(finder, target.rect.y) as number;
    const anchor = chart.convertFromPixel(finder, y) as number;
    if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(anchor) || max <= min) return null;
    return { key: target.key, range: { min, max }, anchor };
  } catch {
    // A layout or axis can disappear during a channel/page transition.
    return null;
  }
}
