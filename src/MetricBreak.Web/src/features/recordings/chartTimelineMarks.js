export const TIMELINE_EVENTS_SERIES_ID = "__timeline_events__";
export function resolveActiveStage(stages, sampleSequence) {
    if (stages.length === 0) {
        return null;
    }
    let active = null;
    for (const stage of stages) {
        if (stage.sampleSequence <= sampleSequence) {
            if (!active ||
                stage.sampleSequence >= active.sampleSequence) {
                active = stage;
            }
        }
    }
    return active;
}
export function timelineEventsOnPage(events, pageStart, pageEnd) {
    return events.filter((event) => event.sampleSequence >= pageStart && event.sampleSequence < pageEnd);
}
/** Places event dots slightly above the bottom of the visible value range. */
export function timelineEventMarkerY(dataMin, dataMax) {
    if (!Number.isFinite(dataMin) || !Number.isFinite(dataMax))
        return 0;
    const span = Math.max(dataMax - dataMin, Math.abs(dataMax) * 0.02, Math.abs(dataMin) * 0.02, 1e-9);
    return dataMin + span * 0.08;
}
export function buildTimelineEventScatterSeries(options) {
    const { events, markerY, yAxisIndex, darkMode } = options;
    if (events.length === 0)
        return null;
    const dotColor = darkMode ? "#2DD4BF" : "#0D9488";
    const borderColor = darkMode ? "#5EEAD4" : "#115E59";
    const data = events.map((event) => ({
        value: [event.sampleSequence, markerY],
        eventName: event.name,
        eventDescription: event.description,
    }));
    return {
        id: TIMELINE_EVENTS_SERIES_ID,
        name: TIMELINE_EVENTS_SERIES_ID,
        type: "scatter",
        yAxisIndex,
        xAxisIndex: 0,
        data,
        symbol: "circle",
        symbolSize: 9,
        itemStyle: {
            color: dotColor,
            borderColor,
            borderWidth: 1,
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
/** A shown event tooltip stays until the pointer leaves this larger radius. */
export const TIMELINE_EVENT_HIT_EXIT_PX = 36;
/**
 * Keeps the current event while the pointer stays inside the exit radius,
 * so a tooltip does not flicker between a marker and a nearby series line.
 */
export function pickTimelineEventHit(candidates, latchedKey, enterPx = TIMELINE_EVENT_HIT_ENTER_PX, exitPx = TIMELINE_EVENT_HIT_EXIT_PX) {
    if (latchedKey) {
        const latched = candidates.find((candidate) => candidate.key === latchedKey);
        if (latched && latched.distance <= exitPx) {
            return toTimelineEventHit(latched);
        }
    }
    let nearest = null;
    for (const candidate of candidates) {
        if (!nearest || candidate.distance < nearest.distance) {
            nearest = candidate;
        }
    }
    if (!nearest || nearest.distance > enterPx)
        return null;
    return toTimelineEventHit(nearest);
}
function toTimelineEventHit(candidate) {
    return {
        key: candidate.key,
        name: candidate.name,
        description: candidate.description,
        sampleSequence: candidate.sampleSequence,
        x: candidate.x,
        y: candidate.y,
    };
}
