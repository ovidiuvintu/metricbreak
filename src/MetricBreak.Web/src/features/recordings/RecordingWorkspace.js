import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import { useRef, useState } from "react";
import { Box, Divider, IconButton, Paper, Tooltip, Typography, } from "@mui/material";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
export function RecordingWorkspace({ toolbar, chart, channels, replayControls, currentValues, details, }) {
    const [channelsCollapsed, setChannelsCollapsed] = useState(false);
    const [valuesCollapsed, setValuesCollapsed] = useState(true);
    const DEFAULT_INSPECTOR_WIDTH = 280;
    const MIN_INSPECTOR_WIDTH = 280;
    const MIN_CHART_WIDTH = 400;
    const SPLITTER_WIDTH = 8;
    const workspaceRef = useRef(null);
    const dragPointerIdRef = useRef(null);
    const [inspectorWidth, setInspectorWidth] = useState(DEFAULT_INSPECTOR_WIDTH);
    const [isDragging, setIsDragging] = useState(false);
    const resizeInspector = (clientX) => {
        const bounds = workspaceRef.current?.getBoundingClientRect();
        if (!bounds)
            return;
        const available = bounds.width - SPLITTER_WIDTH;
        // On narrow viewports, keep both panes usable without exceeding the container.
        const maximum = Math.max(0, available - MIN_CHART_WIDTH);
        const minimum = Math.min(MIN_INSPECTOR_WIDTH, maximum);
        const requested = bounds.right - clientX;
        setInspectorWidth(Math.max(minimum, Math.min(maximum, requested)));
    };
    const handleSplitterPointerDown = (event) => {
        if (event.button !== 0 || channelsCollapsed)
            return;
        event.preventDefault();
        dragPointerIdRef.current = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        setIsDragging(true);
    };
    const handleSplitterPointerMove = (event) => {
        if (dragPointerIdRef.current !== event.pointerId)
            return;
        resizeInspector(event.clientX);
    };
    const stopDragging = (event) => {
        if (dragPointerIdRef.current !== event.pointerId)
            return;
        dragPointerIdRef.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
        setIsDragging(false);
    };
    const handleSplitterKeyDown = (event) => {
        if (channelsCollapsed)
            return;
        const step = event.shiftKey ? 50 : 10;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            const bounds = workspaceRef.current?.getBoundingClientRect();
            if (!bounds)
                return;
            const maximum = Math.max(0, bounds.width - SPLITTER_WIDTH - MIN_CHART_WIDTH);
            const minimum = Math.min(MIN_INSPECTOR_WIDTH, maximum);
            const delta = event.key === "ArrowLeft" ? step : -step;
            setInspectorWidth((width) => Math.max(minimum, Math.min(maximum, width + delta)));
        }
        else if (event.key === "Home") {
            event.preventDefault();
            setInspectorWidth(DEFAULT_INSPECTOR_WIDTH);
        }
    };
    return (_jsxs(Box, { sx: {
            display: "flex",
            flexDirection: "column",
            flex: 1,
            width: "100%",
            height: "100%",
            minHeight: 0,
            minWidth: 0,
            gap: 0.5,
        }, children: [_jsx(Box, { sx: {
                    flexShrink: 0,
                    minHeight: 32,
                    display: "flex",
                    alignItems: "center",
                }, children: toolbar }), _jsxs(Paper, { ref: workspaceRef, variant: "outlined", sx: {
                    display: "flex",
                    flex: 1,
                    minHeight: 0,
                    minWidth: 0,
                    overflow: "hidden",
                    borderRadius: 1,
                }, children: [_jsxs(Box, { sx: {
                            display: "flex",
                            flexDirection: "column",
                            flex: 1,
                            minWidth: 0,
                            minHeight: 0,
                            overflow: "hidden",
                        }, children: [_jsx(Box, { sx: {
                                    flex: 1,
                                    minWidth: 0,
                                    minHeight: 0,
                                    overflow: "hidden",
                                    p: 0.5,
                                }, children: chart }), replayControls && (_jsxs(_Fragment, { children: [_jsx(Divider, {}), _jsx(Box, { sx: {
                                            flexShrink: 0,
                                            px: 1,
                                            py: 0.5,
                                        }, children: replayControls })] })), currentValues && (_jsxs(_Fragment, { children: [_jsx(Divider, {}), _jsxs(Box, { sx: {
                                            flexShrink: 0,
                                            display: "flex",
                                            alignItems: "center",
                                            justifyContent: "space-between",
                                            px: 1,
                                            minHeight: 32,
                                            bgcolor: "background.paper",
                                        }, children: [_jsx(Typography, { variant: "subtitle2", sx: { fontWeight: 600, fontSize: "0.8rem" }, children: "Current Values" }), _jsx(Tooltip, { title: valuesCollapsed
                                                    ? "Expand current values"
                                                    : "Collapse current values", children: _jsx(IconButton, { size: "small", "aria-label": valuesCollapsed
                                                        ? "Expand current values"
                                                        : "Collapse current values", onClick: () => setValuesCollapsed((value) => !value), children: valuesCollapsed ? (_jsx(ExpandLessIcon, { fontSize: "small" })) : (_jsx(ExpandMoreIcon, { fontSize: "small" })) }) })] }), !valuesCollapsed && (_jsx(Box, { sx: {
                                            height: 220,
                                            minHeight: 100,
                                            maxHeight: "60%",
                                            resize: "vertical",
                                            overflow: "auto",
                                            scrollbarGutter: "stable",
                                            overscrollBehavior: "contain",
                                            borderTop: 1,
                                            borderColor: "divider",
                                            p: 1,
                                        }, children: currentValues }))] }))] }), !channelsCollapsed && (_jsx(Box, { role: "separator", "aria-label": "Resize chart and inspector", "aria-orientation": "vertical", tabIndex: 0, onPointerDown: handleSplitterPointerDown, onPointerMove: handleSplitterPointerMove, onPointerUp: stopDragging, onPointerCancel: stopDragging, onLostPointerCapture: () => {
                            dragPointerIdRef.current = null;
                            setIsDragging(false);
                        }, onKeyDown: handleSplitterKeyDown, onDoubleClick: () => setInspectorWidth(DEFAULT_INSPECTOR_WIDTH), sx: {
                            width: SPLITTER_WIDTH,
                            flexShrink: 0,
                            cursor: "col-resize",
                            touchAction: "none",
                            bgcolor: isDragging ? "action.selected" : "background.paper",
                            borderLeft: 1,
                            borderRight: 1,
                            borderColor: "divider",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            "&:hover, &:focus-visible": { bgcolor: "action.hover" },
                            "&::after": {
                                content: '""',
                                height: 40,
                                width: 3,
                                borderRadius: 2,
                                bgcolor: "text.disabled",
                            },
                        } })), _jsxs(Box, { component: "aside", sx: {
                            display: "flex",
                            flexDirection: "column",
                            width: channelsCollapsed ? 48 : inspectorWidth,
                            flexShrink: 0,
                            minWidth: 0,
                            minHeight: 0,
                            overflow: "hidden",
                            borderLeft: channelsCollapsed ? 1 : 0,
                            borderColor: "divider",
                            bgcolor: "background.paper",
                            transition: isDragging ? "none" : undefined,
                        }, children: [_jsxs(Box, { sx: {
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: channelsCollapsed
                                        ? "center"
                                        : "space-between",
                                    px: 0.75,
                                    py: 0.25,
                                    minHeight: 36,
                                    flexShrink: 0,
                                }, children: [!channelsCollapsed && (_jsx(Typography, { variant: "subtitle2", sx: { fontWeight: 600, fontSize: "0.8rem" }, children: "Inspector" })), _jsx(Tooltip, { title: channelsCollapsed
                                            ? "Expand inspector"
                                            : "Collapse inspector", children: _jsx(IconButton, { size: "small", onClick: () => setChannelsCollapsed((value) => !value), "aria-label": channelsCollapsed
                                                ? "Expand inspector"
                                                : "Collapse inspector", children: channelsCollapsed ? (_jsx(ChevronLeftIcon, { fontSize: "small" })) : (_jsx(ChevronRightIcon, { fontSize: "small" })) }) })] }), !channelsCollapsed && (_jsxs(_Fragment, { children: [_jsx(Divider, {}), _jsx(Box, { sx: {
                                            flex: 1,
                                            minHeight: 0,
                                            // The active inspector tab owns vertical scrolling.
                                            overflow: "hidden",
                                            p: 1,
                                        }, children: channels })] }))] })] }), details && (_jsx(Box, { sx: {
                    flexShrink: 0,
                    minHeight: 28,
                }, children: details }))] }));
}
