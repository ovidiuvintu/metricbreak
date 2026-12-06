import type { BookmarkChartState } from "./investigationTypes";

/** Matches the recording chart page. A visible span wider than this is not a zoom. */
export const CHART_PAGE_SIZE = 5000;

export const BOOKMARK_SPAN_BEFORE = 40;
export const BOOKMARK_SPAN_AFTER = 10;

export function bookmarkSampleWindow(
  sequence: number,
  sampleCount: number,
): { start: number; count: number } | null {
  if (!Number.isSafeInteger(sequence) || sequence < 0 || sampleCount < 1) return null;
  const start = Math.max(0, sequence - BOOKMARK_SPAN_BEFORE);
  const end = Math.min(sampleCount, sequence + BOOKMARK_SPAN_AFTER + 1);
  const count = end - start;
  if (count < 1) return null;
  return { start, count };
}

export type { BookmarkChartState };

export interface ChartViewportPercents {
  pageStart: number;
  dataZoomStartPercent: number;
  dataZoomEndPercent: number;
}

export function visibleSampleWindow(
  sampleCount: number,
  viewport: ChartViewportPercents,
): { start: number; count: number } | null {
  if (sampleCount < 1 || viewport.pageStart < 0 || viewport.pageStart >= sampleCount) {
    return null;
  }

  const pageEnd = Math.min(sampleCount, viewport.pageStart + CHART_PAGE_SIZE);
  const fullMin = viewport.pageStart;
  const fullMax = Math.max(fullMin + 1, pageEnd - 1);
  const fullWidth = Math.max(0.001, fullMax - fullMin);
  const startPercent = clampPercent(viewport.dataZoomStartPercent);
  const endPercent = Math.max(startPercent, clampPercent(viewport.dataZoomEndPercent));
  const visibleMin = fullMin + fullWidth * startPercent / 100;
  const visibleMax = fullMin + fullWidth * endPercent / 100;
  const start = Math.max(0, Math.floor(visibleMin + 1e-6));
  const end = Math.min(sampleCount - 1, Math.floor(visibleMax + 1e-6));
  const count = end - start + 1;
  if (count < 1) return null;
  return { start, count: Math.min(count, CHART_PAGE_SIZE) };
}

/**
 * The window stored on a bookmark. A view of the whole recording keeps the
 * channels but uses a short span around the sample.
 */
export function resolveBookmarkWindow(
  sequence: number,
  sampleCount: number,
  viewport: ChartViewportPercents | null,
): { start: number; count: number } | null {
  const short = bookmarkSampleWindow(sequence, sampleCount);
  if (!short || !viewport) return short;

  const visible = visibleSampleWindow(sampleCount, viewport);
  if (!visible) return short;

  const pageSpan = Math.min(CHART_PAGE_SIZE, sampleCount - Math.max(0, viewport.pageStart));
  const zoomedOut = visible.count >= pageSpan * 0.9 || visible.count >= sampleCount * 0.9;
  const containsSample = sequence >= visible.start && sequence < visible.start + visible.count;
  if (zoomedOut || !containsSample) return short;
  return visible;
}

export function captureBookmarkChart(input: {
  sampleSequence: number;
  sampleCount: number;
  channels: { channelId: string; name: string }[];
  selectedChannelIds: string[];
  axisPins: Record<string, "left" | "right" | undefined>;
  rightAxisChannelIds: string[];
  viewport: ChartViewportPercents | null;
}): BookmarkChartState | null {
  const selected = input.selectedChannelIds.flatMap((channelId) => {
    const channel = input.channels.find((item) => item.channelId === channelId);
    return channel?.name.trim() ? [channel] : [];
  });
  if (selected.length === 0) return null;

  const window = resolveBookmarkWindow(input.sampleSequence, input.sampleCount, input.viewport);
  if (!window) return null;

  const axisPins = selected.flatMap((channel) => {
    const side = input.axisPins[channel.channelId];
    if (side !== "left" && side !== "right") return [];
    return [{ channelName: channel.name, side }];
  });
  const rightAxisNames = selected
    .filter((channel) => input.rightAxisChannelIds.includes(channel.channelId))
    .map((channel) => channel.name);

  return {
    windowStart: window.start,
    windowCount: window.count,
    channelNames: selected.map((channel) => channel.name),
    rightAxisNames,
    axisPins,
  };
}

/** Right-axis names for a frozen bookmark, with an explicit pin winning over the saved axis. */
export function bookmarkChartRightNames(chart: BookmarkChartState): string[] {
  const pins = chart.axisPins ?? [];
  const right = chart.rightAxisNames ?? [];
  return chart.channelNames.filter((name) => {
    const pin = pins.find((item) => item.channelName.toLowerCase() === name.toLowerCase());
    if (pin) return pin.side === "right";
    return right.some((item) => item.toLowerCase() === name.toLowerCase());
  });
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}
