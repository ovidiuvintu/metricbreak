import type { TimelineEntry } from "./recordingTimelineTypes";

export type ChartTimelineEntry = Pick<
  TimelineEntry,
  "sampleSequence" | "name" | "description"
>;

export const TIMELINE_EVENTS_SERIES_ID = "__timeline_events__";

export function resolveActiveStage(
  stages: ChartTimelineEntry[],
  sampleSequence: number,
): ChartTimelineEntry | null {
  if (stages.length === 0) {
    return null;
  }

  let active: ChartTimelineEntry | null = null;
  for (const stage of stages) {
    if (stage.sampleSequence <= sampleSequence) {
      if (
        !active ||
        stage.sampleSequence >= active.sampleSequence
      ) {
        active = stage;
      }
    }
  }

  return active;
}

export function resolveStageRange(
  stages: ChartTimelineEntry[],
  sampleSequence: number | null,
  sampleCount: number,
): { stage: ChartTimelineEntry; start: number; end: number } | null {
  if (sampleSequence === null || sampleSequence < 0 || sampleSequence >= sampleCount) return null;
  const stage = resolveActiveStage(stages, sampleSequence);
  if (!stage) return null;

  const start = Math.max(0, stage.sampleSequence);
  let end = sampleCount;
  for (const candidate of stages) {
    if (candidate.sampleSequence > stage.sampleSequence && candidate.sampleSequence < end) {
      end = candidate.sampleSequence;
    }
  }
  return { stage, start, end };
}

export function timelineEventsOnPage(
  events: ChartTimelineEntry[],
  pageStart: number,
  pageEnd: number,
): ChartTimelineEntry[] {
  return events.filter(
    (event) =>
      event.sampleSequence >= pageStart && event.sampleSequence < pageEnd,
  );
}

/** Place event dots inside the telemetry extent; annotations must not
 * introduce artificial measurement extrema in ECharts' automatic scale.
 * The caller supplies the visible range instead when an axis is manually
 * zoomed or has the all-zero display fallback. */
export function timelineEventMarkerY(dataMin: number, dataMax: number): number {
  if (!Number.isFinite(dataMin) || !Number.isFinite(dataMax) || dataMax < dataMin) return 0;
  if (dataMin === dataMax) return dataMin;
  const span = dataMax - dataMin;
  const marker = Number.isFinite(span) ? dataMin + span * 0.08 : dataMin * 0.92 + dataMax * 0.08;
  return Math.max(dataMin, Math.min(dataMax, marker));
}

export type TimelineEventScatterPoint = {
  value: [number, number];
  eventName: string;
  eventDescription: string | null;
};

export function buildTimelineEventScatterSeries(options: {
  events: ChartTimelineEntry[];
  markerY: number;
  yAxisIndex: 0 | 1;
  darkMode: boolean;
  selectedSequence?: number | null;
  }): Record<string, unknown> | null {
    const { events, markerY, yAxisIndex, darkMode, selectedSequence = null } = options;
  if (events.length === 0) return null;

  const dotColor = darkMode ? "#2DD4BF" : "#0D9488";
  const borderColor = darkMode ? "#5EEAD4" : "#115E59";

  const data: TimelineEventScatterPoint[] = events.map((event) => ({
    value: [event.sampleSequence, markerY],
    sampleSequence: event.sampleSequence,
    eventName: event.name,
    eventDescription: event.description,
  }));

  return {
    id: TIMELINE_EVENTS_SERIES_ID,
    name: TIMELINE_EVENTS_SERIES_ID,
    type: "scatter" as const,
    yAxisIndex,
    xAxisIndex: 0,
    data,
    symbol: "circle",
    symbolSize: (value: [number, number]) => value[0] === selectedSequence ? 14 : 9,
    itemStyle: (params: { dataIndex: number }) => {
      const event = events[params.dataIndex];
      const selected = event?.sampleSequence === selectedSequence;
      return {
        color: selected ? "#F59E0B" : dotColor,
        borderColor: selected ? "#B45309" : borderColor,
        borderWidth: selected ? 3 : 1,
      };
    },
    emphasis: {
      scale: 1.45,
      itemStyle: {
        borderWidth: 2,
      },
    },
    cursor: "pointer",
    z: 8,
    legendHoverLink: false,
    tooltip: {
      show: false,
    },
  };
}

/** Pointer must enter this radius before an event tooltip appears. */
export const TIMELINE_EVENT_HIT_ENTER_PX = 18;

/** Retain a shown event within this larger radius when no marker can be acquired. */
export const TIMELINE_EVENT_HIT_EXIT_PX = 36;

export type TimelineEventHitCandidate = {
  key: string;
  name: string;
  description: string | null;
  sampleSequence: number;
  x: number;
  y: number;
  distance: number;
};

export type TimelineEventHit = Omit<TimelineEventHitCandidate, "distance">;

/**
 * Prefer the closest marker within the enter radius. Use the larger exit
 * radius only as a fallback, so closely spaced events remain individually
 * hoverable without flickering when the pointer moves away from a marker.
 */
export function pickTimelineEventHit(
  candidates: TimelineEventHitCandidate[],
  latchedKey: string | null,
  enterPx = TIMELINE_EVENT_HIT_ENTER_PX,
  exitPx = TIMELINE_EVENT_HIT_EXIT_PX,
): TimelineEventHit | null {
  let nearest: TimelineEventHitCandidate | null = null;
  let latched: TimelineEventHitCandidate | null = null;
  for (const candidate of candidates) {
    if (candidate.key === latchedKey) latched = candidate;
    // On an exact tie keep the current marker rather than switching back and forth.
    if (!nearest || candidate.distance < nearest.distance ||
        (candidate.distance === nearest.distance && candidate.key === latchedKey)) {
      nearest = candidate;
    }
  }

  if (nearest && nearest.distance <= enterPx) return toTimelineEventHit(nearest);
  if (latched && latched.distance <= exitPx) return toTimelineEventHit(latched);
  return null;
}

function toTimelineEventHit(
  candidate: TimelineEventHitCandidate,
): TimelineEventHit {
  return {
    key: candidate.key,
    name: candidate.name,
    description: candidate.description,
    sampleSequence: candidate.sampleSequence,
    x: candidate.x,
    y: candidate.y,
  };
}
