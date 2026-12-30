import { useLayoutEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { EChartsType } from "echarts/core";

import type { InvestigationBookmark } from "../investigations/investigationTypes";
import type { SampleRangeItem } from "./sampleTypes";
import type { ChartViewportSnapshot } from "./RecordingChart";
import { readChartPlotFrame, readSequenceViewport, snapshotSequenceViewport, type ChartPlotFrame } from "./chartDataZoom";
import { buildFirstSeriesMarkLine, type buildRecordingChartOption } from "./recordingChartOptions";

export const CURSOR_LABEL_PAGE_HOLD = 128;

export type PendingChartViewport =
  | { kind: "reset" }
  | { kind: "restore"; sequence: number; visibleWidth: number; anchor: number };

interface ChartCursorSyncInput {
  chart: EChartsType | null;
  sessionId: string;
  pageStart: number;
  pageEnd: number;
  sampleCount: number;
  samples: SampleRangeItem[];
  option: ReturnType<typeof buildRecordingChartOption>["option"];
  currentSequence: number | null;
  previewSequence: number | null;
  playbackState: string;
  showCursor: boolean;
  cursorHovered: boolean;
  paletteMode: "light" | "dark";
  investigationBookmarks: InvestigationBookmark[];
  pageWindowRef: RefObject<{ pageStart: number; pageEnd: number }>;
  latestViewportRef: RefObject<ChartViewportSnapshot | null>;
  pendingChartViewportRef: RefObject<PendingChartViewport | null>;
  dragRef: RefObject<{ sequence: number } | null>;
  cursorHandleRef: RefObject<HTMLDivElement | null>;
  setCursorLabelX: (pixel: number | null) => void;
  setPlotFrame: Dispatch<SetStateAction<ChartPlotFrame | null>>;
}

export function useChartCursorSync({
  chart, sessionId, pageStart, pageEnd, sampleCount, samples, option, currentSequence,
  previewSequence, playbackState, showCursor, cursorHovered, paletteMode,
  investigationBookmarks, pageWindowRef, latestViewportRef, pendingChartViewportRef,
  dragRef, cursorHandleRef, setCursorLabelX, setPlotFrame,
}: ChartCursorSyncInput) {
  // Follow replay within a zoomed viewport without changing the zoom width.
  // Only a replay-position change can move the viewport: manual zoom/pan stays
  // untouched while paused. Chart pages retain their existing navigation rules.
  const lastChartReplayRef = useRef<{ sessionId: string; pageStart: number; sequence: number | null; playbackState: string } | null>(null);

  // Keep the HTML handle aligned with the actual visible plot, not the canvas.
  // ECharts applies the new axis in its layout update, before paint. This has
  // to run in that same pass: once zoomed, one sample is many pixels, and a
  // badge that moves on the next frame no longer sits on the cursor line.
  useLayoutEffect(() => {
    if (!chart || chart.isDisposed()) return;

    let disposed = false;
    let frame: number | null = null;
    let lastMarkLineKey: string | null = null;
    const updateMarkLine = (markLine: ReturnType<typeof buildFirstSeriesMarkLine>) => {
      const seriesId = (option.series?.[0] as { id?: string } | undefined)?.id;
      if (!seriesId || chart.isDisposed()) return;
      const value = markLine ?? { data: [] };
      const key = JSON.stringify([seriesId, value]);
      if (key === lastMarkLineKey) return;
      try {
        // ECharts replaceMerge preserves component indices. Removing an
        // earlier channel can leave null slots before the new marker host.
        const series = chart.getOption().series as Array<{ id?: string; type?: string } | null> | undefined;
        if (!series?.some(item => item?.id === seriesId && item.type)) return;
        chart.setOption({ series: [{ id: seriesId, markLine: value }] }, { lazyUpdate: true });
        lastMarkLineKey = key;
      } catch {
        // A transient series-merge failure must not hide a valid HTML badge.
        // Leave the key unchanged so the next finished/replay update can retry.
      }
    };
    const previous = lastChartReplayRef.current;
    const replayMoved = previous?.sessionId === sessionId &&
      previous.pageStart === pageStart && previous.sequence !== currentSequence;
    const playbackStarted = previous?.sessionId === sessionId &&
      previous.pageStart === pageStart && playbackState === "playing" &&
      previous.playbackState !== "playing";
    lastChartReplayRef.current = { sessionId, pageStart, sequence: currentSequence, playbackState };
    // Follow on actual replay movement or when Play resumes; leave manual
    // zooming and panning untouched otherwise. Preserve the zoom width.
    let followPending = (replayMoved || playbackStarted) && previewSequence === null;

    const publishPlotFrame = () => {
      try {
        const frame = readChartPlotFrame(chart, pageStart, pageEnd);
        if (!frame) return;
        setPlotFrame((current) => {
          if (
            current &&
            Math.abs(current.left - frame.left) < 0.5 &&
            Math.abs(current.width - frame.width) < 0.5 &&
            Math.abs(current.axisTop - frame.axisTop) < 0.5 &&
            Math.abs(current.plotTop - frame.plotTop) < 0.5 &&
            Math.abs(current.min - frame.min) < 0.05 &&
            Math.abs(current.max - frame.max) < 0.05
          ) {
            return current;
          }
          return frame;
        });
      } catch {
        // Chart can throw while it is disposing or replacing axes.
      }
    };

    const rememberViewport = () => {
      if (chart.isDisposed()) return;
      const { pageStart: ps, pageEnd: pe } = pageWindowRef.current;
      const viewport = readSequenceViewport(chart, ps, pe);
      if (!viewport) return;
      latestViewportRef.current = snapshotSequenceViewport(viewport, sampleCount);
    };

    const update = () => {
      if (disposed || chart.isDisposed()) return;
      rememberViewport();
      const pending = pendingChartViewportRef.current;
      const samplesReady = samples.length > 0
        && samples[0].sequence >= pageStart
        && samples[samples.length - 1].sequence < pageEnd;
      if (pending && samplesReady) {
        try {
          const axis = (chart.getOption().xAxis as Array<{ min?: number; max?: number }> | undefined)?.[0];
          const axisReady = Number(axis?.min) === pageStart
            && Number(axis?.max) === Math.max(pageStart + 1, pageEnd - 1);
          if (axisReady) {
            pendingChartViewportRef.current = null;
            const viewport = readSequenceViewport(chart, pageStart, pageEnd);
            if (viewport) {
              if (pending.kind === "reset") {
                if (viewport.startPercent > 0.5 || viewport.endPercent < 99.5) {
                  chart.dispatchAction({
                    type: "dataZoom",
                    dataZoomIndex: 0,
                    start: 0,
                    end: 100,
                  });
                  return;
                }
              } else {
                const fullSpan = Math.max(0.001, viewport.fullMax - viewport.fullMin);
                const width = Math.min(Math.max(pending.visibleWidth, 1), fullSpan);
                const min = Math.max(
                  viewport.fullMin,
                  Math.min(viewport.fullMax - width, pending.sequence - width * pending.anchor),
                );
                chart.dispatchAction({
                  type: "dataZoom",
                  dataZoomIndex: 0,
                  start: ((min - viewport.fullMin) / fullSpan) * 100,
                  end: ((min + width - viewport.fullMin) / fullSpan) * 100,
                });
                return;
              }
            }
          }
        } catch {
          // Axis is still settling after the window change.
        }
      }
      if (dragRef.current) return;
      publishPlotFrame();
      const sequence = showCursor ? previewSequence ?? currentSequence : null;
      if (!showCursor) {
        setCursorLabelX(null);
        try {
          const seriesId = (option.series?.[0] as { id?: string } | undefined)?.id;
          if (seriesId && (option.series as unknown[]).length > 0) {
            const markLine = buildFirstSeriesMarkLine({
              cursorSequence: null,
              pageStart,
              pageEnd,
              seriesLength: (option.series as unknown[]).length,
              cursorHovered,
              previewSequence,
              paletteMode: paletteMode,
              bookmarks: investigationBookmarks,
            });
            updateMarkLine(markLine);
          }
        } catch {
          // Chart can throw while it is disposing.
        }
        return;
      }
      if (sequence === null || sequence < pageStart || sequence >= pageEnd ||
          samples.length === 0) {
        setCursorLabelX(null);
        return;
      }
      // A playback slide can render before the sample slice catches up. Keep
      // positioning the badge from the axis that is actually on screen.
      const samplesBehind = samples[0].sequence < pageStart;
      if (
        samples[0].sequence >= pageEnd ||
        (samplesBehind && pageStart - samples[0].sequence > CURSOR_LABEL_PAGE_HOLD)
      ) {
        setCursorLabelX(null);
        return;
      }
      try {
        // During page transitions, ECharts may still expose the previous axes.
        // Keep the badge where it is until those axes match the new window.
        const axis = (chart.getOption().xAxis as Array<{ min?: number; max?: number }> | undefined)?.[0];
        if (Number(axis?.min) !== pageStart ||
            Number(axis?.max) !== Math.max(pageStart + 1, pageEnd - 1)) {
          return;
        }

        const viewport = readSequenceViewport(chart, pageStart, pageEnd);
        if (!viewport) {
          setCursorLabelX(null);
          return;
        }
        const {
          visibleMin,
          visibleMax,
          visibleWidth,
          fullMin,
          fullMax,
        } = viewport;
        const fullWidth = Math.max(0.001, fullMax - fullMin);

        if (!dragRef.current) {
          const seriesId = (option.series?.[0] as { id?: string } | undefined)?.id;
          if (seriesId && (option.series as unknown[]).length > 0) {
            const markLine = buildFirstSeriesMarkLine({
              cursorSequence: sequence,
              pageStart,
              pageEnd,
              seriesLength: (option.series as unknown[]).length,
              cursorHovered,
              previewSequence,
              paletteMode: paletteMode,
              bookmarks: investigationBookmarks,
              visibleMin,
              visibleMax,
            });
            updateMarkLine(markLine);
          }
        }

        if (followPending) {
          followPending = false;
          // A forward cursor leaving the right edge returns near 80% of the
          // viewport; reverse playback follows from the left at 20%.
          // Preserve the exact zoom width, including near page boundaries.
          if (visibleWidth > 0 && visibleWidth < fullWidth - 0.001 &&
              (sequence < visibleMin || sequence > visibleMax)) {
            const forward = previous?.sequence == null || sequence >= previous.sequence;
            const anchor = forward ? 0.8 : 0.2;
            const shiftedMin = Math.max(fullMin, Math.min(fullMax - visibleWidth,
              sequence - visibleWidth * anchor));
            const newStart = (shiftedMin - fullMin) / fullWidth * 100;
            const newEnd = (shiftedMin + visibleWidth - fullMin) / fullWidth * 100;
            chart.dispatchAction({
              type: "dataZoom", dataZoomIndex: 0,
              start: newStart, end: newEnd,
            });
            // datazoom/finished will update the handle after layout.
            return;
          }
        }

        // Never render the cursor outside the zoomed plot. In particular,
        // checking pixel <= chart.getWidth() is insufficient here.
        if (sequence < visibleMin - 0.001 || sequence > visibleMax + 0.001) {
          setCursorLabelX(null);
          return;
        }
        const pixel = chart.convertToPixel({ xAxisIndex: 0 }, sequence) as number;
        const leftPixel = chart.convertToPixel({ xAxisIndex: 0 }, visibleMin) as number;
        const rightPixel = chart.convertToPixel({ xAxisIndex: 0 }, visibleMax) as number;
        if (!Number.isFinite(pixel) || !Number.isFinite(leftPixel) ||
            !Number.isFinite(rightPixel) ||
            pixel < Math.min(leftPixel, rightPixel) - 1 ||
            pixel > Math.max(leftPixel, rightPixel) + 1) {
          setCursorLabelX(null);
          return;
        }
        // The badge and the cursor line share this pixel. Clamping the badge
        // toward the chart edge pulls it off the line once the view is zoomed.
        if (cursorHandleRef.current) cursorHandleRef.current.style.left = `${pixel}px`;
        setCursorLabelX(pixel);
      } catch {
        setCursorLabelX(null);
      }
    };
    const scheduleUpdate = () => {
      if (disposed || frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        update();
      });
    };
    chart.on("finished", scheduleUpdate);
    // Zoom and playback both move the cursor line in this layout pass.
    // Positioning the badge on the next frame leaves it a sample behind
    // once the view is zoomed in.
    let updatingCursor = false;
    const updateCursorNow = () => {
      if (updatingCursor) return;
      updatingCursor = true;
      try {
        update();
      } finally {
        updatingCursor = false;
      }
    };
    chart.on("datazoom", updateCursorNow);
    updateCursorNow();
    const observer = new ResizeObserver(scheduleUpdate);
    observer.observe(chart.getDom());
    return () => {
      disposed = true;
      if (frame !== null) cancelAnimationFrame(frame);
      observer.disconnect();
      if (!chart.isDisposed()) {
        chart.off("finished", scheduleUpdate);
        chart.off("datazoom", updateCursorNow);
      }
    };
  // Hover, palette, bookmarks and refs are read when the effect runs. Re-running
  // the layout pass for each of them would reposition the cursor mid-interaction.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, sessionId, currentSequence, showCursor, previewSequence, playbackState, pageStart, pageEnd, sampleCount, samples, option]);
}
