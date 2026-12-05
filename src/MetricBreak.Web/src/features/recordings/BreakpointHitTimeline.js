import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Box, LinearProgress, Tooltip, Typography } from "@mui/material";
import { breakpointApi, isRecordingGap, } from "./breakpointApi";
const HIT_COLORS = [
    "#FF6B8A",
    "#4EA8FF",
    "#49D6C5",
    "#E5C95C",
    "#C792EA",
    "#F97316",
    "#78D47C",
    "#94A3B8",
];
function colorForBreakpoint(colorIndex) {
    return HIT_COLORS[colorIndex % HIT_COLORS.length];
}
/** Hits closer than this share one tick, so a long run does not paint a bar on the axis. */
const MERGE_GAP_PERCENT = 0.4;
const TICK_TRACK_HEIGHT = 8;
function buildAxisHitMarks(hits, percentFor, colorIndexById, breakpointLabels) {
    const byBreakpoint = new Map();
    for (const hit of hits) {
        if (percentFor(hit.sampleSequence) == null)
            continue;
        const group = byBreakpoint.get(hit.breakpointId) ?? [];
        group.push(hit);
        byBreakpoint.set(hit.breakpointId, group);
    }
    const marks = [];
    for (const [breakpointId, group] of byBreakpoint) {
        group.sort((a, b) => a.sampleSequence - b.sampleSequence);
        let run = null;
        const flush = () => {
            if (!run)
                return;
            marks.push(run);
            run = null;
        };
        for (const hit of group) {
            const percent = percentFor(hit.sampleSequence);
            if (percent == null)
                continue;
            if (!run || percent - run.endPercent > MERGE_GAP_PERCENT) {
                flush();
                run = {
                    key: `${breakpointId}-${hit.sampleSequence}`,
                    breakpointId,
                    colorIndex: colorIndexById.get(breakpointId) ?? 0,
                    label: breakpointLabels.get(breakpointId) ?? breakpointId,
                    startPercent: percent,
                    endPercent: percent,
                    seekSequence: hit.sampleSequence,
                    firstSequence: hit.sampleSequence,
                    lastSequence: hit.sampleSequence,
                    sampleCount: 1,
                };
                continue;
            }
            run.endPercent = percent;
            run.lastSequence = hit.sampleSequence;
            run.sampleCount += 1;
        }
        flush();
    }
    return marks;
}
export function BreakpointHitTimeline({ sessionId, pageStart, pageEnd, sampleCount, currentSequence, breakpoints, compositeBreakpoints, channels, refreshKey = 0, plotFrame = null, plotAnchorRef, onHitClick, }) {
    const [hits, setHits] = useState([]);
    const [truncated, setTruncated] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const channelNames = useMemo(() => new Map(channels.map((channel) => [channel.channelId, channel.name])), [channels]);
    const enabledBreakpoints = useMemo(() => [
        ...breakpoints.filter((item) => item.isEnabled),
        ...compositeBreakpoints.filter((item) => item.isEnabled),
    ], [breakpoints, compositeBreakpoints]);
    const breakpointLabels = useMemo(() => {
        const map = new Map();
        for (const bp of breakpoints) {
            if (bp.operator === "TimelineEvent" || bp.operator === "TimelineStage") {
                const kind = bp.operator === "TimelineStage" ? "Stage" : "Event";
                map.set(bp.breakpointId, `${kind} · ${bp.value?.trim() || "Any"}`);
                continue;
            }
            if (bp.operator === "MissingLongerThan") {
                const scope = isRecordingGap(bp.channelId)
                    ? "Recording"
                    : (channelNames.get(bp.channelId) ?? bp.channelId);
                map.set(bp.breakpointId, `${scope} missing > ${bp.threshold}s`);
                continue;
            }
            const name = channelNames.get(bp.channelId) ?? bp.channelId;
            map.set(bp.breakpointId, `${name} ${bp.operator}`);
        }
        for (const bp of compositeBreakpoints) {
            map.set(bp.breakpointId, `Composite (${bp.logicalOperator})`);
        }
        return map;
    }, [breakpoints, compositeBreakpoints, channelNames]);
    const colorIndexById = useMemo(() => {
        const map = new Map();
        enabledBreakpoints.forEach((bp, index) => {
            map.set(bp.breakpointId, index);
        });
        return map;
    }, [enabledBreakpoints]);
    useEffect(() => {
        if (enabledBreakpoints.length === 0) {
            setHits([]);
            setTruncated(false);
            setError(null);
            return;
        }
        let cancelled = false;
        setLoading(true);
        setError(null);
        void (async () => {
            try {
                const response = await breakpointApi.listHits(sessionId, pageStart, pageEnd);
                if (cancelled)
                    return;
                setHits(response.hits);
                setTruncated(response.truncated);
            }
            catch (err) {
                if (!cancelled) {
                    setHits([]);
                    setTruncated(false);
                    setError(err instanceof Error ? err.message : "Unable to load breakpoint hits.");
                }
            }
            finally {
                if (!cancelled)
                    setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [sessionId, pageStart, pageEnd, enabledBreakpoints.length, refreshKey]);
    if (enabledBreakpoints.length === 0) {
        return null;
    }
    const domainMin = plotFrame?.min ?? pageStart;
    const domainMax = plotFrame?.max ?? Math.max(pageStart + 1, pageEnd - 1);
    const span = Math.max(0.001, domainMax - domainMin);
    const percentFor = (sequence) => {
        const percent = ((sequence - domainMin) / span) * 100;
        if (percent < -0.5 || percent > 100.5)
            return null;
        return Math.max(0, Math.min(100, percent));
    };
    const cursorPercent = currentSequence == null ? null : percentFor(currentSequence);
    const visibleHits = hits.filter((hit) => percentFor(hit.sampleSequence) != null);
    const axisMarks = buildAxisHitMarks(hits, percentFor, colorIndexById, breakpointLabels);
    const anchor = plotAnchorRef?.current ?? null;
    const marks = (_jsxs(Box, { role: "list", "aria-label": "Breakpoint hit timeline", sx: {
            position: "absolute",
            left: plotFrame ? `${plotFrame.left}px` : 0,
            width: plotFrame ? `${plotFrame.width}px` : "100%",
            // Sit on the axis and rise into the plot. Centering a tall bar on the
            // axis painted a thick line across the bottom of the chart.
            top: plotFrame ? `${plotFrame.axisTop - TICK_TRACK_HEIGHT}px` : undefined,
            height: TICK_TRACK_HEIGHT,
            zIndex: 8,
            pointerEvents: "none",
        }, children: [cursorPercent != null && (_jsx(Box, { "aria-hidden": true, sx: {
                    position: "absolute",
                    top: 0,
                    bottom: 0,
                    left: `${cursorPercent}%`,
                    width: "2px",
                    transform: "translateX(-50%)",
                    bgcolor: "warning.main",
                    pointerEvents: "none",
                    zIndex: 2,
                } })), axisMarks.map((mark) => {
                const rangeLabel = mark.firstSequence === mark.lastSequence
                    ? `#${mark.firstSequence.toLocaleString()}`
                    : `#${mark.firstSequence.toLocaleString()}–${mark.lastSequence.toLocaleString()} (${mark.sampleCount.toLocaleString()} hits)`;
                return (_jsx(Tooltip, { title: `${mark.label} · ${rangeLabel} (click to seek)`, children: _jsx(Box, { component: "button", type: "button", role: "listitem", "aria-label": `${mark.label} at sample ${mark.seekSequence}`, onPointerDown: (event) => event.stopPropagation(), onClick: () => onHitClick(mark.seekSequence, mark.breakpointId), sx: {
                            position: "absolute",
                            top: 0,
                            bottom: 0,
                            left: `${mark.startPercent}%`,
                            width: 2,
                            transform: "translateX(-50%)",
                            border: 0,
                            p: 0,
                            cursor: "pointer",
                            pointerEvents: "auto",
                            bgcolor: colorForBreakpoint(mark.colorIndex),
                            opacity: 0.95,
                            zIndex: 1,
                            "&:hover": { opacity: 1 },
                        } }) }, mark.key));
            })] }));
    return (_jsxs(Box, { sx: { flexShrink: 0, pb: 0.25 }, children: [loading && _jsx(LinearProgress, { sx: { height: 2 } }), error && (_jsx(Typography, { variant: "caption", color: "error", sx: { px: 0.5 }, children: error })), plotFrame && anchor ? createPortal(marks, anchor) : null, _jsxs(Box, { sx: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.75, mt: 0.25, px: 0.5 }, children: [_jsx(Typography, { variant: "caption", color: "text.secondary", children: loading
                            ? "Scanning breakpoint hits…"
                            : !error && visibleHits.length === 0
                                ? hits.length === 0
                                    ? `No hits on samples ${(pageStart + 1).toLocaleString()}–${pageEnd.toLocaleString()}`
                                    : "No hits in the current zoom"
                                : `Breakpoint hits on this page${truncated ? " (truncated)" : ""}` }), enabledBreakpoints.slice(0, 6).map((bp) => {
                        const colorIndex = colorIndexById.get(bp.breakpointId) ?? 0;
                        return (_jsxs(Box, { sx: { display: "flex", alignItems: "center", gap: 0.35 }, children: [_jsx(Box, { sx: {
                                        width: 8,
                                        height: 8,
                                        borderRadius: 0.5,
                                        bgcolor: colorForBreakpoint(colorIndex),
                                    } }), _jsx(Typography, { variant: "caption", color: "text.secondary", noWrap: true, sx: { maxWidth: 140 }, children: breakpointLabels.get(bp.breakpointId) ?? bp.breakpointId })] }, bp.breakpointId));
                    }), sampleCount > 0 && (_jsx(Typography, { variant: "caption", color: "text.disabled", sx: { ml: "auto" }, children: "Amber line = replay cursor" }))] })] }));
}
