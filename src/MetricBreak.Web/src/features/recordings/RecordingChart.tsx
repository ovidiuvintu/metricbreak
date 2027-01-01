import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { formatSampleValue, formatTimestamp } from "./recordingChartFormatting";
import { RecordingChartToolbar } from "./RecordingChartToolbar";
import { useTooltipsEnabled } from "../../theme/tooltipPreferenceContext";
import { PAGE_SIZE, pageStartForSequence, slidingWindowStart } from "./chartPaging";
import { useChartSampleLoading } from "./useChartSampleLoading";
import { CURSOR_LABEL_PAGE_HOLD, useChartCursorSync, type PendingChartViewport } from "./useChartCursorSync";
import { buildFirstSeriesMarkLine, buildRecordingChartOption, formatChannelSeriesLabel } from "./recordingChartOptions";
import { type ChartSamplingGap, mapRecordingDiscontinuities, recordingGapDescription, formatGapDuration } from "./chartSamplingGaps";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type PointerEvent,
  useState,
} from "react";
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from "react";

import ReactECharts from "echarts-for-react";
import type { EChartsType } from "echarts/core";

import {
  Alert,
  Button,
  ButtonGroup,
  ListItemText,
  Menu,
  MenuItem,
  Divider,
  Box,
  CircularProgress,
  Typography,
} from "@mui/material";

import { useTheme } from "@mui/material/styles";

import {
  applyViewportPercents,
  readSequenceViewport,
  type ChartPlotFrame,
  resetViewport,
  sequencesToViewportPercents,
  snapshotSequenceViewport,
  zoomViewportAtAnchor,
  zoomViewportByFactor,
  zoomViewportToSequence,
  viewportToRevealSequence,
  viewportToFocusRange,
  type ChartSequenceRange,
} from "./chartDataZoom";
import { EMPTY_Y_AXIS_RANGES, applyYAxisWheelZoom, readPlotYAxisWheelTargets, readYAxisPanLayout, readYAxisWheelTarget, type AxisWheelTarget, type YAxisRanges, type YAxisPanLayout } from "./chartYAxisZoom";
import { useYAxisPan } from "./useYAxisPan";
import { BOX_ZOOM_DRAG_THRESHOLD_PX, boxZoomYAxisRange, readBoxZoomGrid, resolveBoxZoomSelection, type PlotRect } from "./chartBoxZoom";
import type {
  Breakpoint,
  CompositeBreakpoint,
} from "./breakpointApi";
import { BreakpointHitTimeline } from "./BreakpointHitTimeline";
import { StateTransitionTimeline } from "./StateTransitionTimeline";
import type { BreakpointDialogDraft } from "./BreakpointDialog";
import type { ChannelMetadata } from "./channelMetadata";
import type { SampleRangeItem } from "./sampleTypes";
import {
  collectPlottedSeriesRange,
  isNumericChartChannel,
  numericPlotValue,
  axisHasDivergentRanges,
  resolveEffectiveRightAxisIds,
  suggestRightAxisChannelIds,
  type AxisPins,
  type PlottedSeriesRange,
} from "./chartAxisAssignment";
import {
  createChartTheme,
} from "../../theme/chartTheme";
import type {
  InvestigationBookmark,
  InvestigationUiState,
} from "../investigations/investigationTypes";
import {
  pickTimelineEventHit,
  resolveActiveStage,
  resolveStageRange,
  TIMELINE_EVENTS_SERIES_ID,
  type ChartTimelineEntry,
  type TimelineEventHit,
} from "./chartTimelineMarks";

export type ChartViewportSnapshot = NonNullable<
  InvestigationUiState["chartViewport"]
>;

export type ChartViewportReader = {
  read: () => ChartViewportSnapshot | null;
};

function nearestLoadedSampleSequence(
  loaded: SampleRangeItem[],
  rawSequence: number,
): number | null {
  if (!loaded.length || !Number.isFinite(rawSequence)) return null;

  let closest = loaded[0];
  let distance = Math.abs(closest.sequence - rawSequence);
  for (let i = 1; i < loaded.length; i++) {
    const candidate = loaded[i];
    const nextDistance = Math.abs(candidate.sequence - rawSequence);
    if (nextDistance < distance) {
      closest = candidate;
      distance = nextDistance;
    }
  }
  return closest.sequence;
}

function markLineViewportFromChart(
  chart: EChartsType | undefined,
  pageStart: number,
  pageEnd: number,
): Pick<
  Parameters<typeof buildFirstSeriesMarkLine>[0],
  "visibleMin" | "visibleMax"
> {
  if (!chart || chart.isDisposed()) return {};
  try {
    const viewport = readSequenceViewport(chart, pageStart, pageEnd);
    if (!viewport) return {};
    return { visibleMin: viewport.visibleMin, visibleMax: viewport.visibleMax };
  } catch {
    return {};
  }
}

interface RecordingChartProps {
  sessionId: string;
  sampleCount: number;
  channels: ChannelMetadata[];
  selectedChannelIds: string[];
  axisPins: AxisPins;
  onAxisPinChange: (channelId: string, pin: "left" | "right" | "auto") => void;
  onClearAxisPins?: () => void;
  onEffectiveRightAxisChange?: (rightAxisChannelIds: string[]) => void;
  /** Plotted series colors, including overlap adjustments, for the Values list. */
  onSeriesColorsChange?: (colors: Record<string, string>) => void;
  currentSequence: number | null;
  /** Replay marker. Hidden until the user starts playback on this file. */
  showCursor?: boolean;
  currentTimestampNanoseconds?: number | string | null;
  timestampOrigin?: "Unix" | "Elapsed";
  onSeek: (sequence: number) => void;
  onScrubStart: () => void;
  onScrubEnd: (sequence: number) => void;
  onOpenBreakpointDialog?: (draft: BreakpointDialogDraft) => void;
  onQuickBookmarkSample?: (payload: {
    sequence: number;
    timestampNanoseconds?: number | string;
    title?: string;
    annotation?: string;
  }) => void;
  investigationBookmarks?: InvestigationBookmark[];
  timelineEvents?: ChartTimelineEntry[];
  timelineStages?: ChartTimelineEntry[];
  /** Bumped when the parent wants the chart viewport zoomed (not the replay cursor). */
  viewportFocusRequestId?: number;
  viewportFocusSequence?: number | null;
  viewportFocusRange?: ChartSequenceRange | null;
  restoreChartViewport?: ChartViewportSnapshot | null;
  restoreChartViewportRequestId?: number;
  registerChartViewportReader?: (reader: ChartViewportReader | null) => void;
  breakpoints?: Breakpoint[];
  compositeBreakpoints?: CompositeBreakpoint[];
  breakpointHitsRefreshKey?: number;
  onBreakpointTimelineHit?: (sampleSequence: number, breakpointId: string) => void;
  /** While playing, the loaded window slides with the cursor. Zoom stays available. */
  playbackState?: "stopped" | "playing" | "paused";
  /** When false, playback stays on fixed pages and Previous/Next stay available. */
  slidingWindow?: boolean;
}

type HoverDetails = {
  sequence: number;
  timestamp: string;
  x: number;
  y: number;
  values: { name: string; value: string; color?: string }[];
  activeStage?: ChartTimelineEntry | null;
  lastEvent?: ChartTimelineEntry | null;
};

const CHART_TOOLTIP_WIDTH = 340;
const EMPTY_PLOT_SAMPLES: SampleRangeItem[] = [];
const EMPTY_SAMPLING_GAPS: ChartSamplingGap[] = [];
const EMPTY_BOOKMARKS: InvestigationBookmark[] = [];
const EMPTY_TIMELINE: ChartTimelineEntry[] = [];

function plotGridAt(chart: EChartsType, x: number, y: number): number | null {
  const grids = chart.getOption().grid;
  const count = Array.isArray(grids) ? grids.length : 1;
  for (let index = 0; index < count; index += 1) {
    if (chart.containPixel({ gridIndex: index }, [x, y])) return index;
  }
  return null;
}

function keepPointerVisible(chart: EChartsType) {
  const zr = chart.getZr() as {
    painter?: { getViewportRoot?: () => HTMLElement };
    handler?: { proxy?: { setCursor?: (cursorStyle?: string) => void } };
  };
  const viewport = zr.painter?.getViewportRoot?.();
  const proxy = zr.handler?.proxy;
  const setCursor = proxy?.setCursor;
  if (!viewport || !proxy || !setCursor || viewport.dataset.cursorGuard === "true") {
    return;
  }

  viewport.dataset.cursorGuard = "true";
  // The plot is a replay surface, not a hyperlink. Use an arrow while
  // hovering canvas shapes; keep explicit drag and resize cursors intact.
  const plotCursor = (style?: string) =>
    !style || style === "pointer" || style === "grab" ? "default" : style;
  let applied = plotCursor(viewport.style.cursor);
  if (viewport.style.cursor !== applied) viewport.style.cursor = applied;
  proxy.setCursor = (cursorStyle?: string) => {
    const next = plotCursor(cursorStyle);
    if (next === applied) return;
    applied = next;
    setCursor.call(proxy, next);
  };
}

export function RecordingChart({
  sessionId,
  sampleCount,
  channels,
  selectedChannelIds,
  axisPins,
  onAxisPinChange,
  onClearAxisPins,
  onEffectiveRightAxisChange,
  onSeriesColorsChange,
  currentSequence,
  showCursor: requestedShowCursor = false,
  currentTimestampNanoseconds,
  timestampOrigin = "Unix",
  onSeek,
  onScrubStart,
  onScrubEnd,
  onOpenBreakpointDialog,
  onQuickBookmarkSample,
  investigationBookmarks = EMPTY_BOOKMARKS,
  timelineEvents = EMPTY_TIMELINE,
  timelineStages = EMPTY_TIMELINE,
  viewportFocusRequestId = 0,
  viewportFocusSequence = null,
  viewportFocusRange = null,
  restoreChartViewport = null,
  restoreChartViewportRequestId = 0,
  registerChartViewportReader,
  breakpoints = [],
  compositeBreakpoints = [],
  breakpointHitsRefreshKey = 0,
  onBreakpointTimelineHit,
  playbackState = "stopped",
  slidingWindow = true,
}: RecordingChartProps) {
  const showCursor = requestedShowCursor || playbackState === "playing";
  const domainText = useDomainText();
  const theme = useTheme();

  const chartTheme = useMemo(
    () => createChartTheme(theme.palette.mode),
    [theme.palette.mode],
  );

  const chartRef = useRef<ReactECharts>(null);
  const [readyChart, setReadyChart] = useState<EChartsType | null>(null);
  // Store only the mouse's pixel position, never a replay sequence. Native
  // axis pointers can redraw without React state updates or data lookups.
  const crosshairRef = useRef<{ chart: EChartsType; x: number; y: number } | null>(null);
  const hideCrosshair = useCallback(() => {
    const point = crosshairRef.current;
    crosshairRef.current = null;
    if (point && !point.chart.isDisposed()) {
      point.chart.dispatchAction({ type: "updateAxisPointer", currTrigger: "leave" });
    }
  }, []);
  const refreshCrosshair = useCallback(() => {
    const point = crosshairRef.current;
    if (!point) return;
    if (point.chart.isDisposed() || plotGridAt(point.chart, point.x, point.y) === null) {
      hideCrosshair();
      return;
    }
    // Refresh from pixels after a viewport/scale/layout change instead of
    // retaining a stale numeric coordinate at the old plot location.
    point.chart.dispatchAction({ type: "updateAxisPointer", currTrigger: "mousemove", x: point.x, y: point.y });
  }, [hideCrosshair]);
  const containerRef = useRef<HTMLDivElement>(null);
  const [plotFrame, setPlotFrame] = useState<ChartPlotFrame | null>(null);
  const plotAreaRef = useRef<HTMLDivElement>(null);
  const zoomSelectRef = useRef<HTMLDivElement>(null);
  const boxZoomRef = useRef<{
    pointerId: number;
    originX: number;
    originY: number;
    startX: number;
    startY: number;
    chart: EChartsType;
    gridIndex: number;
    grid: PlotRect;
    scope: string;
    pageStart: number;
    pageEnd: number;
    active: boolean;
    dragging: boolean;
  } | null>(null);

  const [samples, setSamples] = useState<SampleRangeItem[]>([]);
  const timestampOriginRef = useRef(timestampOrigin);
  timestampOriginRef.current = timestampOrigin;
  const suggestedRight = useMemo(
    () => suggestRightAxisChannelIds(channels, selectedChannelIds, samples),
    [channels, selectedChannelIds, samples],
  );
  const effectiveRightIds = useMemo(
    () => resolveEffectiveRightAxisIds(
      suggestedRight,
      selectedChannelIds,
      axisPins,
    ),
    [suggestedRight, selectedChannelIds, axisPins],
  );
  const rightAxisSet = useMemo(
    () => new Set(effectiveRightIds),
    [effectiveRightIds],
  );
  const hasRightAxis = selectedChannelIds.some((id) => rightAxisSet.has(id));

  const publishedRightAxisKeyRef = useRef("");
  useEffect(() => {
    const key = `${sessionId}\0${effectiveRightIds.join("\0")}`;
    if (key === publishedRightAxisKeyRef.current) return;
    publishedRightAxisKeyRef.current = key;
    onEffectiveRightAxisChange?.(effectiveRightIds);
  }, [sessionId, effectiveRightIds, onEffectiveRightAxisChange]);

  const [stageView, setStageView] = useState(false);
  const [stackedByUnit, setStackedByUnit] = useState(false);
  // Absolute Y values survive replay and paging, but not a different recording
  // or explicit channel/layout/axis-assignment change.
  const yZoomScope = JSON.stringify([sessionId, stackedByUnit, [...selectedChannelIds].sort(),
    stackedByUnit ? [] : [...effectiveRightIds].sort()]);
  const [yZoom, setYZoom] = useState<{ scope: string; ranges: YAxisRanges }>({
    scope: yZoomScope, ranges: EMPTY_Y_AXIS_RANGES,
  });
  if (yZoom.scope !== yZoomScope) {
    setYZoom({ scope: yZoomScope, ranges: EMPTY_Y_AXIS_RANGES });
  }
  const yAxisRanges = yZoom.scope === yZoomScope ? yZoom.ranges : EMPTY_Y_AXIS_RANGES;
  const hasManualYAxisZoom = Object.keys(yAxisRanges).length > 0;
  const [panLayout, setPanLayout] = useState<{ scope: string; grids: YAxisPanLayout } | null>(null);
  const lockedYAxisLayout = panLayout?.scope === yZoomScope ? panLayout.grids : undefined;
  const yZoomContextRef = useRef({ scope: yZoomScope, keys: [] as (string | null)[], stackedByUnit, enabled: false });
  const handleResetYZoom = () => {
    setYZoom({ scope: yZoomScope, ranges: EMPTY_Y_AXIS_RANGES });
    eventTipKeyRef.current = null;
    eventTipPosRef.current = null;
    setEventTip(null);
  };
  const [fullPageStart, setFullPageStart] = useState(() =>
    pageStartForSequence(currentSequence ?? 0, sampleCount));
  const [stageWindow, setStageWindow] = useState<{ key: string; start: number } | null>(null);
  // A manually zoomed viewport owns its loaded page until explicitly reset.
  const viewportLockRef = useRef(false);
  const stageAnchorRef = useRef<{ sessionId: string; sequence: number | null }>({ sessionId, sequence: currentSequence });
  if ((!viewportLockRef.current && !hasManualYAxisZoom) || stageAnchorRef.current.sessionId !== sessionId) {
    viewportLockRef.current = false;
    stageAnchorRef.current = { sessionId, sequence: currentSequence };
  }
  const stageRange = stageView ? resolveStageRange(timelineStages, stageAnchorRef.current.sequence, sampleCount) : null;
  const rangeStart = stageRange?.start ?? 0;
  const rangeEnd = stageRange?.end ?? sampleCount;
  const rangeLength = rangeEnd - rangeStart;
  const stageKey = stageRange ? `${sessionId}:${rangeStart}:${rangeEnd}` : null;
  const pageForSequence = useCallback((sequence: number) =>
    rangeStart + pageStartForSequence(sequence - rangeStart, rangeLength), [rangeStart, rangeLength]);
  const pageStart = stageKey
    ? stageWindow?.key === stageKey ? stageWindow.start : pageForSequence(currentSequence ?? rangeStart)
    : fullPageStart;
  const setPageStart = useCallback((next: number | ((current: number) => number)) => {
    const start = typeof next === "function" ? next(pageStart) : next;
    if (stageKey) setStageWindow({ key: stageKey, start });
    else setFullPageStart(start);
  }, [pageStart, stageKey]);
  const pageCount = Math.ceil(rangeLength / PAGE_SIZE);
  const maxPageStart = rangeLength <= 0 ? rangeStart : rangeStart + Math.floor((rangeLength - 1) / PAGE_SIZE) * PAGE_SIZE;
  const activePage = Math.min(pageCount - 1, Math.max(0, Math.floor((pageStart - rangeStart) / PAGE_SIZE)));
  const pageEnd = Math.min(rangeEnd, pageStart + PAGE_SIZE);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [hover, setHover] = useState<HoverDetails | null>(null);
  const [eventTip, setEventTip] = useState<TimelineEventHit | null>(null);
  const [selectedTimelineEventSequence, setSelectedTimelineEventSequence] = useState<number | null>(null);
  const eventTipKeyRef = useRef<string | null>(null);
  const eventTipPosRef = useRef<{ x: number; y: number } | null>(null);
  const [inspectedSample, setInspectedSample] = useState<HoverDetails | null>(null);
  const [cursorHovered, setCursorHovered] = useState(false);
  const [previewSequence, setPreviewSequence] = useState<number | null>(null);
  // Tag the label position with the page whose ECharts coordinate system
  // produced it. A one-sample playback slide keeps the last position so the
  // badge does not unmount while the axis catches up. A real page jump does not.
  const [cursorLabelPosition, setCursorLabelPosition] = useState<{
    pageStart: number;
    x: number;
  } | null>(null);
  const cursorLabelX = cursorLabelPosition != null
    && Math.abs(cursorLabelPosition.pageStart - pageStart) <= CURSOR_LABEL_PAGE_HOLD
    ? cursorLabelPosition.x
    : null;
  const stackedCursorLineRef = useRef<HTMLDivElement>(null);
  const stackedScrollContainerRef = useRef<HTMLDivElement>(null);
  const setCursorLabelX = useCallback((x: number | null) => {
    if (stackedCursorLineRef.current && x !== null) stackedCursorLineRef.current.style.left = `${x}px`;
    setCursorLabelPosition((current) => {
      if (x === null) return current === null ? current : null;
      if (current?.pageStart === pageStart && current.x === x) return current;
      return { pageStart, x };
    });
  }, [pageStart]);
  const dragRef = useRef<{ sequence: number } | null>(null);
  // Drag visuals are updated imperatively, without a React/ECharts option rebuild
  // on every pointer event.
  const cursorHandleRef = useRef<HTMLDivElement>(null);
  const syncCursorHandleVerticalPosition = useCallback(() => {
    const handle = cursorHandleRef.current;
    if (!handle) return;
    // Inline top wins over the layout class. Overlay uses that class (22px);
    // leaving a scrolled stacked value in place would keep the badge offset.
    if (!stackedByUnit) {
      handle.style.top = "";
      return;
    }
    handle.style.top = `${(stackedScrollContainerRef.current?.scrollTop ?? 0) + 22}px`;
  }, [stackedByUnit]);
  const dragLineRef = useRef<HTMLDivElement>(null);
  const dragLineVisibleRef = useRef(false);
  const dragFrameRef = useRef<number | null>(null);
  const pendingDragXRef = useRef<number | null>(null);

  const renderDragPosition = (x: number, sequence: number) => {
    const handle = cursorHandleRef.current;
    const line = dragLineRef.current;
    if (handle) {
      handle.style.left = `${x}px`;
      handle.textContent = sequence.toLocaleString();
    }
    if (line) line.style.left = `${x}px`;
  };
  const suppressClickRef = useRef(false);
  const tooltipPanelRef = useRef<HTMLDivElement>(null);
  const globalTooltipsEnabled = useTooltipsEnabled();
  const [chartTooltipsEnabled, setChartTooltipsEnabled] = useState(true);
  // The chart-local toggle only controls the floating sample-value panel.
  // Events, navigation hints, and the hover/replay cursors are independent.
  const sampleTooltipsEnabled = globalTooltipsEnabled && chartTooltipsEnabled;
  const sampleTooltipsEnabledRef = useRef(sampleTooltipsEnabled);
  const globalTooltipsEnabledRef = useRef(globalTooltipsEnabled);
  const [chartMenu, setChartMenu] = useState<{
    clientX: number;
    clientY: number;
    sequence: number;
    timestamp: string;
    x: number;
    y: number;
  } | null>(null);

  const suppressBrowserContextMenu = (event: ReactMouseEvent) => {
    event.preventDefault();
  };

  const openSampleContextMenu = (
    event: ReactMouseEvent | ReactKeyboardEvent,
    sequence: number,
    anchor: { x: number; y: number },
  ) => {
    event.preventDefault();
    event.stopPropagation();

    const sample = samples.find((item) => item.sequence === sequence);
    const timestamp = sample
      ? formatTimestamp(sample.timestampNanoseconds, timestampOrigin)
      : sequence === currentSequence && currentTimestampNanoseconds != null
        ? formatTimestamp(String(currentTimestampNanoseconds), timestampOrigin)
        : "";

    const bounds = event.currentTarget.getBoundingClientRect();
    hideCrosshair();
    setHover(null);
    setInspectedSample(null);
    setChartMenu({
      clientX: "clientX" in event ? event.clientX : bounds.left,
      clientY: "clientY" in event ? event.clientY : bounds.bottom,
      sequence,
      timestamp,
      x: anchor.x,
      y: anchor.y,
    });
  };

  // Sample menu only inside the plot grid; elsewhere on the chart block the browser menu.
  // The cursor label uses the replay sequence itself, so it does not snap to a pixel.
  const handlePlotContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();

    const chart = chartRef.current?.getEchartsInstance();
    if (!chart || chart.isDisposed()) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    const gridIndex = plotGridAt(chart, x, y);
    if (gridIndex === null) return;
    const coordinates = chart.convertFromPixel({ gridIndex }, [x, y]) as number[];
    if (!Number.isFinite(coordinates?.[0]) || samples.length === 0) return;
    const sequence = nearestLoadedSampleSequence(samples, coordinates[0]);
    const nearest = samples.find(sample => sample.sequence === sequence);
    if (!nearest) return;
    hideCrosshair();
    setHover(null);
    setInspectedSample(null);
    setChartMenu({
      clientX: event.clientX,
      clientY: event.clientY,
      sequence: nearest.sequence,
      timestamp: formatTimestamp(nearest.timestampNanoseconds, timestampOrigin),
      x,
      y,
    });
  };

  const inspectMenuSample = () => {
    if (!chartMenu) return;
    const sample = samples.find((item) => item.sequence === chartMenu.sequence);
    if (!sample) return;
    const selected = new Set(selectedChannelIds);
    setInspectedSample({
      sequence: sample.sequence,
      timestamp: formatTimestamp(sample.timestampNanoseconds, timestampOrigin),
      x: chartMenu.x,
      y: chartMenu.y,
      values: channels.filter((channel) => selected.has(channel.channelId)).map((channel) => ({
        name: formatChannelSeriesLabel(
          channel,
          rightAxisSet.has(channel.channelId),
          hasRightAxis && !stackedByUnit,
        ),
        value: formatSampleValue(sample, channel.channelId),
        color: seriesColorByChannelIdRef.current.get(channel.channelId),
      })),
      activeStage: resolveActiveStage(timelineStages, sample.sequence),
      lastEvent: resolveActiveStage(timelineEvents, sample.sequence),
    });
    setChartMenu(null);
  };



  const displayedSample =
    inspectedSample ?? (sampleTooltipsEnabled && !eventTip ? hover : null);

  useEffect(() => {
    eventTipKeyRef.current = null;
    eventTipPosRef.current = null;
    setEventTip(null);
  }, [sessionId, pageStart]);

  useEffect(() => {
    sampleTooltipsEnabledRef.current = sampleTooltipsEnabled;
    if (!sampleTooltipsEnabled) setHover(null);
  }, [sampleTooltipsEnabled]);

  useEffect(() => {
    globalTooltipsEnabledRef.current = globalTooltipsEnabled;
    if (!globalTooltipsEnabled) {
      eventTipKeyRef.current = null;
      eventTipPosRef.current = null;
      setEventTip(null);
    }
  }, [globalTooltipsEnabled]);
  const withChart = (action: (chart: EChartsType) => void) => {
    const chart = chartRef.current?.getEchartsInstance();
    if (!chart || chart.isDisposed()) return;
    action(chart);
  };

  const handleResetZoom = () => {
    viewportLockRef.current = false;
    // During Play, Fit page must return to the actual replay position if
    // manual paging has moved the chart away from it. Do not seek.
    if (playbackState === "playing" && !dragRef.current &&
        currentSequence !== null && currentSequence >= rangeStart &&
        currentSequence < rangeStart + rangeLength &&
        (currentSequence < pageStart || currentSequence >= pageEnd)) {
      manualPageRef.current = false;
      pendingViewportRestoreRef.current = null;
      pendingChartViewportRef.current = { kind: "reset" };
      setCursorLabelX(null);
      setPageStart(pageForSequence(currentSequence));
      return;
    }
    // Pausing playback intentionally retains the sliding window. An explicit
    // reset should restore the normal page, not just the zoom percentages of
    // that shifted window. Use stage-relative boundaries in stage view.
    if (playbackState !== "playing" && !dragRef.current && rangeLength > 0 &&
        (pageStart - rangeStart) % PAGE_SIZE !== 0) {
      const anchor = !manualPageRef.current && currentSequence !== null &&
        currentSequence >= pageStart && currentSequence < pageEnd
        ? currentSequence
        : pageStart;
      const aligned = pageForSequence(anchor);
      if (aligned !== pageStart) {
        // Reset after the aligned samples and axes are installed. Do not seek,
        // change the current stage, or request the entire recording.
        pendingViewportRestoreRef.current = null;
        pendingChartViewportRef.current = { kind: "reset" };
        setCursorLabelX(null);
        setPageStart(aligned);
        return;
      }
    }
    withChart((chart) => resetViewport(chart));
  };

  const handleZoomIn = () => {
    withChart((chart) => {
      const { pageStart: ps, pageEnd: pe } = pageWindowRef.current;
      zoomViewportByFactor(chart, ps, pe, 0.8);
    });
  };

  const handleZoomOut = () => {
    withChart((chart) => {
      const { pageStart: ps, pageEnd: pe } = pageWindowRef.current;
      zoomViewportByFactor(chart, ps, pe, 1.25);
    });
  };

  const handleZoomToReplay = () => {
    const sequence = previewSequence ?? currentSequence;
    if (sequence == null) return;
    withChart((chart) => {
      const { pageStart: ps, pageEnd: pe } = pageWindowRef.current;
      zoomViewportToSequence(chart, ps, pe, sequence, 0.15);
    });
  };

  const handleBreakpointTimelineHit = (sequence: number, breakpointId: string) => {
    manualPageRef.current = false;
    onSeek(sequence);
    withChart((chart) => {
      const { pageStart: ps, pageEnd: pe } = pageWindowRef.current;
      zoomViewportToSequence(chart, ps, pe, sequence, 0.12);
    });
    onBreakpointTimelineHit?.(sequence, breakpointId);
  };

  const hideZoomSelection = () => {
    const band = zoomSelectRef.current;
    if (band) band.style.display = "none";
  };

  const getBoxSelection = (clientX: number, clientY: number) => {
    const box = boxZoomRef.current;
    if (!box || box.chart.isDisposed()) return null;
    const rect = box.chart.getDom().getBoundingClientRect();
    return resolveBoxZoomSelection(box.grid,
      { x: box.startX, y: box.startY },
      { x: clientX - rect.left, y: clientY - rect.top });
  };

  const updateZoomSelection = (clientX: number, clientY: number) => {
    const band = zoomSelectRef.current;
    const plot = plotAreaRef.current;
    const box = boxZoomRef.current;
    if (!band || !plot || !box) return;
    const selection = getBoxSelection(clientX, clientY);
    if (!selection) {
      hideZoomSelection();
      return;
    }
    const rect = box.chart.getDom().getBoundingClientRect();
    const plotRect = plot.getBoundingClientRect();
    band.style.display = "block";
    band.style.left = `${rect.left - plotRect.left + selection.left}px`;
    band.style.top = `${rect.top - plotRect.top + selection.top}px`;
    band.style.width = `${selection.right - selection.left}px`;
    band.style.height = `${selection.bottom - selection.top}px`;
  };

  const seekAtClientPosition = (clientX: number, clientY: number) => {
    const chart = chartRef.current?.getEchartsInstance();
    const plot = plotAreaRef.current;
    if (!chart || chart.isDisposed() || !plot) return;

    const rect = plot.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const gridIndex = plotGridAt(chart, localX, localY);
    if (gridIndex === null) return;

    const coordinates = chart.convertFromPixel(
      { gridIndex },
      [localX, localY],
    ) as number[];
    const loaded = samplesRef.current;
    if (!loaded.length || !Number.isFinite(coordinates[0])) return;

    const sequence = nearestLoadedSampleSequence(loaded, coordinates[0]);
    if (sequence == null) return;

    setInspectedSample(null);
    if (sequence !== currentSequenceRef.current) {
      manualPageRef.current = false;
      onSeekRef.current(sequence);
    }
  };

  const boxContextIsCurrent = (box: NonNullable<typeof boxZoomRef.current>) =>
    !box.chart.isDisposed() && box.chart === chartRef.current?.getEchartsInstance() &&
    box.scope === yZoomContextRef.current.scope &&
    box.pageStart === pageWindowRef.current.pageStart && box.pageEnd === pageWindowRef.current.pageEnd;

  const applyBoxZoom = (clientX: number, clientY: number) => {
    const box = boxZoomRef.current;
    if (!box || !boxContextIsCurrent(box) || !samplesRef.current.length) return;
    const selection = getBoxSelection(clientX, clientY);
    if (!selection) return;
    const chart = box.chart;
    const vertical = yZoomContextRef.current;

    // Read every selection coordinate before committing either dimension.
    // Overlay axes have independent scales; stacked Y selection is local.
    const startSequence = selection.zoomX
      ? chart.convertFromPixel({ xAxisIndex: box.gridIndex }, selection.left) as number : NaN;
    const endSequence = selection.zoomX
      ? chart.convertFromPixel({ xAxisIndex: box.gridIndex }, selection.right) as number : NaN;
    const ranges: Record<string, { min: number; max: number }> = {};
    if (selection.zoomY && vertical.enabled) {
      for (const [index, key] of vertical.keys.entries()) {
        if (!key || (vertical.stackedByUnit && index !== box.gridIndex)) continue;
        const min = chart.convertFromPixel({ yAxisIndex: index }, selection.bottom) as number;
        const max = chart.convertFromPixel({ yAxisIndex: index }, selection.top) as number;
        const range = boxZoomYAxisRange(min, max);
        if (range) ranges[key] = range;
      }
    }

    if (Object.keys(ranges).length) {
      setYZoom(current => current.scope === box.scope
        ? { ...current, ranges: { ...current.ranges, ...ranges } } : current);
    }
    if (selection.zoomX && Number.isFinite(startSequence) && Number.isFinite(endSequence)) {
      const percents = sequencesToViewportPercents(box.pageStart, box.pageEnd, startSequence, endSequence);
      applyViewportPercents(chart, percents.startPercent, percents.endPercent);
    }
    eventTipKeyRef.current = null;
    eventTipPosRef.current = null;
    setEventTip(null);
    setHover(null);
  };

  const handlePlotPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.shiftKey || dragRef.current || yPanActiveRef.current) return;
    const chart = chartRef.current?.getEchartsInstance();
    if (!chart || chart.isDisposed() || !chart.getDom().contains(event.target as Node)) return;
    const rect = chart.getDom().getBoundingClientRect();
    const gridIndex = plotGridAt(chart, event.clientX - rect.left, event.clientY - rect.top);
    if (gridIndex === null) return;
    const grid = readBoxZoomGrid(chart, gridIndex);
    if (!grid) return;

    boxZoomRef.current = {
      pointerId: event.pointerId,
      originX: event.clientX,
      originY: event.clientY,
      startX: event.clientX - rect.left,
      startY: event.clientY - rect.top,
      chart, gridIndex, grid, scope: yZoomContextRef.current.scope,
      ...pageWindowRef.current,
      active: true,
      dragging: false,
    };
  };

  const handlePlotPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const box = boxZoomRef.current;
    if (!box?.active || box.pointerId !== event.pointerId) return;
    if (!boxContextIsCurrent(box)) {
      finishPlotPointer(event, true);
      return;
    }
    const distance = Math.max(Math.abs(event.clientX - box.originX), Math.abs(event.clientY - box.originY));
    if (!box.dragging && distance >= BOX_ZOOM_DRAG_THRESHOLD_PX) {
      box.dragging = true;
      hideCrosshair();
      eventTipKeyRef.current = null;
      eventTipPosRef.current = null;
      setEventTip(null);
      setHover(null);
      plotAreaRef.current?.setPointerCapture(event.pointerId);
    }

    if (box.dragging) {
      updateZoomSelection(event.clientX, event.clientY);
    }
  };

  const finishPlotPointer = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const box = boxZoomRef.current;
    if (!box?.active || box.pointerId !== event.pointerId) return;

    if (!cancelled && boxContextIsCurrent(box)) {
      if (box.dragging) {
        applyBoxZoom(event.clientX, event.clientY);
      } else {
        seekAtClientPosition(event.clientX, event.clientY);
      }
      // A drag, including a returned-to-origin rectangle, never seeks.
      suppressClickRef.current = true;
    }

    if (box.dragging) suppressClickRef.current = true;
    boxZoomRef.current = null;
    hideZoomSelection();
    if (plotAreaRef.current?.hasPointerCapture(event.pointerId)) {
      plotAreaRef.current.releasePointerCapture(event.pointerId);
    }
  };

  const handlePlotPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    finishPlotPointer(event, false);
  };

  const handlePlotPointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    finishPlotPointer(event, true);
  };

  const handlePlotDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.shiftKey) return;
    const chart = chartRef.current?.getEchartsInstance();
    if (!chart || chart.isDisposed()) return;

    const plot = plotAreaRef.current;
    if (!plot) return;

    const rect = plot.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const localY = event.clientY - rect.top;
    if (plotGridAt(chart, localX, localY) === null) return;

    event.preventDefault();
    event.stopPropagation();
    suppressClickRef.current = true;
    boxZoomRef.current = null;
    hideZoomSelection();
    handleResetZoom();
  };

  const listenerCleanupRef = useRef<(() => void) | null>(null);

  // Keep the latest callback and sample range accessible
  // without re-registering chart listeners on each render.
  const onSeekRef = useRef(onSeek);
  const investigationBookmarksRef = useRef(investigationBookmarks);
  investigationBookmarksRef.current = investigationBookmarks;
  const timelineStagesRef = useRef(timelineStages);
  timelineStagesRef.current = timelineStages;
  const timelineEventsRef = useRef(timelineEvents);
  timelineEventsRef.current = timelineEvents;
  const eventMarkerRef = useRef<{ y: number; yAxisIndex: 0 | 1 } | null>(null);
  const onScrubStartRef = useRef(onScrubStart);
  const onScrubEndRef = useRef(onScrubEnd);
  const samplesRef = useRef(samples);
  const currentSequenceRef = useRef(currentSequence);
  const channelsRef = useRef(channels);
  const selectedIdsRef = useRef(selectedChannelIds);
  const rightAxisSetRef = useRef(rightAxisSet);
  const hasRightAxisRef = useRef(hasRightAxis);
  const seriesColorByChannelIdRef = useRef<Map<string, string>>(new Map());
  const pageWindowRef = useRef({ pageStart, pageEnd });
  const sampleCountRef = useRef(sampleCount);
  const pendingChartViewportRef = useRef<PendingChartViewport | null>(null);
  const pendingViewportRestoreRef = useRef<ChartViewportSnapshot | null>(null);
  const latestViewportRef = useRef<ChartViewportSnapshot | null>(null);
  const chartViewRef = useRef<{ pageStart: number; pageEnd: number; samples: SampleRangeItem[]; gaps: ChartSamplingGap[] }>({
    pageStart: 0,
    pageEnd: 0,
    samples: [],
    gaps: [],
  });
  const chartViewSessionRef = useRef(sessionId);
  const edgeScrollAtRef = useRef(0);
  const cursorUiRef = useRef({ showCursor, cursorHovered, previewSequence, paletteMode: theme.palette.mode });
  const markLineSeriesIdRef = useRef<string | undefined>(undefined);

  pageWindowRef.current = { pageStart, pageEnd };
  cursorUiRef.current = { showCursor, cursorHovered, previewSequence, paletteMode: theme.palette.mode };

  onSeekRef.current = onSeek;
  onScrubStartRef.current = onScrubStart;
  onScrubEndRef.current = onScrubEnd;
  samplesRef.current = samples;
  sampleCountRef.current = sampleCount;
  currentSequenceRef.current = currentSequence;
  channelsRef.current = channels;
  selectedIdsRef.current = selectedChannelIds;
  rightAxisSetRef.current = rightAxisSet;
  hasRightAxisRef.current = hasRightAxis && !stackedByUnit;

  // Track the last replay position independently of manual chart paging.
  // A page change must never be interpreted as a replay cursor movement.
  // Manual page browsing is independent of the replay cursor.
  const manualPageRef = useRef(false);
  const rangeKey = `${sessionId}:${stageView}:${stageKey ?? "full"}`;
  const previousRangeKeyRef = useRef(rangeKey);
  useLayoutEffect(() => {
    if (previousRangeKeyRef.current === rangeKey) return;
    previousRangeKeyRef.current = rangeKey;
    if (!pendingViewportRestoreRef.current) {
      manualPageRef.current = false;
      pendingChartViewportRef.current = { kind: "reset" };
    }
  }, [rangeKey]);
  // A window left between page boundaries follows the cursor onto the real page
  // once the cursor leaves it. Playback may leave the window unaligned while
  // the cursor is still inside, and pausing keeps that view.
  if (
    !stageRange &&
    playbackState !== "playing" &&
    sampleCount > 0 &&
    currentSequence !== null &&
    !manualPageRef.current &&
    !viewportLockRef.current && !hasManualYAxisZoom &&
    dragRef.current === null &&
    pageStart % PAGE_SIZE !== 0 &&
    (currentSequence < pageStart || currentSequence >= pageEnd)
  ) {
    const aligned = pageStartForSequence(
      Math.max(0, Math.min(currentSequence, sampleCount - 1)),
      sampleCount,
    );
    if (aligned !== pageStart) {
      pendingChartViewportRef.current = { kind: "reset" };
      setPageStart(aligned);
    }
  }
  const activePageRef = useRef(activePage);
  activePageRef.current = activePage;
  const lastReplayPositionRef = useRef<{
    sessionId: string;
    sequence: number | null;
    playbackState: RecordingChartProps["playbackState"];
  } | null>(null);

  useEffect(() => {
    const previous = lastReplayPositionRef.current;
    const sessionChanged = previous?.sessionId !== sessionId;
    const sequenceChanged = previous?.sequence !== currentSequence;

    const playbackStarted = !sessionChanged && playbackState === "playing" &&
      previous?.playbackState !== "playing";

    lastReplayPositionRef.current = { sessionId, sequence: currentSequence, playbackState };

    if (sessionChanged) {
      manualPageRef.current = false;
      dragRef.current = null;
      setPreviewSequence(null);
      setSamples([]);
      setHover(null);
    } else if (sequenceChanged && !dragRef.current && previewSequence !== null) {
      setPreviewSequence(null);
    }

    if (!sessionChanged && (viewportLockRef.current || hasManualYAxisZoom)) return;

    // Starting playback explicitly resumes cursor-follow mode even if the
    // current sequence has not changed yet. Browsing while paused is separate.
    if (playbackStarted && manualPageRef.current && !dragRef.current) {
      manualPageRef.current = false;
      if (currentSequence !== null && currentSequence >= rangeStart &&
          currentSequence < rangeStart + rangeLength &&
          (currentSequence < pageStart || currentSequence >= pageEnd)) {
        pendingViewportRestoreRef.current = null;
        pendingChartViewportRef.current = { kind: "reset" };
        setPageStart(pageForSequence(currentSequence));
        return;
      }
    }

    if (stageKey) {
      if (dragRef.current || (!sequenceChanged && !playbackStarted) || currentSequence === null) return;
      if (manualPageRef.current && currentSequence >= pageStart && currentSequence < pageEnd) {
        manualPageRef.current = false;
      }
      if (manualPageRef.current) return;
      if (slidingWindow && playbackState === "playing") {
        const next = slidingWindowStart(pageStart - rangeStart, currentSequence - rangeStart,
          rangeLength, previous?.sequence == null || currentSequence >= previous.sequence);
        if (next !== null) setPageStart(rangeStart + next);
      } else if (currentSequence < pageStart || currentSequence >= pageEnd) {
        pendingChartViewportRef.current = { kind: "reset" };
        setPageStart(pageForSequence(currentSequence));
      }
      return;
    }

    // Manual page browsing must remain independent of ordinary replay updates.
    // Resume following only when replay crosses an actual page boundary.
    // This avoids snapping back after clicking Previous/Next while still
    // allowing forward and reverse playback to transition between pages.
    const previousReplayPage = previous?.sequence == null
      ? null
      : Math.floor(previous.sequence / PAGE_SIZE);
    const currentReplayPage = currentSequence == null
      ? null
      : Math.floor(currentSequence / PAGE_SIZE);
    const crossedPageBoundary = !sessionChanged && sequenceChanged &&
      previousReplayPage !== null && currentReplayPage !== null &&
      previousReplayPage !== currentReplayPage;

    // Resume auto-follow only after the cursor reaches the page the user
    // navigated to (not on the first boundary cross while still behind it).
    if (crossedPageBoundary && currentReplayPage !== null &&
        currentReplayPage >= activePageRef.current) {
      manualPageRef.current = false;
    }

    if (dragRef.current || manualPageRef.current) return;

    // Manual Next/Previous page navigation does not change either value.
    if (!sessionChanged && !sequenceChanged && !playbackStarted) return;

    if (
      slidingWindow &&
      playbackState === "playing" &&
      !sessionChanged &&
      currentSequence !== null &&
      sampleCount > 0
    ) {
      const sequence = Math.max(0, Math.min(currentSequence, sampleCount - 1));
      const forward = previous?.sequence == null || sequence >= previous.sequence;
      const nextStart = slidingWindowStart(pageStart, sequence, sampleCount, forward);
      if (nextStart !== null) {
        // A one-sample follow should pan. Only a real jump opens the new range
        // from scratch, so a zoom is not cleared on every playback tick.
        if (Math.abs(nextStart - pageStart) > Math.max(1, Math.round(PAGE_SIZE * 0.02))) {
          pendingChartViewportRef.current = { kind: "reset" };
        }
        setPageStart(nextStart);
      }
      return;
    }

    if (currentSequence === null || sampleCount <= 0) {
      pendingChartViewportRef.current = { kind: "reset" };
      setPageStart(0);
      return;
    }

    const sequence = Math.max(0, Math.min(currentSequence, sampleCount - 1));
    const aligned = pageStartForSequence(sequence, sampleCount);
    if (sessionChanged) {
      pendingChartViewportRef.current = { kind: "reset" };
      setPageStart((current) => (current === aligned ? current : aligned));
      return;
    }

    // Stay on the loaded window while the cursor is still inside it, including a
    // window that playback slid off a page boundary. Leaving that window opens
    // the fixed page that contains the cursor.
    const windowEnd = Math.min(sampleCount, pageStart + PAGE_SIZE);
    if (sequence >= pageStart && sequence < windowEnd) return;

    pendingChartViewportRef.current = { kind: "reset" };
    setPageStart(aligned);
  }, [sessionId, currentSequence, sampleCount, previewSequence, playbackState, pageStart, pageEnd, slidingWindow, stageKey, rangeStart, rangeLength, pageForSequence, setPageStart, hasManualYAxisZoom]);

  const slidingWindowRef = useRef(slidingWindow);
  useEffect(() => {
    const turnedOff = slidingWindowRef.current && !slidingWindow;
    slidingWindowRef.current = slidingWindow;
    if (viewportLockRef.current || !turnedOff || currentSequence === null || sampleCount <= 0) return;
    const aligned = pageForSequence(Math.max(rangeStart, Math.min(currentSequence, rangeEnd - 1)));
    if (aligned === pageStart) return;
    manualPageRef.current = false;
    pendingChartViewportRef.current = { kind: "reset" };
    setPageStart(aligned);
  }, [slidingWindow, currentSequence, sampleCount, pageStart, rangeStart, rangeEnd, pageForSequence, setPageStart]);

  const samplesWindowRef = useRef<{ start: number; end: number } | null>(null);
  const chartContext = useChartSampleLoading({
    sessionId, sampleCount, pageStart, pageEnd, stageKey,
    selectedChannelCount: selectedChannelIds.length,
    playbackState, samplesRef, samplesWindowRef, setSamples, setLoading, setError,
    onWindowChange: () => {
      if (!dragRef.current && playbackState !== "playing") {
        setHover(null);
        setInspectedSample(null);
        setCursorLabelX(null);
      }
    },
  });

  useEffect(() => {
    if (selectedChannelIds.length === 0) {
      setHover(null);
      setInspectedSample(null);
      setCursorLabelX(null);
    }
  }, [selectedChannelIds.length, setCursorLabelX]);

  useEffect(() => {
    if (!readyChart || readyChart.isDisposed()) return;
    const element = readyChart.getDom();
    let frameId: number | null = null;

    const observer = new ResizeObserver(() => {
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
      }

      frameId = requestAnimationFrame(() => {
        frameId = null;
        if (!readyChart.isDisposed() && element.clientWidth > 0 && element.clientHeight > 0) {
          readyChart.resize({ width: "auto", height: "auto" });
          refreshCrosshair();
        }
      });
    });

    observer.observe(element);

    return () => {
      observer.disconnect();

      if (frameId !== null) {
        cancelAnimationFrame(frameId);
      }
    };
  }, [readyChart, refreshCrosshair]);

  // Browsing another chart page must not seek or invalidate playback.
  // Keep the selected page visible until the user explicitly scrubs/seeks.
  const navigateToPage = (direction: -1 | 1) => {
    if (playbackState === "playing" && slidingWindow) return;
    const aligned = rangeStart + Math.floor((pageStart - rangeStart) / PAGE_SIZE) * PAGE_SIZE;
    const next = Math.max(rangeStart, Math.min(maxPageStart, aligned + direction * PAGE_SIZE));
    if (next === pageStart) return;
    manualPageRef.current = true;
    pendingChartViewportRef.current = { kind: "reset" };
    setCursorLabelX(null);
    setPageStart(next);
  };

  const samplesMatchWindow =
    samples.length > 0 &&
    samples[0].sequence >= pageStart &&
    samples[samples.length - 1].sequence < pageEnd &&
    (!stageKey || (samplesWindowRef.current?.start === pageStart && samplesWindowRef.current.end === pageEnd));
  if (chartViewSessionRef.current !== sessionId) {
    chartViewSessionRef.current = sessionId;
    chartViewRef.current = { pageStart: 0, pageEnd: 0, samples: [], gaps: [] };
  } else if (samplesMatchWindow && chartContext && chartViewRef.current.samples !== samples) {
    chartViewRef.current = { pageStart, pageEnd, samples, gaps: mapRecordingDiscontinuities(chartContext.discontinuities) };
  }
  const plotPageStart = chartViewRef.current.pageStart;
  const plotPageEnd = chartViewRef.current.pageEnd;
  const plotSamples = stageRange && (plotPageStart < rangeStart || plotPageEnd > rangeEnd)
    ? EMPTY_PLOT_SAMPLES : chartViewRef.current.samples;


  const hasPlottedSeries = useMemo(() => {
    if (selectedChannelIds.length === 0 || plotSamples.length === 0) return false;
    return channels.some(
      (channel) =>
        selectedChannelIds.includes(channel.channelId) &&
        isNumericChartChannel(plotSamples, channel.channelId),
    );
  }, [channels, selectedChannelIds, plotSamples]);
  const hasStateChannels = channels.some(
    (channel) => selectedChannelIds.includes(channel.channelId) &&
      (channel.valueType === "Boolean" || channel.valueType === "Categorical"),
  );

  const visibleInvestigationBookmarkCount = useMemo(
    () =>
      investigationBookmarks.filter(
        (item) =>
          item.sampleSequence >= plotPageStart && item.sampleSequence < plotPageEnd,
      ).length,
    [investigationBookmarks, plotPageStart, plotPageEnd],
  );

  const showAxisRangeWarning = useMemo(() => {
    if (samples.length === 0) return false;
    if (Object.keys(axisPins).length === 0) return false;

    const plottedChannelIds = channels
      .filter(
        (channel) =>
          selectedChannelIds.includes(channel.channelId) &&
          isNumericChartChannel(samples, channel.channelId),
      )
      .map((channel) => channel.channelId);

    if (plottedChannelIds.length < 2) return false;

    const rangesForAxis = (useRight: boolean) =>
      plottedChannelIds
        .filter((channelId) => rightAxisSet.has(channelId) === useRight)
        .map((channelId) => collectPlottedSeriesRange(samples, channelId))
        .filter((range): range is PlottedSeriesRange => range !== null);

    return (
      axisHasDivergentRanges(rangesForAxis(false)) ||
      axisHasDivergentRanges(rangesForAxis(true))
    );
  }, [samples, channels, selectedChannelIds, rightAxisSet, axisPins]);

  const samplingGaps = plotSamples.length ? chartViewRef.current.gaps : EMPTY_SAMPLING_GAPS;
  const [gapInspection, setGapInspection] = useState<{ sessionId: string; sequence: number } | null>(null);
  const inspectedGap = gapInspection?.sessionId === sessionId
    ? samplingGaps.find(gap => gap.afterSequence === gapInspection.sequence) : undefined;

  const cursorVisualRef = useRef({ currentSequence, showCursor, cursorHovered, previewSequence });
  cursorVisualRef.current = { currentSequence, showCursor, cursorHovered, previewSequence };
  const { option, axisZoomKeys } = useMemo(() => {
    const result = buildRecordingChartOption({
      channels, plotSamples, selectedChannelIds, rightAxisSet, hasRightAxis,
      chartTheme, ...cursorVisualRef.current,
      // The DOM drag line is the only cursor during a drag, including page changes.
      showCursor: cursorVisualRef.current.showCursor && !dragRef.current,
       selectedTimelineEventSequence,
      plotPageStart, plotPageEnd, paletteMode: theme.palette.mode,
      investigationBookmarks, timelineEvents, stackedByUnit, samplingGaps, tooltipsEnabled: globalTooltipsEnabled, yAxisRanges, lockedYAxisLayout,
    });
    seriesColorByChannelIdRef.current = result.seriesColorByChannelId;
    eventMarkerRef.current = result.eventMarker;
    return result;
  }, [
    channels, plotSamples, selectedChannelIds, rightAxisSet, hasRightAxis,
    chartTheme,
     plotPageStart, plotPageEnd, theme.palette.mode, investigationBookmarks, timelineEvents, stackedByUnit, samplingGaps,
     selectedTimelineEventSequence, globalTooltipsEnabled, yAxisRanges, lockedYAxisLayout,
  ]);
  yZoomContextRef.current = { scope: yZoomScope, keys: axisZoomKeys, stackedByUnit, enabled: !loading && hasPlottedSeries };
  const yAxisPan = useYAxisPan({
    chart: readyChart, scope: yZoomScope, axisKeys: axisZoomKeys,
    stackedByUnit, enabled: !loading && hasPlottedSeries,
    isOtherDragActive: () => dragRef.current !== null || boxZoomRef.current?.active === true,
    onPanStart: () => {
      hideCrosshair();
      const grids = readyChart && readYAxisPanLayout(readyChart, stackedByUnit ? axisZoomKeys.length : 1);
      setPanLayout(grids ? { scope: yZoomScope, grids } : null);
      eventTipKeyRef.current = null;
      eventTipPosRef.current = null;
      setEventTip(null);
      setHover(null);
    },
    onPanEnd: () => setPanLayout(null),
    onPan: (scope, key, range) => {
      setYZoom(current => current.scope === scope
        ? { ...current, ranges: { ...current.ranges, [key]: range } }
        : current);
    },
  });
  const yPanActiveRef = yAxisPan.activeRef;
  // ECharts' merged series array can have a different order than our option.
  // Use the same designated host for imperative wheel updates as the option and
  // useChartCursorSync, not the first series returned by getOption().
  markLineSeriesIdRef.current = (option.series[0] as { id?: string } | undefined)?.id;
  const groupCount = Array.isArray(option.grid) ? option.grid.length : 1;

  const publishedSeriesColorKeyRef = useRef("");
  useEffect(() => {
    const entries = [...seriesColorByChannelIdRef.current.entries()]
      .sort((left, right) => left[0].localeCompare(right[0]));
    const key = entries.map(([id, color]) => `${id}:${color}`).join("|");
    if (key === publishedSeriesColorKeyRef.current) return;
    publishedSeriesColorKeyRef.current = key;
    onSeriesColorsChange?.(Object.fromEntries(entries));
  }, [option, onSeriesColorsChange]);

  useChartCursorSync({
    chart: readyChart, sessionId, pageStart, pageEnd, sampleCount, samples, option, currentSequence,
    previewSequence, playbackState, showCursor, cursorHovered, paletteMode: theme.palette.mode,
    investigationBookmarks, pageWindowRef, latestViewportRef, pendingChartViewportRef,
    dragRef, cursorHandleRef, setCursorLabelX, setPlotFrame,
  });

  useLayoutEffect(() => {
    if (!readyChart || loading || !hasPlottedSeries) hideCrosshair();
    else refreshCrosshair();
  }, [option, readyChart, loading, hasPlottedSeries, hideCrosshair, refreshCrosshair]);

  useLayoutEffect(() => {
    syncCursorHandleVerticalPosition();
  }, [syncCursorHandleVerticalPosition, cursorLabelX, currentSequence, previewSequence, showCursor]);

  useEffect(() => {
    if (viewportFocusRequestId <= 0 || viewportFocusSequence == null || loading) return;
    withChart((chart) => {
      const { pageStart: ps, pageEnd: pe } = pageWindowRef.current;
      const viewport = readSequenceViewport(chart, ps, pe);
      if (!viewport) return;
      if (viewportFocusSequence < ps || viewportFocusSequence >= pe) return;
      const next = viewportFocusRange
        ? viewportToFocusRange(ps, pe, viewportFocusRange)
        : viewportToRevealSequence(viewport, viewportFocusSequence);
      if (next) applyViewportPercents(chart, next.startPercent, next.endPercent);
    });
  }, [viewportFocusRequestId, viewportFocusSequence, viewportFocusRange, pageStart, pageEnd, loading, readyChart]);

  useEffect(() => {
    if (restoreChartViewportRequestId <= 0 || !restoreChartViewport) return;
    pendingViewportRestoreRef.current = restoreChartViewport;
    pendingChartViewportRef.current = null;
    manualPageRef.current = true;
    setStageView(false);
    setFullPageStart(restoreChartViewport.pageStart);
  }, [restoreChartViewportRequestId, restoreChartViewport]);

  useEffect(() => {
    const pending = pendingViewportRestoreRef.current;
    if (!pending || loading || samples.length === 0 || pageStart !== pending.pageStart ||
        !readyChart || readyChart.isDisposed() ||
        chartRef.current?.getEchartsInstance() !== readyChart) {
      return;
    }

    // echarts-for-react replaces its temporary instance before onChartReady.
    // Restoring earlier loses the zoom when the final instance is initialized.
    pendingViewportRestoreRef.current = null;
    applyViewportPercents(readyChart, pending.dataZoomStartPercent, pending.dataZoomEndPercent);
    manualPageRef.current = false;
  }, [loading, samples, pageStart, readyChart, restoreChartViewportRequestId, sampleCount]);

  useEffect(() => {
    if (!registerChartViewportReader) return;

    registerChartViewportReader({
      read: () => {
        const chart = chartRef.current?.getEchartsInstance();
        if (chart && !chart.isDisposed()) {
          const { pageStart: ps, pageEnd: pe } = pageWindowRef.current;
          const viewport = readSequenceViewport(chart, ps, pe);
          if (viewport) {
            latestViewportRef.current = snapshotSequenceViewport(viewport, sampleCountRef.current);
          }
        }
        // The chart unmounts on Triage. Keep the last layout so leaving the
        // page is not treated as an unsaved viewport change.
        return latestViewportRef.current;
      },
    });

    return () => {
      registerChartViewportReader(null);
    };
  }, [registerChartViewportReader]);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const active = document.activeElement;
      if (
        active !== root &&
        active !== document.body &&
        !root.contains(active)
      ) {
        return;
      }
      if (active === document.body || active instanceof HTMLElement &&
          (active.isContentEditable || active.closest("input, textarea, select, [role='textbox'], [role='dialog']"))) return;

      const key = event.key;
      const withMeta = event.ctrlKey || event.metaKey;

      if (!withMeta && (key === "=" || key === "+")) {
        event.preventDefault();
        handleZoomIn();
        return;
      }
      if (!withMeta && key === "-") {
        event.preventDefault();
        handleZoomOut();
        return;
      }
      if (!withMeta && key === "0") {
        event.preventDefault();
        handleResetZoom();
        return;
      }
      if (!withMeta && (key === "f" || key === "F")) {
        event.preventDefault();
        handleZoomToReplay();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  const handleLabelPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || dragRef.current) return;
    const chart = chartRef.current?.getEchartsInstance();
    const sequence = previewSequence ?? currentSequence;
    if (!chart || chart.isDisposed() || sequence === null) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { sequence };
    hideCrosshair();
    if (stackedCursorLineRef.current) stackedCursorLineRef.current.style.display = "none";
    suppressClickRef.current = true;
    setHover(null);
    setInspectedSample(null);

    // Hide the authoritative ECharts markLine once while dragging. A lightweight
    // DOM line takes its place; ECharts is not updated again until release.
    const firstSeriesId = (option.series[0] as { id?: string } | undefined)?.id;
    if (firstSeriesId) {
      chart.setOption({ series: [{ id: firstSeriesId, markLine: { data: [] } }] });
    }
    const line = dragLineRef.current;
    if (line) {
      line.style.display = "block";
      dragLineVisibleRef.current = true;
    }
    onScrubStartRef.current();
  };

  const handleLabelPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const chart = chartRef.current?.getEchartsInstance();
    const loaded = samplesRef.current;
    if (!chart || chart.isDisposed() || !loaded.length) return;
    const rect = chart.getDom().getBoundingClientRect();
    const x = event.clientX - rect.left;
    let rawSequence: number;
    try {
      rawSequence = chart.convertFromPixel({ xAxisIndex: 0 }, x) as number;
    } catch {
      return;
    }
    if (!Number.isFinite(rawSequence)) return;

    const window = pageWindowRef.current;
    const count = sampleCountRef.current;
    let axisLeft: number;
    let axisRight: number;
    try {
      axisLeft = chart.convertToPixel({ xAxisIndex: 0 }, window.pageStart) as number;
      axisRight = chart.convertToPixel(
        { xAxisIndex: 0 },
        Math.max(window.pageStart, window.pageEnd - 1),
      ) as number;
    } catch {
      axisLeft = Number.NaN;
      axisRight = Number.NaN;
    }

    const holdOnEdge = (direction: -1 | 1, edgePixel: number) => {
      const now = performance.now();
      const maxStart = maxPageStart;
      const aligned = rangeStart + Math.floor((window.pageStart - rangeStart) / PAGE_SIZE) * PAGE_SIZE;
      const nextStart = Math.max(rangeStart, Math.min(maxStart, aligned + direction * PAGE_SIZE));
      if (nextStart !== window.pageStart && now - edgeScrollAtRef.current >= 400) {
        edgeScrollAtRef.current = now;
        // Enter the next page at its first sample, or the previous page at its last.
        dragRef.current!.sequence = direction > 0
          ? nextStart
          : Math.min(rangeEnd - 1, nextStart + PAGE_SIZE - 1);
        pendingChartViewportRef.current = { kind: "reset" };
        setPageStart(nextStart);
        return;
      }
      const sequence = nextStart !== window.pageStart
        ? dragRef.current!.sequence
        : direction > 0
          ? Math.min(count - 1, window.pageEnd - 1)
          : window.pageStart;
      dragRef.current!.sequence = Math.max(0, Math.min(count - 1, sequence));
      let pixel = edgePixel;
      try {
        const converted = chart.convertToPixel({ xAxisIndex: 0 }, dragRef.current!.sequence) as number;
        if (Number.isFinite(converted)) pixel = converted;
      } catch {
        // The axis is still the page being left.
      }
      pendingDragXRef.current = pixel;
      renderDragPosition(pixel, dragRef.current!.sequence);
    };

    if (Number.isFinite(axisRight) && x > axisRight + 6 && window.pageEnd < rangeEnd) {
      holdOnEdge(1, axisRight);
      return;
    }
    if (Number.isFinite(axisLeft) && x < axisLeft - 6 && window.pageStart > rangeStart) {
      holdOnEdge(-1, axisLeft);
      return;
    }

    const sequence = nearestLoadedSampleSequence(loaded, rawSequence);
    if (sequence === null) return;
    dragRef.current.sequence = sequence;

    // Pixel position follows the pointer, clamped to the loaded sample range.
    // Snap only the recorded sequence; commit the seek on pointer release.
    let snappedX: number;
    try {
      snappedX = chart.convertToPixel({ xAxisIndex: 0 }, sequence) as number;
    } catch {
      return;
    }
    if (!Number.isFinite(snappedX)) return;
    pendingDragXRef.current = snappedX;
    if (dragFrameRef.current === null) {
      dragFrameRef.current = requestAnimationFrame(() => {
        dragFrameRef.current = null;
        if (dragRef.current && pendingDragXRef.current !== null) {
          renderDragPosition(pendingDragXRef.current, dragRef.current.sequence);
        }
      });
    }
  };

  const finishLabelDrag = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    if (!dragRef.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (dragFrameRef.current !== null) cancelAnimationFrame(dragFrameRef.current);
    dragFrameRef.current = null;
    pendingDragXRef.current = null;
    const sequence = cancelled ? currentSequence : dragRef.current.sequence;
    dragRef.current = null;
    dragLineVisibleRef.current = false;
    if (dragLineRef.current) dragLineRef.current.style.display = "none";
    if (stackedCursorLineRef.current) stackedCursorLineRef.current.style.display = "";
    // React now performs one authoritative chart update, rather than one per move.
    setPreviewSequence(sequence === currentSequence ? null : sequence);
    manualPageRef.current = false;
    suppressClickRef.current = false;
    // Restore the visible markLine immediately, including a no-op drag.
    const restoredChart = chartRef.current?.getEchartsInstance();
    const restoredSeriesId = (option.series[0] as { id?: string } | undefined)?.id;
    const restoreMarkLine = (
      chart: EChartsType | undefined,
      seriesId: string | undefined,
      cursorSequence: number | null,
    ) => {
      if (!chart || chart.isDisposed() || !seriesId) return;
      const { pageStart: ps, pageEnd: pe } = pageWindowRef.current;
      const ui = cursorUiRef.current;
      const markLine = buildFirstSeriesMarkLine({
        cursorSequence,
        pageStart: ps,
        pageEnd: pe,
        seriesLength: 1,
        cursorHovered: ui.cursorHovered,
        previewSequence: ui.previewSequence,
        paletteMode: ui.paletteMode,
        bookmarks: investigationBookmarksRef.current,
        ...markLineViewportFromChart(chart, ps, pe),
      });
      chart.setOption({
        series: [{
          id: seriesId,
          markLine: markLine ?? { data: [] },
        }],
      });
    };

    if (restoredChart && !restoredChart.isDisposed() && restoredSeriesId && sequence !== null) {
      restoreMarkLine(restoredChart, restoredSeriesId, sequence);
    }
    if (cancelled) {
      // Restore the original cursor after cancellation without seeking.
      const chart = chartRef.current?.getEchartsInstance();
      const firstSeriesId = (option.series[0] as { id?: string } | undefined)?.id;
      restoreMarkLine(chart, firstSeriesId, currentSequence);
      if (cursorHandleRef.current && cursorLabelX !== null) {
        renderDragPosition(cursorLabelX, currentSequence ?? 0);
      }
      return;
    }
    if (sequence !== null) onScrubEndRef.current(sequence);
  };

  const handleLabelPointerUp = (event: PointerEvent<HTMLDivElement>) =>
    finishLabelDrag(event, false);
  const handleLabelPointerCancel = (event: PointerEvent<HTMLDivElement>) =>
    finishLabelDrag(event, true);

  useLayoutEffect(() => {
    if (!dragRef.current || pendingDragXRef.current == null) return;
    renderDragPosition(pendingDragXRef.current, dragRef.current.sequence);
  }, [pageStart, samples]);

  useEffect(() => () => {
    if (dragFrameRef.current !== null) cancelAnimationFrame(dragFrameRef.current);
  }, []);

  // Detach our ZRender listeners when the chart unmounts.
  useEffect(() => () => listenerCleanupRef.current?.(), []);

  // Register click-to-seek when ECharts is initialized.
  // This also handles clicks on empty areas of the plot.
  const handleChartReady = useCallback(
    (chart: EChartsType) => {
      setReadyChart(chart);
      keepPointerVisible(chart);
      const chartDom = chart.getDom();
      let wheelFrame: number | null = null;

      const handleWheel = (event: WheelEvent) => {
        if (chart.isDisposed()) return;
        if (tooltipPanelRef.current?.contains(event.target as Node)) {
          return;
        }

        const rect = chartDom.getBoundingClientRect();
        const localX = event.clientX - rect.left;
        const localY = event.clientY - rect.top;
        // Some browsers translate a physical Shift+wheel gesture to deltaX.
        const delta = event.deltaY || (event.shiftKey ? event.deltaX : 0);
        if (!delta || dragRef.current || boxZoomRef.current?.dragging || yPanActiveRef.current) return;
        const factor = delta < 0 ? 0.85 : 1 / 0.85;
        const vertical = yZoomContextRef.current;
        const yTarget = vertical.enabled
          ? readYAxisWheelTarget(chart, vertical.keys, vertical.stackedByUnit, localX, localY, event.altKey)
          : null;
        const clearHover = () => {
          eventTipKeyRef.current = null;
          eventTipPosRef.current = null;
          setEventTip(null);
          setHover(null);
        };
        const zoomY = (targets: readonly AxisWheelTarget[]) => {
          if (!targets.length) return;
          setYZoom(current => {
            if (current.scope !== vertical.scope) return current;
            const ranges = applyYAxisWheelZoom(current.ranges, targets, factor);
            return ranges === current.ranges ? current : { ...current, ranges };
          });
        };
        // Axis gutters and Alt+wheel retain independent vertical-only zoom.
        if (yTarget) {
          event.preventDefault();
          event.stopPropagation();
          zoomY([yTarget]);
          clearHover();
          return;
        }
        if (event.altKey) return;
        const gridIndex = plotGridAt(chart, localX, localY);
        if (gridIndex === null) return;

        event.preventDefault();
        event.stopPropagation();
        clearHover();

        // Capture both coordinates before dataZoom changes the rendered grid.
        // Normal wheel zooms both dimensions; Shift+wheel is X-only.
        const coordinates = chart.convertFromPixel(
          { gridIndex },
          [localX, localY],
        ) as number[];
        const loaded = samplesRef.current;
        if (!loaded.length || !Number.isFinite(coordinates[0])) return;
        const anchor = nearestLoadedSampleSequence(loaded, coordinates[0]);
        if (anchor == null) return;

        if (vertical.enabled && !event.shiftKey) {
          zoomY(readPlotYAxisWheelTargets(chart, vertical.keys, vertical.stackedByUnit, gridIndex, localY));
        }
        const { pageStart: ps, pageEnd: pe } = pageWindowRef.current;
        zoomViewportAtAnchor(chart, ps, pe, anchor, factor);
        if (wheelFrame !== null) cancelAnimationFrame(wheelFrame);
        wheelFrame = requestAnimationFrame(() => {
          wheelFrame = null;
          if (chart.isDisposed() || dragRef.current) return;
          const { pageStart, pageEnd } = pageWindowRef.current;
          if (ps !== pageStart || pe !== pageEnd) return;
          const seriesId = markLineSeriesIdRef.current;
          // Removed channels can leave null entries in ECharts' merged series.
          const installedSeries = chart.getOption().series as Array<{ id?: string } | null> | undefined;
          if (!seriesId || !installedSeries?.some(series => series?.id === seriesId)) return;
          const vp = readSequenceViewport(chart, ps, pe);
          if (!vp) return;
          const ui = cursorUiRef.current;
          const cursorSequence = ui.showCursor ? ui.previewSequence ?? currentSequenceRef.current : null;
          const markLine = buildFirstSeriesMarkLine({
            cursorSequence,
            pageStart: ps,
            pageEnd: pe,
            seriesLength: 1,
            cursorHovered: ui.cursorHovered,
            previewSequence: ui.previewSequence,
            paletteMode: ui.paletteMode,
            bookmarks: investigationBookmarksRef.current,
            visibleMin: vp.visibleMin,
            visibleMax: vp.visibleMax,
          });
          chart.setOption(
            {
              series: [{
                id: seriesId,
                markLine: markLine ?? { data: [] },
              }],
            },
            { lazyUpdate: true },
          );
          const badge = cursorHandleRef.current;
          if (!badge || cursorSequence == null) return;
          if (cursorSequence < vp.visibleMin || cursorSequence > vp.visibleMax) return;
          const pixel = chart.convertToPixel({ xAxisIndex: 0 }, cursorSequence) as number;
          if (Number.isFinite(pixel)) badge.style.left = `${pixel}px`;
        });
      };

      chartDom.addEventListener("wheel", handleWheel, { passive: false, capture: true });

      const renderer = chart.getZr();
             const sequenceAt = (x: number, y: number): number | null => {
         const pixel: [number, number] = [x, y];
         const gridIndex = plotGridAt(chart, x, y);
         if (gridIndex === null) return null;
         const coords = chart.convertFromPixel({ gridIndex }, pixel) as number[];
         const loaded = samplesRef.current;
         if (!loaded.length || !Number.isFinite(coords[0])) return null;
         return nearestLoadedSampleSequence(loaded, coords[0]);
       };

       const handleClick = (event: { offsetX: number; offsetY: number }) => {
         if (suppressClickRef.current) {
           suppressClickRef.current = false;
           return;
         }
         const domEvent = (event as { event?: MouseEvent }).event;
         if (domEvent?.shiftKey) return;
         const sequence = sequenceAt(event.offsetX, event.offsetY);
         if (sequence !== null && sequence !== currentSequenceRef.current) {
           setInspectedSample(null);
           manualPageRef.current = false;
           onSeekRef.current(sequence);
         }
       };

const publishEventTip = (next: TimelineEventHit | null) => {
        const key = next?.key ?? null;
        const previous = eventTipPosRef.current;
        const samePosition = next !== null && previous !== null
          && Math.abs(previous.x - next.x) < 0.5
          && Math.abs(previous.y - next.y) < 0.5;
        if (key === eventTipKeyRef.current && (next === null || samePosition)) return;
        eventTipKeyRef.current = key;
        eventTipPosRef.current = next ? { x: next.x, y: next.y } : null;
        setEventTip(next);
      };

      const updateEventTip = (x: number, y: number) => {
        const marker = eventMarkerRef.current;
        const events = timelineEventsRef.current;
        const { pageStart: tipPageStart, pageEnd: tipPageEnd } = pageWindowRef.current;
        if (!marker || events.length === 0) {
          publishEventTip(null);
          return;
        }

        const candidates = [];
        for (const item of events) {
          if (item.sampleSequence < tipPageStart || item.sampleSequence >= tipPageEnd) {
            continue;
          }
          let pixel: number[];
          try {
            pixel = chart.convertToPixel(
              { xAxisIndex: 0, yAxisIndex: marker.yAxisIndex },
              [item.sampleSequence, marker.y],
            ) as number[];
          } catch {
            continue;
          }
          if (!pixel || pixel.length < 2 || !Number.isFinite(pixel[0]) || !Number.isFinite(pixel[1])) {
            continue;
          }
          candidates.push({
            key: `${item.sampleSequence}:${item.name}`,
            name: item.name,
            description: item.description,
            sampleSequence: item.sampleSequence,
            x: pixel[0],
            y: pixel[1],
            distance: Math.hypot(pixel[0] - x, pixel[1] - y),
          });
        }

        publishEventTip(pickTimelineEventHit(candidates, eventTipKeyRef.current));
      };

      const handleMove = (event: { offsetX: number; offsetY: number; event?: MouseEvent }) => {
        const pixel: [number, number] = [event.offsetX, event.offsetY];
        const gridIndex = plotGridAt(chart, pixel[0], pixel[1]);
        if (gridIndex === null || dragRef.current || boxZoomRef.current?.dragging ||
            yPanActiveRef.current || event.event?.buttons) {
          hideCrosshair();
          setHover(null);
          publishEventTip(null);
          return;
        }
        // Hover pointers are independent of both tooltip preferences. They
        // represent axis coordinates, not a click, seek or sampled value.
        crosshairRef.current = { chart, x: pixel[0], y: pixel[1] };
        chart.dispatchAction({ type: "updateAxisPointer", currTrigger: "mousemove", x: pixel[0], y: pixel[1] });
        // Event-marker hover is independent of the sample-value tooltip.
        if (globalTooltipsEnabledRef.current) updateEventTip(event.offsetX, event.offsetY);
        else publishEventTip(null);
        if (!sampleTooltipsEnabledRef.current) {
          setHover(null);
          return;
        }
        const coordinates = chart.convertFromPixel(
          { gridIndex }, pixel,
        ) as number[];
        const rawSequence = coordinates[0];
        const loaded = samplesRef.current;
        if (!Number.isFinite(rawSequence) || loaded.length === 0) {
          setHover(null);
          return;
        }

        // Find the nearest loaded sample, without assuming contiguous sequences.
        const sequence = nearestLoadedSampleSequence(loaded, rawSequence);
        const closest = loaded.find(sample => sample.sequence === sequence);
        if (!closest) return;
        const selected = new Set(selectedIdsRef.current);
        const values = channelsRef.current
          .filter((channel) => selected.has(channel.channelId))
          .map((channel) => ({
            name: formatChannelSeriesLabel(
              channel,
              rightAxisSetRef.current.has(channel.channelId),
              hasRightAxisRef.current,
            ),
            value: formatSampleValue(closest, channel.channelId),
            color: seriesColorByChannelIdRef.current.get(channel.channelId),
          }));
        setHover({
          sequence: closest.sequence,
          timestamp: formatTimestamp(closest.timestampNanoseconds, timestampOriginRef.current),
          x: event.offsetX,
          y: event.offsetY,
          values,
          activeStage: resolveActiveStage(
            timelineStagesRef.current,
            closest.sequence,
          ),
          lastEvent: resolveActiveStage(
            timelineEventsRef.current,
            closest.sequence,
          ),
        });
      };

      const handleLeave = () => {
        hideCrosshair();
        setHover(null);
        publishEventTip(null);
        setCursorHovered(false);
      };

      listenerCleanupRef.current?.();
      renderer.on("click", handleClick);
      renderer.on("mousemove", handleMove);
      renderer.on("globalout", handleLeave);
      const rememberManualZoom = () => {
        const { pageStart: ps, pageEnd: pe } = pageWindowRef.current;
        const viewport = readSequenceViewport(chart, ps, pe);
        if (viewport && (viewport.startPercent > 0.001 || viewport.endPercent < 99.999)) {
          viewportLockRef.current = true;
        }
      };
      chart.on("datazoom", rememberManualZoom);
      chart.on("datazoom", refreshCrosshair);
      listenerCleanupRef.current = () => {
        if (crosshairRef.current?.chart === chart) hideCrosshair();
        chartDom.removeEventListener("wheel", handleWheel, true);
        if (wheelFrame !== null) cancelAnimationFrame(wheelFrame);
        wheelFrame = null;
        if (!chart.isDisposed()) {
          renderer.off("click", handleClick);
          renderer.off("mousemove", handleMove);
          renderer.off("globalout", handleLeave);
          chart.off("datazoom", rememberManualZoom);
          chart.off("datazoom", refreshCrosshair);
        }
      };
    },
    [yPanActiveRef, hideCrosshair, refreshCrosshair],
  );

  return (
    <Box
      ref={containerRef}
      tabIndex={0}
      onContextMenu={suppressBrowserContextMenu}
      sx={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        minWidth: 0,
        minHeight: 0,
        overflow: "hidden",
        position: "relative",
        outline: "none",
        "&:focus-visible": {
          boxShadow: `inset 0 0 0 2px ${theme.palette.primary.main}`,
        },
      }}
    >
      {error && (
        <Alert
          severity="error"
          sx={{
            flexShrink: 0,
            mb: 1,
          }}
        >
          {error}
        </Alert>
      )}

      <RecordingChartToolbar
        sampleCount={sampleCount}
        currentSequence={currentSequence}
        currentTimestampNanoseconds={currentTimestampNanoseconds}
        timestampOrigin={timestampOrigin}
        onCursorContextMenu={(event) => {
          if (currentSequence === null) return;
          openSampleContextMenu(event, currentSequence, { x: cursorLabelX ?? 24, y: 48 });
        }}
        selectedChannelIds={selectedChannelIds}
        hasRightAxis={hasRightAxis}
        axisPins={axisPins}
        onClearAxisPins={onClearAxisPins}
        onAxisPinChange={onAxisPinChange}
        channels={channels}
        samples={samples}
        rightAxisSet={rightAxisSet}
        loading={loading}
        handleZoomOut={handleZoomOut}
        handleZoomIn={handleZoomIn}
        handleZoomToReplay={handleZoomToReplay}
        handleResetZoom={handleResetZoom}
        handleResetYZoom={handleResetYZoom}
        yZoomAvailable={hasPlottedSeries}
        yZoomActive={axisZoomKeys.some(key => key !== null && !!yAxisRanges[key])}
        chartTooltipsEnabled={sampleTooltipsEnabled}
        chartTooltipsAvailable={globalTooltipsEnabled}
        onToggleChartTooltips={() => setChartTooltipsEnabled(enabled => !enabled)}
        stageView={stageView}
        stackedByUnit={stackedByUnit}
        onStackedByUnitChange={(enabled) => {
          setHover(null);
          setInspectedSample(null);
          setEventTip(null);
          setStackedByUnit(enabled);
        }}
        onStageViewChange={(enabled) => {
          manualPageRef.current = false;
          pendingChartViewportRef.current = { kind: "reset" };
          setStageWindow(null);
          if (!enabled && currentSequence !== null) {
            setFullPageStart(pageStartForSequence(currentSequence, sampleCount));
          }
          viewportLockRef.current = false;
          setStageView(enabled);
        }}
      />
      {stageView && (
        <Typography variant="caption" color="text.secondary" sx={{ px: 0.5, flexShrink: 0 }}>
          {stageRange ? `${domainText("Current stage: ")}${stageRange.stage.name}` : domainText("No stage at the replay cursor; showing the full treatment.")}
        </Typography>
      )}
      {stackedByUnit && (
        <Typography variant="caption" color="text.secondary" sx={{ px: 0.5, flexShrink: 0 }}>
          Grouped by unit · Left/right axis pins apply in overlay layout
        </Typography>
      )}
      {samplingGaps.length > 0 && (
        <Typography variant="caption" color="text.secondary" sx={{ px: 0.5, flexShrink: 0 }}>
          {samplingGaps.length}{domainText(" recording ")}{samplingGaps.length === 1 ? "discontinuity" : "discontinuities"} on this page · markers are not to time scale
          <Button size="small" onClick={() => setGapInspection({ sessionId, sequence: samplingGaps[0].afterSequence })}>Inspect discontinuities</Button>
        </Typography>
      )}
      {inspectedGap && (
        <Alert severity="info" icon={false} onClose={() => setGapInspection(null)} sx={{ flexShrink: 0, maxHeight: 200, overflow: "auto" }}>
          <select aria-label={domainText("Recording discontinuity")} value={inspectedGap.afterSequence}
            onChange={event => setGapInspection({ sessionId, sequence: Number(event.target.value) })}>
            {samplingGaps.map(gap => <option key={gap.afterSequence} value={gap.afterSequence}>
              {gap.beforeSequence} → {gap.afterSequence}: {gap.classification === "RecordingGap" ? `${formatGapDuration(gap.observedIntervalNanoseconds)} elapsed` : "Backward timestamp"}
            </option>)}
          </select>
          <Typography variant="caption" component="div" sx={{ whiteSpace: "pre-line" }}>
            {recordingGapDescription(inspectedGap, timestampOrigin)}
          </Typography>
          <Button size="small" onClick={() => onSeek(inspectedGap.beforeSequence)}>Go to previous sample</Button>
          <Button size="small" onClick={() => onSeek(inspectedGap.afterSequence)}>Go to next sample</Button>
        </Alert>
      )}

      {hasRightAxis && !stackedByUnit && sampleCount > 0 && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{
            flexShrink: 0,
            px: 0.5,
            fontSize: "0.7rem",
            letterSpacing: 0.2,
            opacity: 0.85,
          }}
        >
          Left Y-axis: solid · Right Y-axis: dashed
        </Typography>
      )}

      <Box
        ref={stackedScrollContainerRef}
        onScroll={syncCursorHandleVerticalPosition}
        sx={{
          flex: 1,
          minHeight: 0,
          minWidth: 0,
          position: "relative",
          display: "flex",
          flexDirection: "column",
          overflowY: stackedByUnit ? "auto" : "hidden",
        }}
      >
        {loading && plotSamples.length === 0 && selectedChannelIds.length > 0 ? (
          <Box
            sx={{
              height: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <CircularProgress />
          </Box>
        ) : (hasPlottedSeries || hasStateChannels) && plotSamples.length > 0 ? (
          <>
          <Box
            ref={plotAreaRef}
            data-chart-plot="true"
            sx={{
              height: hasStateChannels ? "auto" : "100%",
              flex: hasStateChannels ? 1 : "none",
              minHeight: hasStateChannels ? 96 : stackedByUnit ? `${Math.max(1, groupCount) * 220}px` : 0,
              width: "100%",
              position: "relative",
              "& canvas": {
                pointerEvents: "none",
              },
              '&[data-y-pan-cursor="true"], &[data-y-pan-cursor="true"] .echarts-for-react, &[data-y-pan-cursor="true"] .echarts-for-react *': {
                cursor: "ns-resize !important",
              },
            }}
            onContextMenu={handlePlotContextMenu}
            onDoubleClick={handlePlotDoubleClick}
            onPointerDown={handlePlotPointerDown}
            onPointerMove={handlePlotPointerMove}
            onPointerUp={handlePlotPointerUp}
            onPointerCancel={handlePlotPointerCancel}
            onPointerDownCapture={event => {
              containerRef.current?.focus({ preventScroll: true });
              yAxisPan.onPointerDownCapture(event);
            }}
            onPointerMoveCapture={yAxisPan.onPointerMoveCapture}
            onPointerUpCapture={yAxisPan.onPointerUpCapture}
            onPointerCancelCapture={yAxisPan.onPointerCancelCapture}
            onLostPointerCapture={event => {
              yAxisPan.onLostPointerCapture(event);
              handlePlotPointerCancel(event);
            }}
            onPointerLeave={event => {
              yAxisPan.onPointerLeave(event);
              if (!boxZoomRef.current?.dragging) handlePlotPointerCancel(event);
            }}
            onClickCapture={yAxisPan.onClickCapture}
            onDoubleClickCapture={yAxisPan.onDoubleClickCapture}
          >
          <Box
            ref={zoomSelectRef}
            data-chart-zoom-selection="true"
            aria-hidden
            sx={{
              display: "none",
              position: "absolute",
              boxSizing: "border-box",
              border: 1,
              borderColor: "primary.main",
              bgcolor: (muiTheme) =>
                muiTheme.palette.mode === "dark"
                  ? "rgba(78,168,255,0.16)"
                  : "rgba(29,78,216,0.14)",
              pointerEvents: "none",
              zIndex: 9,
            }}
          />
          <ReactECharts
            key={sessionId}
            ref={chartRef}
            option={option}
            notMerge={false}
            replaceMerge={["series", "yAxis", "xAxis", "grid"]}
            onChartReady={handleChartReady}
            autoResize={false}
            onEvents={{
              click: (params: {
                componentType?: string;
                seriesId?: string;
                data?: {
                  bookmarkSequence?: number;
                  sampleSequence?: number;
                  value?: [number, number];
                };
              }) => {
                if (params.seriesId === TIMELINE_EVENTS_SERIES_ID) {
                  const sequence = params.data?.sampleSequence;
                  if (sequence == null || !Number.isFinite(sequence)) return;
                   setSelectedTimelineEventSequence(sequence);
                  manualPageRef.current = false;
                  onSeekRef.current(sequence);
                  return;
                }
                if (params.componentType !== "markLine") return;
                const sequence = params.data?.bookmarkSequence;
                if (sequence == null || !Number.isFinite(sequence)) return;
                manualPageRef.current = false;
                onSeekRef.current(sequence);
              },
            }}
            style={{
              height: "100%",
              width: "100%",
              cursor: "default",
            }}
          />
          {plotFrame && samplingGaps.map(gap => {
            const boundary = Math.max(plotPageStart + 0.25, Math.min(Math.max(plotPageStart + 1, plotPageEnd - 1) - 0.25, gap.beforeSequence + 0.5));
            if (boundary < plotFrame.min || boundary > plotFrame.max) return null;
            const left = plotFrame.left + (boundary - plotFrame.min) / Math.max(1, plotFrame.max - plotFrame.min) * plotFrame.width;
            return <Box component="button" type="button" key={gap.afterSequence}
              aria-label={`Inspect discontinuity between samples ${gap.beforeSequence} and ${gap.afterSequence}`}
              title={globalTooltipsEnabled ? recordingGapDescription(gap, timestampOrigin) : undefined}
              onPointerDown={event => event.stopPropagation()}
              onPointerMove={event => event.stopPropagation()}
              onPointerUp={event => event.stopPropagation()}
              onDoubleClick={event => event.stopPropagation()}
              onClick={event => { event.stopPropagation(); setGapInspection({ sessionId, sequence: gap.afterSequence }); }}
              sx={{ position: "absolute", left, top: plotFrame.plotTop, height: 18,
                width: 10, transform: "translateX(-50%)", p: 0, border: 0, bgcolor: "transparent", zIndex: 7,
                cursor: "help", "&:focus-visible": { outline: "2px dashed", outlineColor: "text.secondary" } }} />;
          })}
          {stackedByUnit && showCursor && cursorLabelX !== null && dragRef.current === null && (
            <Box
              ref={stackedCursorLineRef}
              aria-hidden="true"
              sx={{ position: "absolute", top: 42, bottom: 48, left: cursorLabelX,
                width: "2px", transform: "translateX(-50%)", bgcolor: "#F59E0B",
                pointerEvents: "none", zIndex: 8 }}
            />
          )}
          <Box
            ref={dragLineRef}
            aria-hidden="true"
            sx={{
              display: "none",
              position: "absolute",
              top: 42,
              bottom: 48,
              width: "4px",
              transform: "translateX(-50%)",
              backgroundColor: "#F59E0B",
              pointerEvents: "none",
              zIndex: 11,
            }}
          />
          {showCursor && (dragRef.current !== null || (
            cursorLabelX !== null &&
            (previewSequence ?? currentSequence) !== null &&
            (previewSequence ?? currentSequence)! >= plotPageStart &&
            (previewSequence ?? currentSequence)! < plotPageEnd
          )) && (
            <Box
              ref={cursorHandleRef}
              onPointerDown={handleLabelPointerDown}
              onPointerMove={handleLabelPointerMove}
              onPointerUp={handleLabelPointerUp}
              onPointerCancel={handleLabelPointerCancel}
              onContextMenu={(event) => {
                const sequence = dragRef.current?.sequence ?? previewSequence ?? currentSequence;
                if (sequence === null) return;
                openSampleContextMenu(event, sequence, {
                  x: cursorLabelX ?? event.nativeEvent.offsetX,
                  y: 48,
                });
              }}
              aria-label="Replay cursor. Right-click for actions at this sample."
              title="Drag to move the replay cursor. Right-click for actions at this sample."
              sx={{
                position: "absolute",
                // Keep the handle between the legend and plot in the visible scroll area.
                top: stackedByUnit ? (stackedScrollContainerRef.current?.scrollTop ?? 0) + 22 : 22,
                left: cursorLabelX ?? pendingDragXRef.current ?? 0,
                transform: "translateX(-50%)",
                zIndex: 12,
                px: 1,
                py: 0.25,
                borderRadius: 1,
                bgcolor: "#F59E0B",
                color: "#17202B",
                fontSize: 11,
                fontWeight: 700,
                cursor: dragRef.current ? "grabbing" : "grab",
                userSelect: "none",
                touchAction: "none",
                whiteSpace: "nowrap",
              }}
            >
              {(dragRef.current?.sequence ?? previewSequence ?? currentSequence)?.toLocaleString()}
            </Box>
          )}
          {globalTooltipsEnabled && eventTip && !inspectedSample && (
            <Box
              role="tooltip"
              sx={{
                position: "absolute",
                zIndex: 11,
                pointerEvents: "none",
                width: 300,
                left: Math.max(
                  8,
                  Math.min(
                    eventTip.x - 150,
                    (plotAreaRef.current?.clientWidth ?? 450) - 308,
                  ),
                ),
                top: eventTip.y > 140 ? eventTip.y - 12 : eventTip.y + 16,
                transform: eventTip.y > 140 ? "translateY(-100%)" : "none",
              }}
            >
              <Box
                sx={{
                  border: 1,
                  borderColor: "divider",
                  borderRadius: 1,
                  bgcolor: "background.paper",
                  boxShadow: 4,
                  px: 1.25,
                  py: 1,
                  maxHeight: 220,
                  overflow: "hidden",
                }}
              >
                <Typography variant="caption" sx={{ display: "block", fontWeight: 700 }}>
                  {eventTip.name}
                </Typography>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: "block", mt: 0.25 }}
                >
                  Sample {eventTip.sampleSequence.toLocaleString()}
                </Typography>
                {eventTip.description?.trim() && (
                  <Typography
                    variant="caption"
                    sx={{ display: "block", mt: 0.75, overflowWrap: "anywhere" }}
                  >
                    {eventTip.description.trim()}
                  </Typography>
                )}
              </Box>
            </Box>
          )}
          {displayedSample && (
            <Box
              sx={{
                position: "absolute",
                zIndex: 10,
                pointerEvents: "none",
                left: Math.max(
                  8,
                  Math.min(
                    displayedSample.x + 14,
                    (plotAreaRef.current?.clientWidth ?? 450) -
                      (CHART_TOOLTIP_WIDTH + 16),
                  ),
                ),
                top: Math.max(8, Math.min(displayedSample.y + 14, (plotAreaRef.current?.clientHeight ?? 400) - 180)),
                width: CHART_TOOLTIP_WIDTH,
                maxWidth: "min(92%, 420px)",
                maxHeight: "70%",
              }}
            >
              <Box
                ref={tooltipPanelRef}
                tabIndex={inspectedSample ? 0 : undefined}
                role={inspectedSample ? "region" : "tooltip"}
                aria-label={inspectedSample ? "Inspect sample values" : undefined}
                onWheel={(event) => event.stopPropagation()}
                onClick={inspectedSample ? (event) => event.stopPropagation() : undefined}
                onMouseDown={inspectedSample ? (event) => event.stopPropagation() : undefined}
                sx={{
                  pointerEvents: inspectedSample ? "auto" : "none",
                  display: "flex",
                  flexDirection: "column",
                  maxHeight: "100%",
                  border: 1,
                  borderColor: "divider",
                  borderRadius: 1,
                  bgcolor: "background.paper",
                  boxShadow: 4,
                  overflow: "hidden",
                }}
              >
                <Box sx={{ flexShrink: 0, p: 1.5, pb: 0.5 }}>
                  <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
                    <Typography variant="caption" sx={{ fontWeight: 700 }}>
                      Sequence {displayedSample.sequence.toLocaleString()}
                    </Typography>
                    {inspectedSample && (
                      <Button size="small" sx={{ minWidth: 0, p: 0.25 }} onClick={() => setInspectedSample(null)} aria-label="Close sample inspection">
                        Close
                      </Button>
                    )}
                  </Box>
                  <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.5 }}>
                    {displayedSample.timestamp}
                  </Typography>
                </Box>
                <Box
                  sx={{
                    flex: 1,
                    minHeight: 0,
                    overflowY: "auto",
                    overscrollBehavior: "contain",
                    scrollbarGutter: "stable",
                    px: 1.5,
                    pb: inspectedSample ? 0 : 1.5,
                  }}
                >
                  {displayedSample.activeStage && (
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ display: "block", mb: 0.5, fontWeight: 600 }}
                    >{domainText("Stage: ")}{displayedSample.activeStage.name}
                      {displayedSample.activeStage.description?.trim()
                        ? ` — ${displayedSample.activeStage.description.trim()}`
                        : ""}
                    </Typography>
                  )}
                  {displayedSample.lastEvent && (
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ display: "block", mb: 1, fontWeight: 600 }}
                    >
                      Last event: {displayedSample.lastEvent.name}
                      {displayedSample.lastEvent.sampleSequence !== displayedSample.sequence
                        ? ` · sample ${displayedSample.lastEvent.sampleSequence.toLocaleString()}`
                        : ""}
                      {displayedSample.lastEvent.description?.trim()
                        ? ` — ${displayedSample.lastEvent.description.trim()}`
                        : ""}
                    </Typography>
                  )}
                  {showAxisRangeWarning && !stackedByUnit && (
                    <Typography
                      variant="caption"
                      sx={{
                        display: "block",
                        mb: 1,
                        color: "warning.main",
                        opacity: 0.85,
                        fontSize: "0.7rem",
                        lineHeight: 1.35,
                      }}
                    >
                      Some series have significantly different value ranges. Consider moving a channel to the other Y-axis.
                    </Typography>
                  )}
                  {displayedSample.values.map((entry) => (
                    <Box
                      key={entry.name}
                      sx={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 2,
                        alignItems: "flex-start",
                      }}
                    >
                      <Box
                        sx={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: 0.75,
                          flex: 1,
                          minWidth: 0,
                        }}
                      >
                        {entry.color && (
                          <Box
                            aria-hidden
                            sx={{
                              width: 8,
                              height: 8,
                              mt: "0.28rem",
                              borderRadius: "50%",
                              bgcolor: entry.color,
                              flexShrink: 0,
                            }}
                          />
                        )}
                        <Typography
                          variant="caption"
                          sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}
                        >
                          {entry.name}
                        </Typography>
                      </Box>
                      <Typography variant="caption" sx={{ fontWeight: 600, flexShrink: 0 }}>
                        {entry.value}
                      </Typography>
                    </Box>
                  ))}
                </Box>
                {inspectedSample && (
                <Box sx={{ flexShrink: 0, p: 1.5, pt: 0.5 }}>
              {onOpenBreakpointDialog && (
                <Button
                  size="small"
                  variant="text"
                  fullWidth
                  sx={{ mt: 0.5 }}
                  onClick={() => {
                    const sample = samples.find((item) => item.sequence === inspectedSample.sequence);
                    const plotted = channels.filter((channel) =>
                      selectedChannelIds.includes(channel.channelId));
                    const firstNumeric = plotted.find((channel) =>
                      sample && numericPlotValue(sample, channel.channelId) !== null);
                    const numericValue = firstNumeric && sample
                      ? numericPlotValue(sample, firstNumeric.channelId)
                      : null;
                    onOpenBreakpointDialog({
                      channelId: firstNumeric?.channelId,
                      operator: "GreaterThan",
                      threshold: numericValue ?? undefined,
                      caption: `Sample ${inspectedSample.sequence.toLocaleString()} · ${inspectedSample.timestamp}`,
                    });
                  }}
                >
                  Add breakpoint at this sample…
                </Button>
              )}
              {onQuickBookmarkSample && (
                <Button
                  size="small"
                  variant="outlined"
                  fullWidth
                  sx={{ mt: 1 }}
                  onClick={() => {
                    const sample = samples.find((item) => item.sequence === inspectedSample.sequence);
                    onQuickBookmarkSample({
                      sequence: inspectedSample.sequence,
                      timestampNanoseconds: sample?.timestampNanoseconds,
                    });
                    setInspectedSample(null);
                  }}
                >
                  Bookmark this sample
                </Button>
              )}
                <Button
                  size="small"
                  variant="outlined"
                  fullWidth
                  sx={{ mt: 1.5 }}
                  onClick={() => {
                    const sequence = inspectedSample.sequence;
                    setInspectedSample(null);
                    manualPageRef.current = false;
                    onSeekRef.current(sequence);
                  }}
                >
                  Move Replay Cursor Here
                </Button>
                </Box>
                )}
              </Box>
            </Box>
          )}
          </Box>
          </>
        ) : sampleCount > 0 ? (
          <Box
            sx={{
              height: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              px: 3,
              textAlign: "center",
            }}
          >
            <Box>
              <Typography color="text.secondary" sx={{ fontWeight: 600, mb: 0.75 }}>
                {selectedChannelIds.length === 0
                  ? "No channels on chart"
                  : "No plottable series on this page"}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {selectedChannelIds.length === 0
                  ? "Turn on channels in the Inspector to plot series. Replay position and the timeline below still follow playback."
                  : "Selected channels have no numeric values on this page. Try another page or channel."}
              </Typography>
            </Box>
          </Box>
        ) : (
          <Box
            sx={{
              height: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Typography color="text.secondary">
              No samples available for visualization.
            </Typography>
          </Box>
        )}
        {hasStateChannels && plotSamples.length > 0 && (
          <StateTransitionTimeline
            channels={channels}
            selectedChannelIds={selectedChannelIds}
            samples={plotSamples}
            samplingGaps={samplingGaps}
            pageStart={plotPageStart}
            pageEnd={plotPageEnd}
            currentSequence={currentSequence}
            plotFrame={plotFrame}
            tooltipsEnabled={globalTooltipsEnabled}
            onSeek={(sequence) => {
              manualPageRef.current = false;
              onSeekRef.current(sequence);
            }}
          />
        )}
      </Box>

      {sampleCount > 0 && (
        <BreakpointHitTimeline
          sessionId={sessionId}
          pageStart={plotSamples.length > 0 ? plotPageStart : pageStart}
          pageEnd={plotSamples.length > 0 ? plotPageEnd : pageEnd}
          sampleCount={sampleCount}
          currentSequence={currentSequence}
          breakpoints={breakpoints}
          compositeBreakpoints={compositeBreakpoints}
          channels={channels}
          refreshKey={breakpointHitsRefreshKey}
          plotFrame={plotFrame}
          plotAnchorRef={plotAreaRef}
          tooltipsEnabled={globalTooltipsEnabled}
          onHitClick={handleBreakpointTimelineHit}
        />
      )}

      {sampleCount > 0 && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 0.5,
            px: 0.5,
            py: 0.25,
            flexShrink: 0,
            borderTop: 1,
            borderColor: "divider",
          }}
        >
          <Typography variant="caption" color="text.secondary" noWrap>
            Samples {((plotSamples.length > 0 ? plotPageStart : pageStart) + 1).toLocaleString()}–{(plotSamples.length > 0 ? plotPageEnd : pageEnd).toLocaleString()} of {sampleCount.toLocaleString()}
            {pageCount > 1 ? ` · Page ${Math.floor(((plotSamples.length > 0 ? plotPageStart : pageStart) - rangeStart) / PAGE_SIZE) + 1} of ${pageCount}` : ""}
            {visibleInvestigationBookmarkCount > 0
              ? ` · ${visibleInvestigationBookmarkCount} bookmark${visibleInvestigationBookmarkCount === 1 ? "" : "s"} (dashed violet — click to seek)`
              : ""}
            {" · Click seek · Box zoom X+Y · Shift+pan · Wheel X+Y · Shift+wheel X · Alt+wheel Y · Dbl-click fit page"}
          </Typography>
          {pageCount > 1 && (
            <ButtonGroup size="small" variant="outlined" aria-label="Chart page navigation" sx={{ flexShrink: 0 }}>
              <Button
                disabled={(slidingWindow && playbackState === "playing") || pageStart <= rangeStart}
                title={slidingWindow && playbackState === "playing" ? "Page buttons are available when the sliding window is off" : "Previous page"}
                onClick={() => navigateToPage(-1)}
              >
                Previous
              </Button>
              <Button
                disabled={(slidingWindow && playbackState === "playing") || pageStart >= maxPageStart}
                title={slidingWindow && playbackState === "playing" ? "Page buttons are available when the sliding window is off" : "Next page"}
                onClick={() => navigateToPage(1)}
              >
                Next
              </Button>
            </ButtonGroup>
          )}
        </Box>
      )}

      <Menu
        open={chartMenu !== null}
        onClose={() => setChartMenu(null)}
        anchorReference="anchorPosition"
        anchorPosition={chartMenu ? { top: chartMenu.clientY, left: chartMenu.clientX } : undefined}
        slotProps={{ list: { 'aria-label': 'Chart sample actions' } }}
      >
        <MenuItem disabled>
          <ListItemText primary={`Sample ${chartMenu?.sequence.toLocaleString() ?? ''}`} secondary={chartMenu?.timestamp ?? ''} />
        </MenuItem>
        <Divider />
        <MenuItem onClick={() => {
          if (chartMenu) {
            manualPageRef.current = false;
            onSeekRef.current(chartMenu.sequence);
          }
          setChartMenu(null);
        }}>Move replay cursor here</MenuItem>
        <MenuItem onClick={inspectMenuSample}>Inspect sample values</MenuItem>
        {chartMenu && onQuickBookmarkSample && (
          <MenuItem
            onClick={() => {
              const sample = samples.find((item) => item.sequence === chartMenu.sequence);
              onQuickBookmarkSample({
                sequence: chartMenu.sequence,
                timestampNanoseconds: sample?.timestampNanoseconds,
              });
              setChartMenu(null);
            }}
          >
            Bookmark this sample
          </MenuItem>
        )}
        <Divider />
        <MenuItem onClick={() => {
          if (chartMenu) void navigator.clipboard.writeText(String(chartMenu.sequence));
          setChartMenu(null);
        }}>Copy sequence number</MenuItem>
        <MenuItem onClick={() => {
          if (chartMenu) void navigator.clipboard.writeText(chartMenu.timestamp);
          setChartMenu(null);
        }}>Copy timestamp</MenuItem>
      </Menu>
    </Box>
  );
}
