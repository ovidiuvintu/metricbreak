import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import { Alert, Box, Button, CircularProgress, Divider, IconButton, Stack, Switch, Tooltip, Typography, } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlined";
import NavigateBeforeIcon from "@mui/icons-material/NavigateBefore";
import NavigateNextIcon from "@mui/icons-material/NavigateNext";
import { isRecordingGap, } from "./breakpointApi";
const relationLabel = {
    above: "above",
    atOrAbove: "at or above",
    below: "below",
    atOrBelow: "at or below",
    matching: "matching",
};
function formatDuration(nanoseconds) {
    const seconds = Math.max(0, Math.round(nanoseconds / 1_000_000_000));
    if (seconds < 60)
        return `${seconds.toLocaleString()}s`;
    const minutes = Math.floor(seconds / 60);
    const remainder = seconds % 60;
    if (minutes < 60)
        return remainder === 0 ? `${minutes}m` : `${minutes}m ${remainder}s`;
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return mins === 0 ? `${hours}h` : `${hours}h ${mins}m`;
}
function formatSpan(samples, nanoseconds) {
    if (samples <= 0)
        return "0s";
    if (nanoseconds <= 0) {
        return samples === 1 ? "1 sample" : `${samples.toLocaleString()} samples`;
    }
    const seconds = Math.round(nanoseconds / 1_000_000_000);
    if (Math.abs(seconds - samples) > 1) {
        return `${samples.toLocaleString()} samples (${formatDuration(nanoseconds)})`;
    }
    return formatDuration(nanoseconds);
}
function formatCoverage(coverage) {
    const side = relationLabel[coverage.relation] ?? "matching";
    const parts = [];
    if (coverage.crossings != null) {
        parts.push(`${coverage.crossings.toLocaleString()} ${coverage.crossings === 1 ? "crossing" : "crossings"}`);
    }
    parts.push(`${formatSpan(coverage.matchingSamples, coverage.matchingNanoseconds)} ${side}`);
    if (coverage.longestRunSamples > 0
        && coverage.longestRunSamples !== coverage.matchingSamples) {
        parts.push(`longest ${formatSpan(coverage.longestRunSamples, coverage.longestRunNanoseconds)}`);
    }
    return parts.join(" · ");
}
function describeCoverage(coverage) {
    const samples = coverage.matchingSamples.toLocaleString();
    const longest = coverage.longestRunSamples.toLocaleString();
    const run = coverage.longestRunSamples === coverage.matchingSamples
        ? "one run"
        : `longest run ${longest} samples`;
    if (coverage.relation === "matching") {
        return `${samples} samples match this rule, ${run}.`;
    }
    const side = relationLabel[coverage.relation] ?? "matching";
    return `${samples} samples ${side} the threshold, ${run}.`;
}
const symbols = {
    GreaterThan: ">", GreaterThanOrEqual: ">=", LessThan: "<",
    LessThanOrEqual: "<=", Equal: "==", NotEqual: "!=", Changed: "changed", RisingEdge: "rises above", FallingEdge: "falls below",
    MissingLongerThan: "missing >",
    TimelineEvent: "event",
    TimelineStage: "stage",
};
function timelineLabel(operator, value) {
    if (operator !== "TimelineEvent" && operator !== "TimelineStage")
        return null;
    const kind = operator === "TimelineStage" ? "Stage" : "Event";
    return `${kind} · ${value?.trim() || "Any"}`;
}
function CoverageCaption({ coverage }) {
    if (!coverage)
        return null;
    return (_jsx(Tooltip, { title: describeCoverage(coverage), children: _jsx(Typography, { variant: "caption", color: "text.secondary", sx: { display: "block", overflowWrap: "anywhere" }, children: formatCoverage(coverage) }) }));
}
export function BreakpointPanel({ breakpoints, compositeBreakpoints, channels, loading, busy, error, onAdd, onAddComposite, onSetEnabled, onDelete, onRunTo, focusedBreakpointId, coverage = [], emptyMessage = "No breakpoints configured. Use Add breakpoint in the toolbar, or Add here.", }) {
    const names = new Map(channels.map(c => [c.channelId, c.name]));
    const scopeName = (channelId) => isRecordingGap(channelId) ? "Recording" : (names.get(channelId) ?? channelId);
    const format = (c) => timelineLabel(c.operator, c.value) ??
        (c.operator === "MissingLongerThan"
            ? `${scopeName(c.channelId)} missing > ${c.threshold}s`
            : `${names.get(c.channelId) ?? c.channelId} ${symbols[c.operator]} ${c.operator === "Changed" ? "" : c.value ?? c.threshold.toLocaleString()}`);
    const total = breakpoints.length + compositeBreakpoints.length;
    const coverageById = new Map(coverage.map(item => [item.breakpointId, item]));
    const actions = (id, enabled, label) => (_jsxs(_Fragment, { children: [onRunTo && (_jsxs(_Fragment, { children: [_jsx(Tooltip, { title: "Previous occurrence", children: _jsx("span", { children: _jsx(IconButton, { size: "small", disabled: busy, "aria-label": `Previous hit for ${label}`, onClick: () => onRunTo(id, "backward"), children: _jsx(NavigateBeforeIcon, { fontSize: "small" }) }) }) }), _jsx(Tooltip, { title: "Next occurrence", children: _jsx("span", { children: _jsx(IconButton, { size: "small", disabled: busy, "aria-label": `Next hit for ${label}`, onClick: () => onRunTo(id, "forward"), children: _jsx(NavigateNextIcon, { fontSize: "small" }) }) }) })] })), _jsx(Tooltip, { title: enabled ? "Disable breakpoint" : "Enable breakpoint", children: _jsx("span", { children: _jsx(Switch, { size: "small", checked: enabled, disabled: busy, onChange: (_, checked) => onSetEnabled(id, checked), slotProps: {
                            input: { "aria-label": `Toggle ${label}` },
                        } }) }) }), _jsx(Tooltip, { title: "Delete breakpoint", children: _jsx("span", { children: _jsx(IconButton, { size: "small", color: "error", disabled: busy, onClick: () => onDelete(id), "aria-label": `Delete ${label}`, children: _jsx(DeleteOutlineIcon, { fontSize: "small" }) }) }) })] }));
    return (_jsxs(Stack, { spacing: 1.5, sx: { width: "100%", minWidth: 0 }, children: [_jsxs(Box, { sx: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, flexWrap: "wrap" }, children: [_jsxs(Typography, { variant: "subtitle2", children: ["Breakpoints (", total, ")"] }), _jsxs(Stack, { direction: "row", spacing: 1, children: [_jsx(Button, { size: "small", startIcon: _jsx(AddIcon, {}), onClick: onAdd, disabled: loading || busy || channels.length === 0, children: "Add" }), _jsx(Button, { size: "small", variant: "outlined", startIcon: _jsx(AddIcon, {}), onClick: onAddComposite, disabled: loading || busy || channels.length === 0, children: "Add Composite" })] })] }), onRunTo && total > 0 && (_jsx(Typography, { variant: "caption", color: "text.secondary", children: "Use \u25C0 \u25B6 on each breakpoint to jump to previous or next occurrence (like Find Next)." })), error && _jsx(Alert, { severity: "error", children: error }), loading ? (_jsx(Box, { sx: { display: "flex", justifyContent: "center", py: 3 }, children: _jsx(CircularProgress, { size: 24 }) })) : total === 0 ? (_jsx(Typography, { variant: "body2", color: "text.secondary", sx: { py: 2 }, children: emptyMessage })) : (_jsxs(Stack, { divider: _jsx(Divider, { flexItem: true }), spacing: 0, children: [breakpoints.map(b => (_jsxs(Box, { sx: {
                            display: "flex",
                            alignItems: "center",
                            gap: 0.5,
                            py: 1,
                            opacity: b.isEnabled ? 1 : 0.6,
                            borderRadius: 1,
                            px: focusedBreakpointId === b.breakpointId ? 0.5 : 0,
                            bgcolor: focusedBreakpointId === b.breakpointId ? "action.selected" : "transparent",
                        }, children: [_jsxs(Box, { sx: { flex: 1, minWidth: 0 }, children: [_jsx(Tooltip, { title: format(b), children: _jsx(Typography, { variant: "body2", sx: { fontWeight: 500 }, noWrap: true, children: timelineLabel(b.operator, b.value) ??
                                                (b.operator === "MissingLongerThan" ? scopeName(b.channelId) : (names.get(b.channelId) ?? b.channelId)) }) }), _jsx(Typography, { variant: "caption", color: "text.secondary", children: timelineLabel(b.operator, b.value)
                                            ? "Stops on this marker"
                                            : b.operator === "MissingLongerThan"
                                                ? `missing > ${b.threshold}s`
                                                : `${symbols[b.operator]} ${b.operator === "Changed" ? "" : b.value ?? b.threshold.toLocaleString()}` }), _jsx(CoverageCaption, { coverage: coverageById.get(b.breakpointId) })] }), actions(b.breakpointId, b.isEnabled, format(b))] }, b.breakpointId))), compositeBreakpoints.map(b => {
                        const expression = b.conditions.map(format).join(b.logicalOperator === "And" ? " AND " : " OR ");
                        return (_jsxs(Box, { sx: {
                                display: "flex",
                                alignItems: "center",
                                gap: 0.5,
                                py: 1,
                                opacity: b.isEnabled ? 1 : 0.6,
                                borderRadius: 1,
                                px: focusedBreakpointId === b.breakpointId ? 0.5 : 0,
                                bgcolor: focusedBreakpointId === b.breakpointId ? "action.selected" : "transparent",
                            }, children: [_jsxs(Box, { sx: { flex: 1, minWidth: 0 }, children: [_jsxs(Typography, { variant: "caption", sx: { fontWeight: 700 }, color: "primary", children: ["COMPOSITE \u00B7 ", b.logicalOperator.toUpperCase()] }), _jsx(Tooltip, { title: expression, children: _jsx(Typography, { variant: "body2", sx: { overflowWrap: "anywhere" }, children: expression }) }), _jsx(CoverageCaption, { coverage: coverageById.get(b.breakpointId) })] }), actions(b.breakpointId, b.isEnabled, expression)] }, b.breakpointId));
                    })] }))] }));
}
