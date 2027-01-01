import { colors } from "../../theme/tokens";
import type { ChannelMetadata } from "./channelMetadata";
import type { SampleRangeItem } from "./sampleTypes";
import type { InvestigationBookmark } from "../investigations/investigationTypes";
import { AXIS_RANGE_MIN_SCALE, isNumericChartChannel, numericPlotValue } from "./chartAxisAssignment";
import { EMPTY_Y_AXIS_RANGES, yAxisZoomKey, type YAxisRanges, type YAxisRange, type YAxisPanLayout } from "./chartYAxisZoom";
import { sequenceInZoomedViewport } from "./chartDataZoom";
import { recordingSeriesPoints, formatGapDuration, type ChartSamplingGap } from "./chartSamplingGaps";
import {
  buildTimelineEventScatterSeries,
  timelineEventMarkerY,
  timelineEventsOnPage,
  type ChartTimelineEntry,
} from "./chartTimelineMarks";
import {
  assignChartSeriesColors,
  getAxisTemperatureAccent,
  getSeriesColor,
  type createChartTheme,
} from "../../theme/chartTheme";

type ChartMarkLine = {
  silent?: boolean;
  symbol?: string;
  animation?: boolean;
  label?: { show: boolean };
  data: Array<Record<string, unknown>>;
};

export function buildFirstSeriesMarkLine(params: {
  cursorSequence: number | null;
  pageStart: number;
  pageEnd: number;
  seriesLength: number;
  cursorHovered: boolean;
  previewSequence: number | null;
  paletteMode: "light" | "dark";
  bookmarks: InvestigationBookmark[];
  visibleMin?: number;
  visibleMax?: number;
  }): ChartMarkLine | undefined {
  const bookmarkColor = params.paletteMode === "dark" ? "#C792EA" : "#6D28D9";
  const data: Array<Record<string, unknown>> = [];
  const zoomClips =
    params.visibleMin !== undefined && params.visibleMax !== undefined;

  const cursorOnPage =
    params.cursorSequence !== null &&
    params.cursorSequence >= params.pageStart &&
    params.cursorSequence < params.pageEnd;

  const cursorInView =
    cursorOnPage &&
    (!zoomClips ||
      sequenceInZoomedViewport(
        params.cursorSequence!,
        params.visibleMin!,
        params.visibleMax!,
      ));

  if (cursorInView && params.seriesLength > 0) {
    data.push({
      xAxis: params.cursorSequence,
      lineStyle: {
        color: "#F59E0B",
        width: params.cursorHovered || params.previewSequence !== null ? 4 : 2.5,
        type: "solid",
        opacity: 1,
      },
    });
  }

  const bookmarksBySequence = new Map<number, InvestigationBookmark[]>();
  for (const bookmark of params.bookmarks) {
    const sequence = bookmark.sampleSequence;
    if (sequence < params.pageStart || sequence >= params.pageEnd ||
        (zoomClips && !sequenceInZoomedViewport(sequence, params.visibleMin!, params.visibleMax!))) {
      continue;
    }

    const group = bookmarksBySequence.get(sequence);
    if (group) group.push(bookmark);
    else bookmarksBySequence.set(sequence, [bookmark]);
  }

  for (const [sequence, group] of bookmarksBySequence) {
    const bookmark = group[0];
    const label = group.length === 1
      ? bookmark.title?.trim() || "Sample " + sequence.toLocaleString()
      : group.length + " bookmarks at sample " + sequence.toLocaleString();

    data.push({
      xAxis: bookmark.sampleSequence,
      name: bookmark.bookmarkId,
      bookmarkSequence: bookmark.sampleSequence,
      silent: false,
      lineStyle: {
        color: bookmarkColor,
        width: 1.5,
        type: "dashed",
        opacity: 0.85,
      },
      label: { show: false },
      emphasis: {
        label: {
          show: true,
          formatter: label,
          color: bookmarkColor,
          fontSize: 10,
        },
        lineStyle: {
          width: 2.5,
          opacity: 1,
        },
      },
    });
  }

  if (data.length === 0) {
    return undefined;
  }

  return {
    silent: true,
    symbol: "none",
    animation: false,
    label: { show: false },
    data,
  };
}

function noDataAxisSpan(start: number, end: number, pageStart: number, pageEnd: number): [number, number] {
  const left = Math.max(pageStart, start - 0.5);
  const right = Math.min(pageEnd, end + 0.5);
  return [left, Math.max(left + 0.25, right)];
}

function noDataLabelFits(start: number, end: number, pageStart: number, pageEnd: number): boolean {
  const visible = Math.max(1, pageEnd - pageStart);
  return (end - start + 1) / visible >= 0.06;
}

function findNoDataWindows(samples: SampleRangeItem[], channelIds: string[]) {
  const windows: { start: number; end: number }[] = [];
  if (!channelIds.length) return windows;
  let start: number | null = null;
  let previous: number | null = null;
  for (const sample of samples) {
    const missing = channelIds.every((id) => numericPlotValue(sample, id) === null);
    if (start !== null && (!missing || (previous !== null && sample.sequence !== previous + 1))) {
      windows.push({ start, end: previous! });
      start = null;
    }
    if (missing && start === null) start = sample.sequence;
    previous = sample.sequence;
  }
  if (start !== null && previous !== null) windows.push({ start, end: previous });
  return windows;
}

type PlottedSeriesMeta = {
  yAxisIndex: number;
  color: string;
  channelName: string;
  unit: string | null;
};

// Same dash length for every right-axis series. A shared pixel pattern keeps
// the gaps identical even when several dashed traces share that axis.
const RIGHT_AXIS_DASH = [8, 5];

function seriesLineStyleForAxis(
  yAxisIndex: number,
  baseWidth: number,
) {
  const width = Math.max(1.35, baseWidth);
  return {
    type: (yAxisIndex === 1 ? RIGHT_AXIS_DASH : "solid") as "solid" | number[],
    width,
    opacity: 1,
  };
}

const OVERLAP_MIN_POINTS = 12;
const OVERLAP_SHARE = 0.45;
function seriesMostlyOverlap(
  left: [number, number | null][],
  right: [number, number | null][],
): boolean {
  const length = Math.min(left.length, right.length);
  if (length === 0) return false;
  const stride = Math.max(1, Math.floor(length / 400));
  const pairs: [number, number][] = [];
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < length; index += stride) {
    const a = left[index]?.[1];
    const b = right[index]?.[1];
    if (typeof a !== "number" || typeof b !== "number") continue;
    pairs.push([a, b]);
    min = Math.min(min, a, b);
    max = Math.max(max, a, b);
  }
  if (pairs.length < OVERLAP_MIN_POINTS) return false;
  const tolerance = Math.max((max - min) * 0.02, Math.abs(max) * 1e-6, 1e-9);
  let close = 0;
  for (const [a, b] of pairs) {
    if (Math.abs(a - b) <= tolerance) close += 1;
  }
  return close / pairs.length >= OVERLAP_SHARE;
}

function revealOverlappingSeries(
  built: { config: {
    yAxisIndex: number;
    data: [number, number | null][];
    lineStyle: { opacity: number };
    emphasis: { lineStyle: { opacity: number } };
  } }[],
): void {
  const parent = built.map((_, index) => index);
  const find = (index: number): number => {
    let cursor = index;
    while (parent[cursor] !== cursor) {
      parent[cursor] = parent[parent[cursor]];
      cursor = parent[cursor];
    }
    return cursor;
  };
  const unite = (left: number, right: number) => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot !== rightRoot) parent[rightRoot] = leftRoot;
  };

  for (let left = 0; left < built.length; left += 1) {
    for (let right = left + 1; right < built.length; right += 1) {
      if (built[left].config.yAxisIndex !== built[right].config.yAxisIndex) continue;
      if (seriesMostlyOverlap(built[left].config.data, built[right].config.data)) {
        unite(left, right);
      }
    }
  }

  const clusters = new Map<number, number[]>();
  for (let index = 0; index < built.length; index += 1) {
    const root = find(index);
    const cluster = clusters.get(root) ?? [];
    cluster.push(index);
    clusters.set(root, cluster);
  }

  for (const cluster of clusters.values()) {
    if (cluster.length < 2) continue;
    cluster.forEach((seriesIndex, slot) => {
      const { config } = built[seriesIndex];
      const opacity = 0.88 - (slot / (cluster.length - 1)) * 0.4;
      config.lineStyle.opacity = opacity;
      config.emphasis.lineStyle.opacity = Math.min(0.92, opacity + 0.08);
    });
  }
}

function formatSequenceTick(value: number): string {
  if (!Number.isFinite(value)) return "";
  return Math.round(value).toLocaleString();
}

function formatNumericTick(value: number, extent?: YAxisRange): string {
  if (!Number.isFinite(value)) return "";
  if (value === 0) return "0";
  const absolute = Math.abs(value);
  const rawSpan = extent ? extent.max - extent.min : undefined;
  // When all nonzero measurements are identical, ECharts expands the
  // automatic range around their magnitude.
  const span = rawSpan === 0 && extent ? Math.abs(extent.min) : rawSpan;
  const magnitude = absolute >= 1_000_000_000 ? { scale: 1_000_000_000, suffix: "G" }
    : absolute >= 1_000_000 ? { scale: 1_000_000, suffix: "M" }
    : absolute >= 1_000 ? { scale: 1_000, suffix: "K" }
    : undefined;
  // Compact suffixes are helpful on a broad axis, but lose distinct ticks on
  // tightly grouped data (e.g. 10,000.01 and 10,000.02 would both be 10.0K).
  if (magnitude && (span === undefined || span >= magnitude.scale)) {
    return `${(value / magnitude.scale).toFixed(1)}${magnitude.suffix}`;
  }

  // Default toLocaleString rounds to three decimal places. Preserve small
  // real sensor values, including scales set by ECharts' automatic ticks.
  const digits = Math.max(3,
    span !== undefined && span > 0 && Number.isFinite(span) ? 2 - Math.floor(Math.log10(span)) : 0,
    1 - Math.floor(Math.log10(absolute)));
  if (digits > 12 || absolute < 1e-6 || absolute >= 1e21) {
    return Number(value.toPrecision(15)).toString();
  }
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

// Whole-unit zoom uses actual integer bounds and tick spacing. For sub-unit
// zoom, format to the viewport's precision instead of exposing float noise.
function formatZoomedNumericTick(value: number, range: YAxisRange): string {
  if (!Number.isFinite(value)) return "";
  const span = range.max - range.min;
  if (span >= 1 && Number.isInteger(range.min) && Number.isInteger(range.max)) {
    return value.toLocaleString(undefined, { maximumFractionDigits: 0 });
  }
  const digits = Math.max(0, 2 - Math.floor(Math.log10(span)));
  if (digits > 20 || Math.abs(value) >= 1e21) {
    return Number(value.toPrecision(15)).toString();
  }
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

/** Round up to a readable axis ceiling (1.2K, 1.5K, 2K, 5K, 10K, 12K, …). */
function niceCeilAxisMax(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return value;

  const exponent = Math.floor(Math.log10(value));
  const base = 10 ** exponent;
  const niceMantissas = [1, 1.1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12];

  for (const mantissa of niceMantissas) {
    if (mantissa * base >= value - value * 1e-12) return mantissa * base;
  }

  return 10 * base;
}

type BuiltChartSeries = {
  config: {
    yAxisIndex: number;
    data: [number, number | null][];
  };
};

function computeSeriesAxisExtent(
  builtSeries: BuiltChartSeries[],
  axisIndex: number,
): { dataMin: number; dataMax: number } | null {
  let dataMin = Number.POSITIVE_INFINITY;
  let dataMax = Number.NEGATIVE_INFINITY;

  for (const { config } of builtSeries) {
    if (config.yAxisIndex !== axisIndex) continue;
    for (const [, y] of config.data) {
      if (typeof y !== "number" || !Number.isFinite(y)) continue;
      dataMin = Math.min(dataMin, y);
      dataMax = Math.max(dataMax, y);
    }
  }

  if (!Number.isFinite(dataMax)) return null;
  if (!Number.isFinite(dataMin)) dataMin = 0;
  return { dataMin, dataMax };
}

/**
 * Extra headroom on the right axis when dual Y-axes are active keeps high-magnitude
 * series from visually lining up with unrelated left-axis gridlines.
 */
function computeRightAxisMax(
  extent: { dataMin: number; dataMax: number },
): number {
  const span = Math.max(
    extent.dataMax - extent.dataMin,
    Math.abs(extent.dataMax) * 0.08,
    AXIS_RANGE_MIN_SCALE,
  );
  const paddedMax = Math.max(
    extent.dataMax + span * 0.28,
    extent.dataMax * 1.35,
  );
  return niceCeilAxisMax(paddedMax);
}

function buildYAxisTitle(entries: PlottedSeriesMeta[]): string {
  if (entries.length === 0) return "";

  if (entries.length === 1) {
    const entry = entries[0];
    return entry.unit
      ? `${entry.channelName} (${entry.unit})`
      : entry.channelName;
  }

  const units = [
    ...new Set(
      entries
        .map((entry) => entry.unit?.trim())
        .filter((unit): unit is string => !!unit),
    ),
  ];

  if (units.length === 1) return units[0];
  if (units.length > 1) return units.join(" · ");
  return "";
}

function buildYAxisStyling(
  entries: PlottedSeriesMeta[],
  neutralColor: string,
  sharedAxisGroupAccent?: string,
) {
  const shared = entries.length > 1;
  const accentColor = shared
    ? (sharedAxisGroupAccent ?? neutralColor)
    : entries[0]?.color ?? neutralColor;

  return {
    name: buildYAxisTitle(entries),
    accentColor,
    axisLineOpacity: shared ? 0.35 : 0.7,
    labelOpacity: shared ? 1 : 1,
  };
}

export function formatChannelSeriesLabel(
  channel: ChannelMetadata,
  onRightAxis: boolean,
  includeAxisSide: boolean,
): string {
  const base = channel.unit
    ? `${channel.name} (${channel.unit})`
    : channel.name;

  if (!includeAxisSide) return base;

  const side = onRightAxis ? "Right Y-axis" : "Left Y-axis";
  return `${base} — ${side}`;
}

function getLineWidth(sampleCount: number): number {
  if (sampleCount <= 100) return 2.5;
  if (sampleCount <= 500) return 2;
  if (sampleCount <= 2000) return 1.75;
  return 1.5;
}

function stackedUnitForChannel(channel: ChannelMetadata) {
  const metadataUnit = channel.unit?.trim();
  if (metadataUnit) {
    return { key: `unit:${metadataUnit.toLowerCase()}`, label: metadataUnit, inferred: false };
  }

  const suffix = channel.name.match(/_(bpm|psi|lbs|gpt)$/i)?.[1];
  if (suffix) {
    const unit = suffix.toLowerCase();
    return { key: `unit:${unit}`, label: `${unit} (from name)`, inferred: true };
  }

  return {
    key: `channel:${channel.channelId}`,
    label: channel.name,
    inferred: false,
  };
}

// Chrome on Windows hides the mouse pointer about two seconds after it
// stops on a canvas, then shows it again on the next move. Hit-testing
// stays on the viewport div under the canvas, and that div's cursor is
// written only when the shape under the pointer actually changes.
interface RecordingChartOptionInput {
  channels: ChannelMetadata[];
  plotSamples: SampleRangeItem[];
  selectedChannelIds: string[];
  rightAxisSet: ReadonlySet<string>;
  hasRightAxis: boolean;
  chartTheme: ReturnType<typeof createChartTheme>;
  currentSequence: number | null;
  selectedTimelineEventSequence?: number | null;
  showCursor: boolean;
  cursorHovered: boolean;
  previewSequence: number | null;
  plotPageStart: number;
  plotPageEnd: number;
  paletteMode: "light" | "dark";
  investigationBookmarks: InvestigationBookmark[];
  timelineEvents: ChartTimelineEntry[];
  stackedByUnit?: boolean;
  tooltipsEnabled?: boolean;
  samplingGaps?: ChartSamplingGap[];
  yAxisRanges?: YAxisRanges;
  lockedYAxisLayout?: YAxisPanLayout;
}

export function buildRecordingChartOption({
  channels, plotSamples, selectedChannelIds, rightAxisSet, hasRightAxis,
  chartTheme, currentSequence, showCursor, cursorHovered, previewSequence,
  selectedTimelineEventSequence = null,
  plotPageStart, plotPageEnd, paletteMode, investigationBookmarks, timelineEvents,
  stackedByUnit = false, samplingGaps = [], tooltipsEnabled = true, yAxisRanges = EMPTY_Y_AXIS_RANGES, lockedYAxisLayout,
}: RecordingChartOptionInput) {
  const pageStart = plotPageStart;
  const pageEnd = plotPageEnd;
  const samples = plotSamples;
  const selectedIds = new Set(selectedChannelIds);
  const lineWidth = getLineWidth(samples.length);
  const plotCandidates = channels
    .map((channel, channelIndex) => ({
      channel,
      channelIndex,
    }))
    .filter(({ channel }) =>
      selectedIds.has(channel.channelId) && isNumericChartChannel(samples, channel.channelId),
    );

  const unitGroups: Array<{ label: string; inferredUnit: boolean; index: number }> = [];
  const groupByKey = new Map<string, (typeof unitGroups)[number]>();
  const groupIndexByChannelId = new Map<string, number>();
  if (stackedByUnit) {
    for (const candidate of plotCandidates) {
      const unit = stackedUnitForChannel(candidate.channel);
      let group = groupByKey.get(unit.key);
      if (!group) {
        group = {
          label: unit.label,
          inferredUnit: unit.inferred,
          index: unitGroups.length,
        };
        groupByKey.set(unit.key, group);
        unitGroups.push(group);
      } else if (unit.inferred && !group.inferredUnit) {
        group.label = unit.label;
        group.inferredUnit = true;
      }
      groupIndexByChannelId.set(candidate.channel.channelId, group.index);
    }
  }

  const seriesColorByChannelId = assignChartSeriesColors(paletteMode, channels);

  const builtSeries = plotCandidates.map(({ channel, channelIndex }) => {
      const yAxisIndex = stackedByUnit
        ? groupIndexByChannelId.get(channel.channelId) ?? 0
        : rightAxisSet.has(channel.channelId) ? 1 : 0;
      const seriesColor =
        seriesColorByChannelId.get(channel.channelId) ??
        getSeriesColor(paletteMode, channelIndex);
      const axisLineStyle = seriesLineStyleForAxis(
        stackedByUnit ? 0 : yAxisIndex,
        lineWidth,
      );
      const legendName = formatChannelSeriesLabel(channel, yAxisIndex === 1, false);
      const points = recordingSeriesPoints(samples.map(sample => ({
        sequence: sample.sequence, value: numericPlotValue(sample, channel.channelId),
      })), samplingGaps);

      const config = {
        id: channel.channelId,
        xAxisIndex: 0,
        yAxisIndex,
        name: legendName,

        type: "line" as const,
        showSymbol: false,
        connectNulls: false,
        smooth: false,
        silent: false,
        cursor: "default" as const,

        itemStyle: {
          color: seriesColor,
        },

        lineStyle: {
          color: seriesColor,
          width: axisLineStyle.width,
          type: axisLineStyle.type,
          opacity: axisLineStyle.opacity,
        },

        emphasis: {
          focus: "none" as const,
          lineStyle: {
            width: Math.max(2, axisLineStyle.width + 0.75),
            color: seriesColor,
            type: axisLineStyle.type,
            opacity: 1,
          },
          itemStyle: {
            color: seriesColor,
          },
        },

        tooltip: {
          show: false,
        },

        data: points,
      };

      const meta: PlottedSeriesMeta = {
        yAxisIndex,
        color: seriesColor,
        channelName: channel.name,
        unit: channel.unit,
      };

      return { config, meta };
    });

  revealOverlappingSeries(builtSeries);

  const series = builtSeries.map((item) => item.config);
  const seriesMetaByYAxis = (axisIndex: number) =>
    builtSeries
      .filter((item) => item.meta.yAxisIndex === axisIndex)
      .map((item) => item.meta);

  const leftAxisStyle = buildYAxisStyling(
    seriesMetaByYAxis(0),
    chartTheme.axisTextColor,
    hasRightAxis ? getAxisTemperatureAccent(paletteMode, "cool") : undefined,
  );
  const rightAxisStyle = buildYAxisStyling(
    seriesMetaByYAxis(1),
    chartTheme.axisTextColor,
    hasRightAxis ? getAxisTemperatureAccent(paletteMode, "warm") : undefined,
  );

  const axisCount = stackedByUnit ? unitGroups.length : hasRightAxis ? 2 : 1;
  const axisExtents = Array.from({ length: axisCount }, (_, index) => computeSeriesAxisExtent(builtSeries, index));
  const rightAxisExtent = hasRightAxis ? axisExtents[1] : null;
  const rightAxisMax = rightAxisExtent
    ? computeRightAxisMax(rightAxisExtent)
    : undefined;

  const axisZoomKeys = Array.from({
    length: axisCount,
  }, (_, index) => yAxisZoomKey(
    stackedByUnit ? "stacked" : index === 1 ? "right" : "left",
    builtSeries.filter(item => item.config.yAxisIndex === index).map(item => item.config.id),
  ));
  // Blue hover badges are distinct from the ordinary axis ticks and orange
  // replay marker. The crosshair lines themselves remain neutral.
  const crosshairLabelStyle = {
    show: true,
    fontSize: 11,
    fontWeight: 600,
    color: paletteMode === "dark" ? colors.gray[900] : "#FFFFFF",
    backgroundColor: paletteMode === "dark" ? colors.blue[400] : colors.blue[700],
    borderRadius: 3,
    padding: [2, 4],
    margin: 3,
  };
  const manualRange = (index: number) => {
    const key = axisZoomKeys[index];
    return key ? yAxisRanges[key] : undefined;
  };

  // ECharts naturally uses 0–1 for an all-zero value series. A timeline
  // scatter dot at 8e-11 otherwise changes that to a microscopic range.
  // Only set this display fallback when every finite plotted sample is zero;
  // nonzero small measurements and explicit user zoom keep their own ranges.
  const zeroRange = (index: number): YAxisRange | undefined => {
    const extent = axisExtents[index];
    return extent?.dataMin === 0 && extent.dataMax === 0 ? { min: 0, max: 1 } : undefined;
  };
  const autoLabelRange = (index: number): YAxisRange | undefined => {
    const extent = axisExtents[index];
    return zeroRange(index) ?? (extent ? {
      min: extent.dataMin,
      max: !stackedByUnit && hasRightAxis && index === 1 ? rightAxisMax ?? extent.dataMax : extent.dataMax,
    } : undefined);
  };

  // Reserve a label gutter even in auto-scale, rather than sizing the plot
  // from each new set of ticks while the user pans. Keep normal labels in a
  // compact 48px slot; expand only for unusually precise or large values.
  const minYLabelWidth = 48;
  const yLabelPadding = 8;
  const stackedTitleSpace = 32;
  const labelWidth = (label: string) => [...label].reduce(
    (width, char) => width + (/[.,\s]/.test(char) ? 4 : 7), 0,
  );
  const yLabelWidth = (index: number) => {
    const range = manualRange(index);
    const auto = autoLabelRange(index);
    const width = range
      ? Math.max(labelWidth(formatZoomedNumericTick(range.min, range)), labelWidth(formatZoomedNumericTick(range.max, range)))
      : auto
        ? Math.max(labelWidth(formatNumericTick(auto.min, auto)), labelWidth(formatNumericTick(auto.max, auto)))
        : 0;
    return Math.max(minYLabelWidth, width);
  };
  const stackedLabelWidth = Math.max(minYLabelWidth, ...unitGroups.map((_, index) => yLabelWidth(index)));
  const makeYAxis = (
    index: number,
    style: ReturnType<typeof buildYAxisStyling>,
    position?: "right",
    axisMax?: number,
    axisName?: string,
  ) => {
    const range = manualRange(index);
    const zero = zeroRange(index);
    const auto = autoLabelRange(index);
    const lockedGrid = lockedYAxisLayout?.[stackedByUnit ? index : 0];
    // If a label outgrows its reserved space mid-drag, ellipsize it only
    // until release; the next normal render expands the gutter as needed.
    const lockedLabelWidth = lockedGrid
      ? Math.max(1, position === "right" ? lockedGrid.right - yLabelPadding
        : lockedGrid.left - (stackedByUnit ? stackedTitleSpace : yLabelPadding))
      : undefined;
    const wholeUnits = range && range.max - range.min >= 1 &&
      Number.isInteger(range.min) && Number.isInteger(range.max);
    return {
      type: "value" as const,
      scale: true,
      position,
      show: position === "right" ? hasRightAxis : true,
      // Clear manual bounds when returning to automatic scaling, except
      // for the zero-only display range. replaceMerge still merges axes.
      min: range?.min ?? zero?.min,
      max: range?.max ?? zero?.max ?? axisMax,
      // Clear the interval floor on Fit Y or sub-unit zoom so fractional data
      // continues to get appropriate tick spacing.
      minInterval: wholeUnits ? 1 : undefined,
      name: axisName ?? "",
      ...(axisName !== undefined
        ? {
            nameLocation: "middle" as const,
            nameRotate: 90,
            nameGap: (lockedGrid ? lockedGrid.left - stackedTitleSpace : stackedLabelWidth) + 10,
            nameTextStyle: { color: chartTheme.axisTextColor },
          }
        : {}),
      axisLine: {
        show: true,
        lineStyle: {
          color: style.accentColor,
          opacity: style.axisLineOpacity,
        },
      },
      axisTick: {
        lineStyle: {
          color: style.accentColor,
          opacity: style.axisLineOpacity,
        },
      },
      axisLabel: {
        show: true,
        color: chartTheme.axisTextColor,
        opacity: style.labelOpacity,
        formatter: range ? (value: number) => formatZoomedNumericTick(value, range) : (value: number) => formatNumericTick(value, auto),
        margin: 6,
        width: lockedLabelWidth,
        overflow: lockedGrid ? "truncate" as const : undefined,
      },
      axisPointer: {
        // Only populated axes get a value badge. Two overlay axes share a
        // single horizontal line; the right pointer still shows its label.
        show: axisZoomKeys[index] != null,
        type: position === "right" && axisZoomKeys[0] ? "none" as const : "line" as const,
        snap: false,
        label: {
          ...crosshairLabelStyle,
          precision: "auto" as const,
          formatter: range
            ? (params: { value: number | string }) => formatZoomedNumericTick(Number(params.value), range)
            : undefined,
        },
      },
      splitLine: {
        show: position !== "right",
        lineStyle: {
          color: chartTheme.gridLineColor,
        },
      },
    };
  };

  const cursorSequence = showCursor ? previewSequence ?? currentSequence : null;
  // Viewport clipping for mark lines is applied after mount via dataZoom sync;
  // do not read the ECharts instance here (disposed during page changes).
  const seriesMarkLine =
    series.length === 0
      ? undefined
      : buildFirstSeriesMarkLine({
          cursorSequence,
          pageStart,
          pageEnd,
          seriesLength: series.length,
          cursorHovered,
          previewSequence,
          paletteMode: paletteMode,
          bookmarks: investigationBookmarks,
        });

  const noDataWindows = findNoDataWindows(samples, series.map((item) => item.id));
  const darkChart = paletteMode === "dark";
  let lastLabel = Number.NEGATIVE_INFINITY;
  const gapAreas = samplingGaps.map(gap => {
    const first = pageStart;
    const last = Math.max(pageStart + 1, pageEnd - 1);
    const middle = Math.max(first + 0.25, Math.min(last - 0.25, gap.beforeSequence + 0.5));
    const showLabel = middle - lastLabel >= Math.max(1, (pageEnd - pageStart) * 0.18);
    if (showLabel) lastLabel = middle;
    return [
      {
        xAxis: middle - 0.25,
        itemStyle: { borderWidth: 2, color: darkChart ? "rgba(148,163,184,0.22)" : "rgba(100,116,139,0.16)",
          borderColor: darkChart ? "#94A3B8" : "#64748B", borderType: "dashed" as const },
        label: { show: showLabel, formatter: gap.classification === "BackwardTimestamp"
          ? "Backward timestamp" : `Recording gap: ${formatGapDuration(gap.observedIntervalNanoseconds)}` },
      },
      { xAxis: middle + 0.25 },
    ];
  });
  const noDataArea = noDataWindows.length === 0 && gapAreas.length === 0 ? undefined : {
    silent: true,
    animation: false,
    z: 3,
    itemStyle: {
      color: darkChart ? "rgba(186,210,230,0.62)" : "rgba(51,65,85,0.40)",
      borderColor: darkChart ? "rgba(226,232,240,0.92)" : "rgba(30,41,59,0.80)",
      borderWidth: 2,
    },
    label: {
      show: true,
      position: "insideTop" as const,
      color: darkChart ? "rgba(248,250,252,0.95)" : chartTheme.axisTextColor,
      fontSize: 11,
      fontWeight: 600,
      backgroundColor: darkChart ? "rgba(15,23,42,0.72)" : "rgba(255,255,255,0.82)",
      padding: [2, 5],
      borderRadius: 2,
      formatter: "No Data",
    },
    data: [...noDataWindows.map(({ start, end }) => {
      const [left, right] = noDataAxisSpan(start, end, pageStart, pageEnd);
      const label = noDataLabelFits(start, end, pageStart, pageEnd)
        ? undefined
        : { show: false };
      return [{ xAxis: left, label }, { xAxis: right }];
    }), ...gapAreas],
  };

  const markedGroups = new Set<number>();
  const chartSeries = series.map((item, index) => {
    const group = stackedByUnit ? item.yAxisIndex : 0;
    const markGroup = !markedGroups.has(group);
    markedGroups.add(group);
    return {
      ...item,
      // ECharts merges matching series by id even with replaceMerge. Omission
      // leaves the previous marker on a channel that is no longer first.
      markLine: index === 0 && seriesMarkLine ? seriesMarkLine : { data: [] },
      markArea: markGroup && noDataArea ? noDataArea : { data: [] },
    };
  });

  const primaryYAxisIndex: 0 | 1 =
    builtSeries.some((item) => item.meta.yAxisIndex === 0) ? 0 : 1;
  const primaryExtent = axisExtents[primaryYAxisIndex];
  const pageEvents = timelineEventsOnPage(
    timelineEvents,
    pageStart,
    pageEnd,
  );
  const markerRange = manualRange(primaryYAxisIndex) ?? zeroRange(primaryYAxisIndex);
  // Events are time annotations, not measurements; keep them inside the
  // visible Y range when a user zooms past their original data-derived height.
  const markerY = markerRange
    ? markerRange.min + (markerRange.max - markerRange.min) * 0.08
    : primaryExtent
      ? timelineEventMarkerY(primaryExtent.dataMin, primaryExtent.dataMax)
      : null;
  const eventMarker =
    markerY === null
      ? null
      : { y: markerY, yAxisIndex: primaryYAxisIndex };
  const eventScatter = markerY === null
    ? null
    : buildTimelineEventScatterSeries({
        events: pageEvents,
        markerY,
        yAxisIndex: primaryYAxisIndex,
        darkMode: paletteMode === "dark",
      selectedSequence: selectedTimelineEventSequence,
      });
  const allSeries = eventScatter
    ? [...chartSeries, eventScatter]
    : chartSeries;

  const lockedOverlay = lockedYAxisLayout?.[0];
  const baseGrid = {
    left: lockedOverlay?.left ?? yLabelWidth(0) + yLabelPadding,
    right: lockedOverlay?.right ?? (hasRightAxis ? yLabelWidth(1) + yLabelPadding : 32),
    top: lockedOverlay?.top ?? 42,
    bottom: lockedOverlay?.bottom ?? 54,
    // Keep the explicit gutters instead of shrinking the grid around tick
    // text. ECharts may still protect exceptionally long labels at the
    // canvas boundary, without reflowing for ordinary digit changes.
    containLabel: false,
    outerBoundsMode: lockedOverlay ? "none" as const : "auto" as const,
  };
  const baseXAxis = {
    type: "value" as const,
    name: "Sequence",
    min: pageStart,
    max: Math.max(pageStart + 1, pageEnd - 1),
    nameLocation: "middle" as const,
    nameGap: 22,
    minInterval: 1,
    nameTextStyle: { color: chartTheme.axisTextColor },
    axisLine: { lineStyle: { color: chartTheme.axisTextColor } },
    axisTick: { lineStyle: { color: chartTheme.axisTextColor } },
    axisLabel: {
      color: chartTheme.axisTextColor,
      hideOverlap: true,
      formatter: formatSequenceTick,
    },
    splitLine: { show: true, lineStyle: { color: chartTheme.gridLineColor } },
    axisPointer: {
      // Independent hover measurement, not the replay cursor or tooltip.
      show: true,
      snap: false,
      label: {
        ...crosshairLabelStyle,
        formatter: (params: { value: number | string }) =>
          formatSequenceTick(Number(params.value)),
      },
    },
  };
  // All stacked groups share a common reserved gutter, including the space
  // for their rotated unit names. Normal tick changes cannot move the plots.
  const stackedLeft = stackedLabelWidth + stackedTitleSpace;
  const stackedGrid = unitGroups.map((_, index) => {
    const groupCount = Math.max(unitGroups.length, 1);
    const topSpace = 19 / groupCount;
    const bottomSpace = 18 / groupCount;
    const gridStep = (100 - topSpace - bottomSpace) / groupCount;
    const lockedGrid = lockedYAxisLayout?.[index];
    return {
      left: lockedGrid?.left ?? stackedLeft,
      right: lockedGrid?.right ?? 32,
      top: lockedGrid?.top ?? `${topSpace + index * gridStep}%`,
      height: lockedGrid?.height ?? `${gridStep - 4 / groupCount}%`,
      containLabel: false,
      outerBoundsMode: lockedGrid ? "none" as const : "auto" as const,
    };
  });
  const stackedXAxis = unitGroups.map((_, index) => {
    const last = index === unitGroups.length - 1;
    return {
      ...baseXAxis,
      gridIndex: index,
      name: last ? "Sequence" : "",
      nameGap: last ? 22 : 0,
      axisLabel: { ...baseXAxis.axisLabel, show: last },
      axisTick: { ...baseXAxis.axisTick, show: last },
      // A shared sequence pointer spans every synchronized plot. Only the
      // bottom subplot shows the sequence badge; Y pointers are not linked.
      axisPointer: { ...baseXAxis.axisPointer, label: { ...baseXAxis.axisPointer.label, show: last } },
    };
  });
  const stackedYAxis = unitGroups.map((group, index) => {
    const groupMeta = builtSeries
      .filter((item) => item.config.yAxisIndex === index)
      .map((item) => item.meta);
    const style = buildYAxisStyling(groupMeta, chartTheme.axisTextColor);
    return { ...makeYAxis(index, style, undefined, undefined, group.label), gridIndex: index };
  });
  const stackedSeries = allSeries.map((item) => {
    const axisIndex =
      typeof item.id === "string" ? groupIndexByChannelId.get(item.id) ?? 0 : 0;
    return { ...item, xAxisIndex: axisIndex, yAxisIndex: axisIndex };
  });

  const option = {
    animation: false,

    backgroundColor: chartTheme.backgroundColor,
    color: chartTheme.color,
    textStyle: chartTheme.textStyle,

    axisPointer: {
      // RecordingChart owns hover/leave/drag dispatch so pointer state
      // cannot be tied to sample tooltips or mutate the replay position.
      triggerOn: "none",
      triggerTooltip: false,
      triggerEmphasis: false,
      animation: false,
      link: stackedByUnit ? [{ xAxisIndex: "all" as const }] : [],
      lineStyle: { color: chartTheme.axisTextColor, type: "dashed" as const, width: 1, opacity: 0.8 },
    },

    // Event text is a latched panel. ECharts item tips flicker on these dots
    // because series lines and the hover panel steal the pointer.
    tooltip: {
      show: false,
    },

    legend: {
      show: true,
      data: series.map((item) => ({
        name: item.name,
        itemStyle: {
          color: item.lineStyle.color,
          borderColor: item.lineStyle.color,
        },
        lineStyle: {
          color: item.lineStyle.color,
          type: item.lineStyle.type,
          width: 2.5,
        },
      })),
      ...(hasRightAxis && !stackedByUnit && tooltipsEnabled
        ? {
            tooltip: {
              show: true,
              confine: true,
              formatter: (param: { name?: string }) => {
                const label = param.name ?? "";
                const match = series.find((item) => item.name === label);
                if (!match) return label;
                const side =
                  match.yAxisIndex === 1 ? "Right Y-axis" : "Left Y-axis";
                const swatch =
                  `<span style="display:inline-block;width:8px;height:8px;margin-right:6px;border-radius:50%;background:${match.lineStyle.color};vertical-align:middle"></span>`;
                return `${swatch}${label}<br/>${side}`;
              },
            },
          }
        : { tooltip: { show: false } }),
      type: "scroll" as const,
      orient: "horizontal" as const,

      top: 4,
      left: "center",
      right: 120,

      itemWidth: 32,
      itemHeight: 3,
      itemGap: 10,

      textStyle: {
        color: chartTheme.axisTextColor,
        fontSize: 11,
      },

      pageTextStyle: {
        color: chartTheme.axisTextColor,
      },

      selectedMode: false,
    },

    grid: stackedByUnit ? stackedGrid : baseGrid,

    xAxis: stackedByUnit ? stackedXAxis : baseXAxis,

    yAxis: stackedByUnit
      ? stackedYAxis
      : hasRightAxis
        ? [
            makeYAxis(0, leftAxisStyle),
            makeYAxis(1, rightAxisStyle, "right", rightAxisMax),
          ]
        : makeYAxis(0, leftAxisStyle),

    dataZoom: [
      {
        type: "inside" as const,
        xAxisIndex: stackedByUnit ? unitGroups.map((_, index) => index) : 0,
        filterMode: "none" as const,
        zoomOnMouseWheel: false,
        // Wheel zoom is handled on the plot (anchored to pointer). Shift+drag pans.
        moveOnMouseMove: "shift",
        moveOnMouseWheel: false,
      },
    ],

    series: stackedByUnit ? stackedSeries : allSeries,
  };
  return {
    option,
    seriesColorByChannelId,
    eventMarker,
    axisZoomKeys,
    groupCount: stackedByUnit ? unitGroups.length : 1,
  };
}
