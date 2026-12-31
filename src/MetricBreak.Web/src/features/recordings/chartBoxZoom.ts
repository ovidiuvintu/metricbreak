import type { EChartsType } from "echarts/core";
import type { YAxisRange } from "./chartYAxisZoom";

export const BOX_ZOOM_DRAG_THRESHOLD_PX = 8;

export type PlotRect = { x: number; y: number; width: number; height: number };
type Point = { x: number; y: number };

export function readBoxZoomGrid(chart: EChartsType, gridIndex: number): PlotRect | null {
  if (chart.isDisposed()) return null;
  try {
    const model = (chart as unknown as {
      getModel: () => { getComponent: (type: string, index: number) => {
        coordinateSystem?: { getRect: () => PlotRect };
      } | null };
    }).getModel();
    const rect = model.getComponent("grid", gridIndex)?.coordinateSystem?.getRect();
    if (!rect || ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) ||
      rect.width <= 0 || rect.height <= 0) return null;
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  } catch {
    return null;
  }
}

/** Clamp to the plot where the gesture began. A nearly horizontal/vertical
 * selection uses the full other dimension; a click is not a zoom.
 */
export function resolveBoxZoomSelection(rect: PlotRect, start: Point, end: Point) {
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  const x0 = clamp(start.x, rect.x, rect.x + rect.width);
  const x1 = clamp(end.x, rect.x, rect.x + rect.width);
  const y0 = clamp(start.y, rect.y, rect.y + rect.height);
  const y1 = clamp(end.y, rect.y, rect.y + rect.height);
  const zoomX = Math.abs(x1 - x0) >= BOX_ZOOM_DRAG_THRESHOLD_PX;
  const zoomY = Math.abs(y1 - y0) >= BOX_ZOOM_DRAG_THRESHOLD_PX;
  if (!zoomX && !zoomY) return null;
  return {
    left: zoomX ? Math.min(x0, x1) : rect.x,
    right: zoomX ? Math.max(x0, x1) : rect.x + rect.width,
    top: zoomY ? Math.min(y0, y1) : rect.y,
    bottom: zoomY ? Math.max(y0, y1) : rect.y + rect.height,
    zoomX, zoomY,
  };
}

/** Snap outward so the selected rectangle is never cropped by tick rounding.
 * Broad selections have integer limits. Narrow selections use clean decimals.
 */
export function boxZoomYAxisRange(first: number, second: number): YAxisRange | null {
  const min = Math.min(first, second);
  const max = Math.max(first, second);
  const span = max - min;
  const minWidth = Math.max(Number.MIN_VALUE * 64, Math.max(Math.abs(min), Math.abs(max)) * Number.EPSILON * 64);
  if (!Number.isFinite(span) || !(span >= minWidth)) return null;
  if (span >= 1) return { min: Math.floor(min), max: Math.ceil(max) };

  // Avoid rounding a sub-unit selection into a whole-unit viewport.
  // Extra precision is only needed when its outward rounding crosses 1.
  for (let digits = 1 - Math.floor(Math.log10(span)); digits <= 100; digits++) {
    const scale = 10 ** digits;
    const low = Number((Math.floor(min * scale) / scale).toFixed(digits));
    const high = Number((Math.ceil(max * scale) / scale).toFixed(digits));
    if (Number.isFinite(low) && Number.isFinite(high) &&
      low <= min && high >= max && high - low < 1 && high > low) {
      return { min: low, max: high };
    }
    // Floating-point precision cannot be improved beyond the raw values.
    if (digits >= 17 - Math.floor(Math.log10(Math.max(Math.abs(min), Math.abs(max))))) break;
  }
  return { min, max };
}
