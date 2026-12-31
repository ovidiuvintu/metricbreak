import { useCallback, useLayoutEffect, useRef, type PointerEvent, type MouseEvent } from "react";
import type { EChartsType } from "echarts/core";
import { panYAxisRange, readYAxisWheelTarget, type YAxisRange } from "./chartYAxisZoom";

interface YAxisPanInput {
  chart: EChartsType | null;
  scope: string;
  axisKeys: readonly (string | null)[];
  stackedByUnit: boolean;
  enabled: boolean;
  isOtherDragActive: () => boolean;
  onPanStart: () => void;
  onPanEnd: () => void;
  onPan: (scope: string, key: string, range: YAxisRange) => void;
}

type PanGesture = {
  pointerId: number;
  element: HTMLDivElement;
  chart: EChartsType;
  key: string;
  scope: string;
  originY: number;
  plotHeight: number;
  originalRange: YAxisRange;
  lastRange: YAxisRange;
  pendingY: number;
  frame: number | null;
};

function showPanCursor(element: HTMLDivElement, active: boolean) {
  if (active && element.dataset.yPanCursor !== "true") element.dataset.yPanCursor = "true";
  else if (!active && element.dataset.yPanCursor !== undefined) delete element.dataset.yPanCursor;
}

/** Capture drags that start on the Y-axis only; the plot retains its debugger gestures. */
export function useYAxisPan(input: YAxisPanInput) {
  const inputRef = useRef(input);
  inputRef.current = input;
  const activeRef = useRef<PanGesture | null>(null);
  const hoverElementRef = useRef<HTMLDivElement | null>(null);
  const suppressClickRef = useRef(false);

  const stopPan = useCallback(() => {
    const pan = activeRef.current;
    activeRef.current = null;
    if (pan) {
      if (pan.frame !== null) cancelAnimationFrame(pan.frame);
      if (pan.element.hasPointerCapture?.(pan.pointerId)) {
        pan.element.releasePointerCapture(pan.pointerId);
      }
      showPanCursor(pan.element, false);
      inputRef.current.onPanEnd();
    }
    if (hoverElementRef.current) showPanCursor(hoverElementRef.current, false);
    hoverElementRef.current = null;
  }, []);

  const keysSignature = JSON.stringify(input.axisKeys);
  useLayoutEffect(() => () => stopPan(), [
    input.chart, input.scope, input.enabled, keysSignature, stopPan,
  ]);

  const axisAt = (event: PointerEvent<HTMLDivElement> | MouseEvent<HTMLDivElement>) => {
    const { chart, enabled, axisKeys, stackedByUnit } = inputRef.current;
    if (!enabled || !chart || chart.isDisposed()) return null;
    const dom = chart.getDom();
    // Do not capture other interactive elements layered over the chart
    // (cursor badge, sample inspection, discontinuity buttons).
    if (!dom.contains(event.target as Node)) return null;
    const rect = dom.getBoundingClientRect();
    return readYAxisWheelTarget(chart, axisKeys, stackedByUnit,
      event.clientX - rect.left, event.clientY - rect.top, false, 4);
  };

  const publish = (pan: PanGesture, y: number) => {
    const { chart, scope, axisKeys, enabled, onPan } = inputRef.current;
    if (!enabled || pan.chart !== chart || chart.isDisposed() ||
        pan.scope !== scope || !axisKeys.includes(pan.key)) return;
    const range = panYAxisRange(pan.originalRange, y - pan.originY, pan.plotHeight);
    if (!range || (range.min === pan.lastRange.min && range.max === pan.lastRange.max)) return;
    pan.lastRange = range;
    onPan(pan.scope, pan.key, range);
  };

  const onPointerDownCapture = (event: PointerEvent<HTMLDivElement>) => {
    const { chart, scope, isOtherDragActive, onPanStart } = inputRef.current;
    if (activeRef.current) {
      event.stopPropagation();
      return;
    }
    suppressClickRef.current = false;
    if (event.button !== 0 || event.pointerType === "touch" || event.shiftKey || isOtherDragActive()) return;
    const target = axisAt(event);
    if (!target || !chart) return;
    event.preventDefault();
    event.stopPropagation();
    const element = event.currentTarget;
    activeRef.current = {
      pointerId: event.pointerId, element, chart, key: target.key, scope,
      originY: event.clientY, pendingY: event.clientY,
      plotHeight: target.plotHeight, originalRange: target.range, lastRange: target.range, frame: null,
    };
    suppressClickRef.current = true;
    element.setPointerCapture(event.pointerId);
    showPanCursor(element, true);
    onPanStart();
  };

  const onPointerMoveCapture = (event: PointerEvent<HTMLDivElement>) => {
    const pan = activeRef.current;
    if (pan) {
      event.stopPropagation();
      if (pan.pointerId !== event.pointerId) return;
      event.preventDefault();
      pan.pendingY = event.clientY;
      if (pan.frame === null) {
        // Redraw at most once per frame and always calculate against the
        // pointer-down viewport, not against the newly translated axis.
        pan.frame = requestAnimationFrame(() => {
          pan.frame = null;
          if (activeRef.current === pan) publish(pan, pan.pendingY);
        });
      }
      return;
    }
    const available = event.buttons === 0 && event.pointerType !== "touch" &&
      !inputRef.current.isOtherDragActive() && axisAt(event) !== null;
    const element = event.currentTarget;
    hoverElementRef.current = element;
    showPanCursor(element, available);
  };

  const finish = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const pan = activeRef.current;
    if (!pan || event.pointerId !== pan.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    if (!cancelled) publish(pan, event.clientY);
    stopPan();
  };

  return {
    activeRef,
    onPointerDownCapture,
    onPointerMoveCapture,
    onPointerUpCapture: (event: PointerEvent<HTMLDivElement>) => finish(event, false),
    onPointerCancelCapture: (event: PointerEvent<HTMLDivElement>) => finish(event, true),
    onLostPointerCapture: (event: PointerEvent<HTMLDivElement>) => finish(event, true),
    onPointerLeave: (event: PointerEvent<HTMLDivElement>) => {
      if (!activeRef.current) {
        showPanCursor(event.currentTarget, false);
        hoverElementRef.current = null;
      }
    },
    onClickCapture: (event: MouseEvent<HTMLDivElement>) => {
      if (!suppressClickRef.current) return;
      // An axis drag may end over the plot, where a click would seek.
      suppressClickRef.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
    onDoubleClickCapture: (event: MouseEvent<HTMLDivElement>) => {
      if (axisAt(event)) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
  };
}
