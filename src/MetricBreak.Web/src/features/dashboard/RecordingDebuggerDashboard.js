import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from "react";
import { Box, Button, Card, CardContent, Chip, LinearProgress, Stack, Typography, } from "@mui/material";
import PlayArrowOutlinedIcon from "@mui/icons-material/PlayArrowOutlined";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { recordingApi } from "../recordings/recordingApi";
import { investigationApi } from "../investigations/investigationApi";
import { loadInvestigationSelection } from "../investigations/investigationSelectionStorage";
import { formatBookmarkTime } from "../investigations/formatBookmarkTime";
import { formatRecordingDuration } from "./formatDuration";
import { InvestigationsResumeList } from "../investigations/InvestigationsResumeList";
function executionLabel(state) {
    switch (state.toLowerCase()) {
        case "playing":
            return "Playing";
        case "paused":
            return "Paused";
        default:
            return "Ready";
    }
}
export function RecordingDebuggerDashboard({ session, channelCount, breakpoints, compositeBreakpoints, onImport, onOpenTriage, onQuickOpenFile, quickOpenBusy = false, onTrySample, onResumeDebugging, onManageBreakpoints, onOpenInvestigations, onGoToSample, bookmarkRefreshKey = 0, onOpenInvestigation, openInvestigationBusy = false, liveBookmarks, investigationLabel = null, bookmarksAreDraft = false, }) {
    const [durationLabel, setDurationLabel] = useState(null);
    const [bookmarks, setBookmarks] = useState([]);
    const [activeInvestigationName, setActiveInvestigationName] = useState(null);
    const timestampOrigin = session?.timestampOrigin ?? "Unix";
    useEffect(() => {
        if (!session || session.sampleCount <= 1) {
            setDurationLabel(null);
            return;
        }
        let cancelled = false;
        void (async () => {
            try {
                const [start, end] = await Promise.all([
                    recordingApi.getSamples(session.sessionId, 0, 1),
                    recordingApi.getSamples(session.sessionId, Math.max(0, session.sampleCount - 1), 1),
                ]);
                if (cancelled)
                    return;
                const first = start.samples[0];
                const last = end.samples[0];
                if (!first || !last)
                    return;
                setDurationLabel(formatRecordingDuration(first.timestampNanoseconds, last.timestampNanoseconds, session.sampleCount));
            }
            catch {
                if (!cancelled)
                    setDurationLabel(null);
            }
        })();
        return () => { cancelled = true; };
    }, [session]);
    useEffect(() => {
        if (!session || liveBookmarks) {
            if (!session) {
                setBookmarks([]);
                setActiveInvestigationName(null);
            }
            return;
        }
        const selection = loadInvestigationSelection(session.recordingName);
        if (!selection) {
            setBookmarks([]);
            setActiveInvestigationName(null);
            return;
        }
        let cancelled = false;
        void (async () => {
            try {
                const investigationsPromise = selection.projectId
                    ? investigationApi.listProjectInvestigations(selection.projectId)
                    : investigationApi.listWorkspaceInvestigations(session.recordingName);
                const [investigations, bookmarkResponse] = await Promise.all([
                    investigationsPromise,
                    investigationApi.listBookmarks(selection.investigationId, selection.projectId || null),
                ]);
                if (cancelled)
                    return;
                const investigation = investigations.investigations.find((item) => item.investigationId === selection.investigationId);
                setActiveInvestigationName(investigation?.recordingName ?? session.recordingName);
                setBookmarks(bookmarkResponse.bookmarks);
            }
            catch {
                if (!cancelled) {
                    setBookmarks([]);
                    setActiveInvestigationName(null);
                }
            }
        })();
        return () => { cancelled = true; };
    }, [session, bookmarkRefreshKey, liveBookmarks, investigationLabel]);
    const breakpointStats = useMemo(() => {
        const all = [
            ...breakpoints.map((item) => item.isEnabled),
            ...compositeBreakpoints.map((item) => item.isEnabled),
        ];
        const enabled = all.filter(Boolean).length;
        return { total: all.length, enabled, disabled: all.length - enabled };
    }, [breakpoints, compositeBreakpoints]);
    const displayedBookmarks = liveBookmarks ?? bookmarks;
    const displayedInvestigationName = liveBookmarks
        ? investigationLabel
        : activeInvestigationName;
    const latestBookmark = useMemo(() => {
        if (displayedBookmarks.length === 0)
            return null;
        return [...displayedBookmarks].sort((a, b) => Date.parse(b.modifiedAtUtc) - Date.parse(a.modifiedAtUtc))[0];
    }, [displayedBookmarks]);
    if (!session) {
        return (_jsx(QuickOpenSurface, { busy: quickOpenBusy, onFile: onQuickOpenFile, children: _jsxs(Box, { sx: {
                    display: "flex",
                    flex: 1,
                    minHeight: 0,
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 1.5,
                    px: 2,
                    textAlign: "center",
                    overflow: "hidden",
                }, children: [_jsx(Typography, { variant: "subtitle1", sx: { fontWeight: 700 }, children: "Recording Dashboard" }), _jsx(Typography, { variant: "body2", color: "text.secondary", sx: { maxWidth: 480 }, children: "Try the sample recording, or drop your own CSV here. Setup walks through channels, breakpoints, then debug or run." }), _jsxs(Stack, { direction: "row", spacing: 1, useFlexGap: true, sx: { flexWrap: "wrap", justifyContent: "center" }, children: [onTrySample && (_jsx(Button, { variant: "contained", size: "small", onClick: onTrySample, disabled: quickOpenBusy, children: "Try the sample" })), _jsxs(Button, { component: "label", variant: "outlined", size: "small", startIcon: _jsx(UploadFileIcon, {}), disabled: quickOpenBusy, children: [quickOpenBusy ? "Opening..." : "Open CSV", _jsx("input", { type: "file", accept: ".csv,text/csv", hidden: true, onChange: (event) => {
                                            const selected = event.target.files?.[0];
                                            event.target.value = "";
                                            if (selected)
                                                onQuickOpenFile(selected);
                                        } })] }), _jsx(Button, { variant: "outlined", size: "small", onClick: onImport, disabled: quickOpenBusy, children: "Import options" }), _jsx(Button, { variant: "outlined", size: "small", onClick: onOpenTriage, disabled: quickOpenBusy, children: "Triage files" })] }), onOpenInvestigation && (_jsx(Box, { sx: { mt: 2, width: "100%", maxWidth: 420, textAlign: "left" }, children: _jsx(InvestigationsResumeList, { busy: openInvestigationBusy, onOpen: onOpenInvestigation, limit: 4 }) }))] }) }));
    }
    const sequence = session.currentSample.sequence;
    const progress = session.sampleCount > 0
        ? ((sequence + 1) / session.sampleCount) * 100
        : 0;
    const clockLabel = formatBookmarkTime(session.currentSample.timestampNanoseconds, timestampOrigin);
    const timestampFormatLabel = timestampOrigin === "Elapsed"
        ? "Relative elapsed"
        : "ISO-8601 UTC";
    return (_jsx(QuickOpenSurface, { busy: quickOpenBusy, onFile: onQuickOpenFile, children: _jsxs(Box, { sx: {
                flex: 1,
                minHeight: 0,
                height: "100%",
                overflow: "hidden",
                display: "flex",
                flexDirection: "column",
                gap: 1,
                maxWidth: 900,
                mx: "auto",
                width: "100%",
                py: 0.25,
            }, children: [_jsxs(Box, { sx: { flexShrink: 0 }, children: [_jsx(Typography, { variant: "caption", color: "text.secondary", sx: { letterSpacing: 1, textTransform: "uppercase" }, children: "Recording Dashboard" }), _jsxs(Box, { sx: {
                                display: "flex",
                                alignItems: "center",
                                gap: 1,
                                flexWrap: "wrap",
                                mt: 0.25,
                            }, children: [_jsx(Typography, { variant: "h6", sx: { fontWeight: 700, lineHeight: 1.2 }, noWrap: true, children: session.recordingName }), _jsx(Chip, { label: executionLabel(session.executionState), size: "small", color: "info", sx: { height: 22 } })] }), _jsxs(Box, { sx: {
                                display: "grid",
                                gridTemplateColumns: {
                                    xs: "repeat(2, minmax(0, 1fr))",
                                    sm: "repeat(4, minmax(0, 1fr))",
                                },
                                gap: 1,
                                mt: 1.25,
                            }, children: [_jsx(MetricTile, { label: "Samples", value: session.sampleCount.toLocaleString() }), _jsx(MetricTile, { label: "Channels", value: channelCount.toLocaleString() }), _jsx(MetricTile, { label: "Duration", value: durationLabel ?? "—" }), _jsx(MetricTile, { label: "Timestamps", value: timestampFormatLabel })] })] }), _jsxs(Box, { sx: {
                        flex: 1,
                        minHeight: 0,
                        display: "grid",
                        gridTemplateColumns: { xs: "1fr 1fr", md: "1fr 1fr" },
                        gridTemplateRows: "1fr 1fr",
                        gap: 1.25,
                        overflow: "hidden",
                    }, children: [_jsx(SectionCard, { title: "Replay position", sx: { display: "flex", flexDirection: "column", minHeight: 0 }, children: _jsxs(Stack, { spacing: 0.75, sx: { flex: 1, minHeight: 0, justifyContent: "center" }, children: [_jsxs(Typography, { variant: "body2", sx: { fontWeight: 600 }, noWrap: true, children: ["Sample ", sequence.toLocaleString(), " / ", session.sampleCount.toLocaleString()] }), _jsx(LinearProgress, { variant: "determinate", value: Math.min(100, Math.max(0, progress)), sx: { height: 5, borderRadius: 1 } }), _jsx(Typography, { variant: "caption", color: "text.secondary", noWrap: true, children: clockLabel }), _jsx(Button, { variant: "contained", size: "small", startIcon: _jsx(PlayArrowOutlinedIcon, {}), onClick: onResumeDebugging, sx: { mt: 0.5, alignSelf: "flex-start" }, children: "Resume debugging" })] }) }), _jsx(SectionCard, { title: "Breakpoints", action: (_jsx(Button, { size: "small", sx: { minWidth: 0, px: 0.5, fontSize: "0.72rem" }, endIcon: _jsx(ChevronRightIcon, { fontSize: "small" }), onClick: onManageBreakpoints, children: "Manage" })), children: _jsxs(Stack, { spacing: 0.25, sx: { justifyContent: "center", flex: 1 }, children: [_jsx(Typography, { variant: "h5", sx: { fontWeight: 700, lineHeight: 1.1 }, children: breakpointStats.total }), _jsxs(Typography, { variant: "caption", color: "text.secondary", children: [breakpointStats.enabled, " enabled \u00B7 ", breakpointStats.disabled, " disabled"] })] }) }), _jsx(SectionCard, { title: "Investigation", action: (_jsx(Button, { size: "small", sx: { minWidth: 0, px: 0.5, fontSize: "0.72rem" }, endIcon: _jsx(ChevronRightIcon, { fontSize: "small" }), onClick: onOpenInvestigations, children: "Open" })), children: _jsxs(Stack, { spacing: 0.25, sx: { justifyContent: "center", flex: 1, minWidth: 0 }, children: [_jsx(Typography, { variant: "h5", sx: { fontWeight: 700, lineHeight: 1.1 }, children: displayedBookmarks.length }), _jsxs(Typography, { variant: "caption", color: "text.secondary", noWrap: true, children: [bookmarksAreDraft ? "Draft bookmarks" : "Saved bookmarks", displayedInvestigationName ? ` · ${displayedInvestigationName}` : ""] })] }) }), _jsx(SectionCard, { title: "Continue investigating", children: latestBookmark ? (_jsxs(Stack, { spacing: 0.5, sx: { justifyContent: "center", flex: 1, minWidth: 0 }, children: [_jsx(Typography, { variant: "body2", sx: { fontWeight: 600 }, noWrap: true, children: latestBookmark.title?.trim() ||
                                            `Sample ${latestBookmark.sampleSequence.toLocaleString()}` }), _jsxs(Typography, { variant: "caption", color: "text.secondary", noWrap: true, children: ["Sample ", latestBookmark.sampleSequence.toLocaleString(), " \u00B7", " ", formatBookmarkTime(latestBookmark.timestampNanoseconds, timestampOrigin)] }), _jsx(Button, { size: "small", sx: { alignSelf: "flex-start", mt: 0.25 }, onClick: () => onGoToSample(latestBookmark.sampleSequence), children: "Go to bookmark" })] })) : (_jsx(Typography, { variant: "caption", color: "text.secondary", sx: { m: "auto 0" }, children: "No bookmarks yet. Bookmark a sample on the chart." })) })] })] }) }));
}
function QuickOpenSurface({ children, busy, onFile, }) {
    const [dragDepth, setDragDepth] = useState(0);
    const dragging = dragDepth > 0;
    const acceptsFiles = (event) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
    const handleDragEnter = (event) => {
        if (!acceptsFiles(event) || busy)
            return;
        event.preventDefault();
        setDragDepth((depth) => depth + 1);
    };
    const handleDragOver = (event) => {
        if (!acceptsFiles(event) || busy)
            return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
    };
    const handleDragLeave = (event) => {
        if (!acceptsFiles(event))
            return;
        event.preventDefault();
        setDragDepth((depth) => Math.max(0, depth - 1));
    };
    const handleDrop = (event) => {
        event.preventDefault();
        setDragDepth(0);
        if (busy)
            return;
        const file = event.dataTransfer.files?.[0];
        if (file)
            onFile(file);
    };
    return (_jsxs(Box, { "data-quick-open": "true", onDragEnter: handleDragEnter, onDragOver: handleDragOver, onDragLeave: handleDragLeave, onDrop: handleDrop, sx: {
            position: "relative",
            flex: 1,
            minHeight: 0,
            width: "100%",
            display: "flex",
            flexDirection: "column",
            outline: dragging ? "2px dashed" : "none",
            outlineColor: "primary.main",
            outlineOffset: -6,
            borderRadius: 1,
        }, children: [children, dragging && (_jsx(Box, { sx: {
                    position: "absolute",
                    inset: 8,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: 1,
                    bgcolor: "action.hover",
                    pointerEvents: "none",
                    zIndex: 2,
                }, children: _jsx(Typography, { variant: "subtitle2", sx: { fontWeight: 700 }, children: "Drop CSV to set up a session" }) }))] }));
}
function MetricTile({ label, value }) {
    return (_jsx(Card, { variant: "outlined", sx: { minWidth: 0 }, children: _jsxs(CardContent, { sx: { py: 1, px: 1.25, "&:last-child": { pb: 1 } }, children: [_jsx(Typography, { variant: "caption", color: "text.secondary", noWrap: true, sx: { display: "block" }, children: label }), _jsx(Typography, { variant: "body2", sx: { fontWeight: 700, lineHeight: 1.2 }, noWrap: true, title: value, children: value })] }) }));
}
function SectionCard({ title, children, action, sx, }) {
    return (_jsx(Card, { variant: "outlined", sx: {
            minHeight: 0,
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            ...sx,
        }, children: _jsxs(CardContent, { sx: {
                py: 1.25,
                px: 1.5,
                flex: 1,
                minHeight: 0,
                display: "flex",
                flexDirection: "column",
                "&:last-child": { pb: 1.25 },
            }, children: [_jsxs(Box, { sx: {
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 0.5,
                        mb: 0.75,
                        flexShrink: 0,
                    }, children: [_jsx(Typography, { variant: "caption", sx: { fontWeight: 700, textTransform: "uppercase" }, children: title }), action] }), _jsx(Box, { sx: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }, children: children })] }) }));
}
