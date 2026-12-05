import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useRef, useState } from "react";
import { Box, Button, List, ListItemButton, ListItemText, Stack, Tab, Tabs, Typography, } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { eventsInStage, timelineEntryAt, timelineEntryKey, timelineIsEmpty, } from "./recordingTimelineTypes";
function scrollRowToCenter(container, row) {
    const containerRect = container.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const delta = rowRect.top -
        containerRect.top +
        rowRect.height / 2 -
        container.clientHeight / 2;
    container.scrollTop = Math.max(0, container.scrollTop + delta);
}
export function RecordingTimelinePanel({ timeline, loading = false, currentSequence = null, onSeek, }) {
    const [tab, setTab] = useState("events");
    const [stageFilterKey, setStageFilterKey] = useState(null);
    const [stageFocus, setStageFocus] = useState(null);
    const listRef = useRef(null);
    const focusedStageKey = stageFocus?.sequence === currentSequence ? stageFocus.key : null;
    const stages = timeline?.stages ?? [];
    const events = timeline?.events ?? [];
    const currentEvent = timelineEntryAt(events, currentSequence);
    const currentStage = timelineEntryAt(stages, currentSequence);
    const filteredStage = stages.find((stage) => timelineEntryKey(stage) === stageFilterKey) ?? null;
    const visibleEvents = filteredStage ? eventsInStage(events, stages, filteredStage) : events;
    const scrollKey = tab === "stages"
        ? (focusedStageKey ?? (currentStage ? timelineEntryKey(currentStage) : null))
        : currentEvent && visibleEvents.some((event) => timelineEntryKey(event) === timelineEntryKey(currentEvent))
            ? timelineEntryKey(currentEvent)
            : null;
    useEffect(() => {
        const container = listRef.current;
        if (!container || !scrollKey)
            return;
        const frame = requestAnimationFrame(() => {
            const row = container.querySelector(`[data-timeline-key="${CSS.escape(scrollKey)}"]`);
            if (row)
                scrollRowToCenter(container, row);
        });
        return () => cancelAnimationFrame(frame);
    }, [scrollKey, tab, stageFilterKey]);
    if (loading) {
        return (_jsx(Typography, { variant: "body2", color: "text.secondary", children: "Loading timeline\u2026" }));
    }
    if (timelineIsEmpty(timeline)) {
        return (_jsx(Typography, { variant: "body2", color: "text.secondary", children: "No events or stages were imported with this recording." }));
    }
    const openStage = (stage) => {
        setStageFocus({ sequence: currentSequence, key: timelineEntryKey(stage) });
        setTab("stages");
    };
    const openEventsInStage = (stage) => {
        setStageFilterKey(timelineEntryKey(stage));
        setTab("events");
    };
    const items = tab === "events" ? visibleEvents : stages;
    return (_jsxs(Stack, { spacing: 1, sx: { flex: 1, minHeight: 0, overflow: "hidden" }, children: [_jsxs(Tabs, { value: tab, onChange: (_, value) => setTab(value), variant: "fullWidth", sx: { flexShrink: 0 }, children: [_jsx(Tab, { value: "events", label: `Events (${events.length})` }), _jsx(Tab, { value: "stages", label: `Stages (${stages.length})` })] }), tab === "events" && filteredStage && (_jsxs(Stack, { direction: "row", spacing: 1, sx: { alignItems: "center", flexShrink: 0, px: 0.5 }, children: [_jsxs(Typography, { variant: "caption", color: "text.secondary", sx: { flex: 1 }, children: [visibleEvents.length === 1 ? "1 event" : `${visibleEvents.length} events`, " in ", filteredStage.name] }), _jsx(Button, { size: "small", onClick: () => setStageFilterKey(null), children: "Show all" })] })), _jsxs(List, { ref: listRef, dense: true, disablePadding: true, sx: {
                    flex: 1,
                    minHeight: 0,
                    overflowY: "auto",
                    overscrollBehavior: "contain",
                }, children: [items.length === 0 && (_jsx(Typography, { variant: "body2", color: "text.secondary", sx: { px: 1, py: 1 }, children: filteredStage ? `No events in ${filteredStage.name}.` : "Nothing in this list." })), items.map((item) => {
                        const key = timelineEntryKey(item);
                        const stage = tab === "events" ? timelineEntryAt(stages, item.sampleSequence) : null;
                        const stageEvents = tab === "stages" ? eventsInStage(events, stages, item) : [];
                        const isCurrentStage = tab === "stages" && currentStage != null && key === timelineEntryKey(currentStage);
                        const selected = tab === "events" ? key === scrollKey : isCurrentStage;
                        return (_jsx(ListItemButton, { "data-timeline-key": key, selected: selected, onClick: () => onSeek(item.sampleSequence), sx: {
                                borderLeft: 3,
                                borderColor: "transparent",
                                "&.Mui-selected": {
                                    borderColor: "primary.main",
                                    bgcolor: (theme) => alpha(theme.palette.primary.main, theme.palette.mode === "dark" ? 0.32 : 0.16),
                                    "&:hover": {
                                        bgcolor: (theme) => alpha(theme.palette.primary.main, theme.palette.mode === "dark" ? 0.42 : 0.22),
                                    },
                                    "& .MuiListItemText-primary": {
                                        fontWeight: 700,
                                    },
                                },
                            }, children: _jsx(ListItemText, { primary: selected ? (_jsxs(Box, { component: "span", sx: { display: "inline-flex", alignItems: "center", gap: 0.75 }, children: [item.name, _jsx(Typography, { component: "span", variant: "caption", color: "primary.main", sx: { fontWeight: 700 }, children: "Current" })] })) : item.name, secondary: _jsx(TimelineSecondary, { item: item, stage: stage, eventCount: tab === "stages" ? stageEvents.length : null, onOpenStage: stage ? () => openStage(stage) : undefined, onOpenEvents: tab === "stages" ? () => openEventsInStage(item) : undefined }) }) }, key));
                    })] })] }));
}
function TimelineSecondary({ item, stage, eventCount, onOpenStage, onOpenEvents, }) {
    const eventLabel = eventCount === 1 ? "1 event" : `${eventCount ?? 0} events`;
    return (_jsxs(_Fragment, { children: [`Sample ${item.sampleSequence.toLocaleString()}`, onOpenStage && stage && (_jsxs(_Fragment, { children: [" · ", _jsx(Box, { component: "span", role: "link", tabIndex: 0, onClick: (event) => {
                            event.stopPropagation();
                            onOpenStage();
                        }, onKeyDown: (event) => {
                            if (event.key !== "Enter" && event.key !== " ")
                                return;
                            event.preventDefault();
                            event.stopPropagation();
                            onOpenStage();
                        }, sx: { color: "primary.main", cursor: "pointer", textDecoration: "underline" }, children: stage.name })] })), onOpenEvents && (_jsxs(_Fragment, { children: [" · ", _jsx(Box, { component: "span", role: "link", tabIndex: 0, onClick: (event) => {
                            event.stopPropagation();
                            onOpenEvents();
                        }, onKeyDown: (event) => {
                            if (event.key !== "Enter" && event.key !== " ")
                                return;
                            event.preventDefault();
                            event.stopPropagation();
                            onOpenEvents();
                        }, sx: { color: "primary.main", cursor: "pointer", textDecoration: "underline" }, children: eventLabel })] })), item.description ? ` · ${item.description}` : ""] }));
}
