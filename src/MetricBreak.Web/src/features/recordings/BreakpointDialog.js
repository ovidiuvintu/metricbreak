import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from "react";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, InputLabel, MenuItem, Select, Stack, TextField, Typography, } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { getSeriesColor } from "../../theme/chartTheme";
import { formatChannelExtent, } from "./channelMetadata";
function uniqueMarkerNames(entries) {
    const seen = new Set();
    const names = [];
    for (const entry of entries) {
        const key = entry.name.trim().toLowerCase();
        if (!key || seen.has(key))
            continue;
        seen.add(key);
        names.push(entry.name.trim());
    }
    return names;
}
function ChannelOptionLabel({ name, color, range, }) {
    return (_jsxs(Box, { sx: { display: "flex", alignItems: "center", gap: 1, minWidth: 0, width: "100%" }, children: [_jsx(Box, { "aria-hidden": true, sx: {
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    flexShrink: 0,
                    bgcolor: color,
                } }), _jsx(Box, { component: "span", sx: { minWidth: 0, flex: 1, overflow: "hidden", textOverflow: "ellipsis" }, children: name }), range && (_jsx(Box, { component: "span", sx: {
                    flexShrink: 0,
                    color: "text.secondary",
                    fontSize: "0.75rem",
                    fontVariantNumeric: "tabular-nums",
                }, children: range }))] }));
}
const operators = [
    { value: "GreaterThan", label: ">" },
    { value: "GreaterThanOrEqual", label: ">=" },
    { value: "LessThan", label: "<" },
    { value: "LessThanOrEqual", label: "<=" },
    { value: "Equal", label: "==" },
    { value: "NotEqual", label: "!=" },
    { value: "Changed", label: "Changed" },
    { value: "RisingEdge", label: "Rising Edge" },
    { value: "FallingEdge", label: "Falling Edge" },
];
export function BreakpointDialog({ open, channels, channelExtents = {}, seriesColors = {}, busy, draft, timeline = null, onClose, onCreate, onCreateMissingData, onCreateTimeline, }) {
    const theme = useTheme();
    const [kind, setKind] = useState("comparison");
    const [channelId, setChannelId] = useState("");
    const [operator, setOperator] = useState("GreaterThan");
    const [threshold, setThreshold] = useState("");
    const [typedValue, setTypedValue] = useState("");
    const [missingSeconds, setMissingSeconds] = useState("5");
    const [missingChannelId, setMissingChannelId] = useState("recording");
    const [markerKind, setMarkerKind] = useState("Event");
    const [markerName, setMarkerName] = useState("");
    useEffect(() => {
        if (!open)
            return;
        setKind(draft?.timeline ? "timeline" : "comparison");
        setChannelId(draft?.channelId ?? "");
        setOperator(draft?.operator ?? "GreaterThan");
        setThreshold(draft?.threshold !== undefined && Number.isFinite(draft.threshold)
            ? String(draft.threshold)
            : "");
        setTypedValue("");
        setMissingSeconds("5");
        setMissingChannelId("recording");
        const events = timeline?.events ?? [];
        const stages = timeline?.stages ?? [];
        const preferredKind = draft?.timeline?.kind
            ?? (events.length > 0 || stages.length === 0 ? "Event" : "Stage");
        setMarkerKind(preferredKind);
        setMarkerName(draft?.timeline?.name?.trim() ?? "");
    }, [open, draft]);
    const seriesColorById = useMemo(() => {
        const colors = {};
        channels.forEach((channel, index) => {
            colors[channel.channelId] =
                seriesColors[channel.channelId] ?? getSeriesColor(theme.palette.mode, index);
        });
        return colors;
    }, [channels, seriesColors, theme.palette.mode]);
    const selectedType = channels.find(c => c.channelId === channelId)?.valueType ?? "Numeric";
    const allowedOperators = operators.filter(o => selectedType === "Numeric" ||
        (selectedType === "Boolean" && ["Equal", "NotEqual", "Changed", "RisingEdge", "FallingEdge"].includes(o.value)) ||
        (selectedType === "Categorical" && ["Equal", "NotEqual", "Changed"].includes(o.value)));
    const needsThreshold = selectedType === "Numeric" && operator !== "Changed";
    const numericThreshold = needsThreshold ? Number(threshold) : 0;
    const needsTypedValue = selectedType !== "Numeric" && ["Equal", "NotEqual"].includes(operator);
    const missingDuration = Number(missingSeconds);
    const validMissing = missingSeconds.trim() !== "" &&
        Number.isFinite(missingDuration) &&
        missingDuration > 0 &&
        (missingChannelId === "recording" || channels.some((channel) => channel.channelId === missingChannelId));
    const valid = channelId !== "" &&
        channels.some((channel) => channel.channelId === channelId) &&
        (!needsThreshold || threshold.trim() !== "") &&
        Number.isFinite(numericThreshold) &&
        (!needsTypedValue || (selectedType === "Boolean" ? ["true", "false"].includes(typedValue) : typedValue.length > 0));
    const markerEntries = markerKind === "Stage"
        ? (timeline?.stages ?? [])
        : (timeline?.events ?? []);
    const markerNames = uniqueMarkerNames(markerEntries);
    const markerNameOptions = markerName &&
        !markerNames.some((name) => name.toLowerCase() === markerName.toLowerCase())
        ? [markerName, ...markerNames]
        : markerNames;
    const validTimeline = markerEntries.length > 0;
    const markerNoun = markerKind === "Stage" ? "stage" : "event";
    const handleCreate = async () => {
        if (busy)
            return;
        if (kind === "missing") {
            if (!validMissing)
                return;
            await onCreateMissingData({
                minimumSeconds: missingDuration,
                ...(missingChannelId !== "recording" ? { channelId: missingChannelId } : {}),
            });
            return;
        }
        if (kind === "timeline") {
            if (!validTimeline)
                return;
            await onCreateTimeline({
                kind: markerKind,
                ...(markerName.trim() ? { name: markerName.trim() } : {}),
            });
            return;
        }
        if (!valid)
            return;
        await onCreate({
            channelId,
            operator,
            threshold: numericThreshold,
            ...(needsTypedValue ? { value: typedValue } : {}),
        });
    };
    return (_jsxs(Dialog, { open: open, onClose: busy ? undefined : onClose, fullWidth: true, maxWidth: "sm", children: [_jsx(DialogTitle, { children: "Add Breakpoint" }), _jsx(DialogContent, { children: _jsxs(Stack, { spacing: 2, sx: { pt: 1 }, children: [draft?.caption && (_jsx(Typography, { variant: "caption", color: "text.secondary", children: draft.caption })), _jsxs(FormControl, { fullWidth: true, size: "small", children: [_jsx(InputLabel, { children: "Type" }), _jsxs(Select, { label: "Type", value: kind, onChange: (event) => setKind(event.target.value), children: [_jsx(MenuItem, { value: "comparison", children: "Value comparison" }), _jsx(MenuItem, { value: "missing", children: "Missing data" }), _jsx(MenuItem, { value: "timeline", children: "Event or stage" })] })] }), kind === "timeline" ? (_jsxs(_Fragment, { children: [_jsxs(FormControl, { fullWidth: true, size: "small", children: [_jsx(InputLabel, { children: "Marker" }), _jsxs(Select, { label: "Marker", value: markerKind, onChange: (event) => {
                                                setMarkerKind(event.target.value);
                                                setMarkerName("");
                                            }, children: [_jsx(MenuItem, { value: "Event", children: "Event" }), _jsx(MenuItem, { value: "Stage", children: "Stage" })] })] }), _jsxs(FormControl, { fullWidth: true, size: "small", disabled: !validTimeline, children: [_jsx(InputLabel, { children: "Name" }), _jsxs(Select, { label: "Name", value: markerName, onChange: (event) => setMarkerName(event.target.value), children: [_jsx(MenuItem, { value: "", children: "Any" }), markerNameOptions.map((name) => (_jsx(MenuItem, { value: name, children: name }, name)))] })] }), _jsx(Typography, { variant: "caption", color: "text.secondary", children: timeline == null
                                        ? "Events and stages load with the recording."
                                        : validTimeline
                                            ? `Stops on the sample where this ${markerNoun} is recorded. Any stops on every ${markerNoun}. A stage stops at its start, not on the samples that follow.`
                                            : `This recording has no ${markerNoun}s.` })] })) : kind === "missing" ? (_jsxs(_Fragment, { children: [_jsxs(FormControl, { fullWidth: true, size: "small", children: [_jsx(InputLabel, { children: "Scope" }), _jsxs(Select, { label: "Scope", value: missingChannelId, onChange: (event) => setMissingChannelId(event.target.value), children: [_jsx(MenuItem, { value: "recording", children: "Recording time gap" }), channels.map((channel) => (_jsx(MenuItem, { value: channel.channelId, children: _jsx(ChannelOptionLabel, { name: `${channel.name} empty`, color: seriesColorById[channel.channelId], range: formatChannelExtent(channelExtents[channel.channelId]) }) }, channel.channelId)))] })] }), _jsx(TextField, { label: "Longer than (seconds)", type: "number", size: "small", value: missingSeconds, onChange: (event) => setMissingSeconds(event.target.value), helperText: "Stops when the gap is longer than this. A recording time gap is the clock jump between samples. A channel stops once that channel has stayed empty for longer than this.", fullWidth: true })] })) : (_jsxs(_Fragment, { children: [_jsxs(FormControl, { fullWidth: true, size: "small", children: [_jsx(InputLabel, { children: "Channel" }), _jsx(Select, { label: "Channel", value: channelId, onChange: (event) => {
                                                setChannelId(event.target.value);
                                                const nextType = channels.find(c => c.channelId === event.target.value)?.valueType ?? "Numeric";
                                                if (nextType !== "Numeric")
                                                    setOperator("Changed");
                                                setTypedValue("");
                                            }, renderValue: (selected) => {
                                                const channel = channels.find((item) => item.channelId === selected);
                                                if (!channel)
                                                    return "";
                                                return (_jsx(ChannelOptionLabel, { name: channel.name, color: seriesColorById[channel.channelId], range: formatChannelExtent(channelExtents[channel.channelId]) }));
                                            }, children: channels.map((channel) => (_jsx(MenuItem, { value: channel.channelId, sx: { width: "100%" }, children: _jsx(ChannelOptionLabel, { name: channel.name, color: seriesColorById[channel.channelId], range: formatChannelExtent(channelExtents[channel.channelId]) }) }, channel.channelId))) })] }), _jsxs(FormControl, { fullWidth: true, size: "small", children: [_jsx(InputLabel, { children: "Operator" }), _jsx(Select, { label: "Operator", value: operator, onChange: (event) => setOperator(event.target.value), children: allowedOperators.map((item) => (_jsx(MenuItem, { value: item.value, children: item.label }, item.value))) })] }), needsTypedValue && (selectedType === "Boolean" ?
                                    _jsxs(FormControl, { fullWidth: true, size: "small", children: [_jsx(InputLabel, { children: "Value" }), _jsxs(Select, { label: "Value", value: typedValue, onChange: event => setTypedValue(event.target.value), children: [_jsx(MenuItem, { value: "true", children: "true" }), _jsx(MenuItem, { value: "false", children: "false" })] })] }) :
                                    _jsx(TextField, { label: "Value", size: "small", value: typedValue, onChange: event => setTypedValue(event.target.value), fullWidth: true })), needsThreshold && _jsx(TextField, { label: "Threshold", type: "number", size: "small", value: threshold, onChange: (event) => setThreshold(event.target.value), fullWidth: true })] }))] }) }), _jsxs(DialogActions, { children: [_jsx(Button, { onClick: onClose, disabled: busy, children: "Cancel" }), _jsx(Button, { variant: "contained", onClick: handleCreate, disabled: (kind === "missing" ? !validMissing : kind === "timeline" ? !validTimeline : !valid) || busy, children: "Create Breakpoint" })] })] }));
}
