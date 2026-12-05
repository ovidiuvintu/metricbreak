import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { Box, IconButton, FormControlLabel, Paper, Switch, Tooltip, Typography, } from "@mui/material";
import NavigateBeforeIcon from "@mui/icons-material/NavigateBefore";
import NavigateNextIcon from "@mui/icons-material/NavigateNext";
function formatChannelValue(sample, channelId) {
    const typed = sample?.typedChannels?.[channelId];
    if (typed !== undefined) {
        if (typed.valueType === "Missing" || typed.value === null)
            return "N/A";
        switch (typed.valueType) {
            case "Numeric":
                return Number.isFinite(typed.value) ? typed.value.toLocaleString() : "N/A";
            case "Boolean":
                return typed.value ? "True" : "False";
            case "Categorical":
                return typed.value;
        }
    }
    const legacy = sample?.channels?.[channelId];
    return legacy == null || !Number.isFinite(legacy) ? "N/A" : legacy.toLocaleString();
}
// Compare original typed values, not formatted strings (which can round numbers).
function readChannelValue(sample, channelId) {
    const typed = sample.typedChannels?.[channelId];
    if (typed) {
        if (typed.valueType === "Missing" || typed.value === null) {
            return { type: "Missing", value: null };
        }
        return { type: typed.valueType, value: typed.value };
    }
    const numeric = sample.channels?.[channelId];
    return numeric == null || !Number.isFinite(numeric)
        ? { type: "Missing", value: null }
        : { type: "Numeric", value: numeric };
}
function hasChannelChanged(current, previous, channelId) {
    if (!current || !previous || current.sequence !== previous.sequence + 1)
        return false;
    const a = readChannelValue(current, channelId);
    const b = readChannelValue(previous, channelId);
    return a.type !== b.type || !Object.is(a.value, b.value);
}
export function ChannelList({ sample, previousSample, channels, selectedChannelIds, seriesColors, navigationBusy = false, onNextChange, onPreviousChange, }) {
    const [showAll, setShowAll] = useState(false);
    const selectedIds = new Set(selectedChannelIds ?? []);
    const visibleChannels = showAll || selectedChannelIds === undefined
        ? channels
        : channels.filter((channel) => selectedIds.has(channel.channelId));
    const showUnits = visibleChannels.some((channel) => !!channel.unit?.trim());
    return (_jsxs(Paper, { variant: "outlined", sx: {
            width: "100%",
            minWidth: 0,
            overflow: "hidden",
            height: "100%",
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
        }, children: [_jsxs(Box, { sx: {
                    px: 1,
                    py: 0.5,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 1,
                    flexShrink: 0,
                }, children: [_jsx(FormControlLabel, { sx: {
                            m: 0,
                            "& .MuiFormControlLabel-label": {
                                fontSize: "0.75rem",
                            },
                        }, control: _jsx(Switch, { size: "small", checked: showAll, onChange: (_, checked) => setShowAll(checked) }), label: "Show all channels" }), _jsxs(Typography, { variant: "caption", color: "text.secondary", sx: { flexShrink: 0 }, children: [visibleChannels.length, "/", channels.length] })] }), sample && (_jsx(Typography, { variant: "caption", color: "text.secondary", sx: { px: 1, pb: 0.5, display: "block" }, children: "A change shows the previous sample, then this one." })), _jsxs(Box, { sx: {
                    width: "100%",
                    overflowX: "hidden",
                    overflowY: "auto",
                    flex: 1,
                    minHeight: 0,
                }, children: [_jsx(Box, { component: "table", sx: {
                            width: "100%",
                            borderCollapse: "collapse",
                            tableLayout: "auto",
                        }, children: _jsx(Box, { component: "tbody", children: visibleChannels.map((channel) => {
                                const displayValue = formatChannelValue(sample, channel.channelId);
                                const changed = hasChannelChanged(sample, previousSample, channel.channelId);
                                const previousValue = changed
                                    ? formatChannelValue(previousSample, channel.channelId)
                                    : null;
                                const comparison = previousValue != null
                                    ? `${previousValue} → ${displayValue}`
                                    : displayValue;
                                const unit = channel.unit?.trim();
                                return (_jsxs(Box, { component: "tr", sx: {
                                        "&:hover": { bgcolor: "action.hover" },
                                    }, children: [_jsx(Box, { component: "td", sx: {
                                                width: "100%",
                                                maxWidth: 0,
                                                px: 1,
                                                py: 0.5,
                                                verticalAlign: "top",
                                            }, children: _jsxs(Box, { sx: { display: "flex", alignItems: "flex-start", gap: 0.75, minWidth: 0 }, children: [_jsx(Box, { "aria-hidden": true, sx: {
                                                            width: 8,
                                                            height: 8,
                                                            mt: "0.28rem",
                                                            borderRadius: "50%",
                                                            bgcolor: seriesColors?.[channel.channelId] ?? "text.disabled",
                                                            flexShrink: 0,
                                                        } }), _jsx(Tooltip, { title: channel.name, arrow: true, placement: "left", children: _jsx(Typography, { component: "span", variant: "caption", color: "text.secondary", noWrap: true, sx: { display: "block", minWidth: 0 }, children: channel.name }) })] }) }), _jsx(Box, { component: "td", sx: {
                                                width: "1%",
                                                whiteSpace: "nowrap",
                                                textAlign: "right",
                                                verticalAlign: "top",
                                                py: 0.5,
                                                pl: 1,
                                            }, children: _jsx(Tooltip, { title: comparison === "N/A" ? "No value available" : comparison, arrow: true, children: _jsxs(Box, { sx: { lineHeight: 1.2, minHeight: "2.15rem" }, children: [_jsx(Typography, { component: "span", variant: "caption", noWrap: true, sx: {
                                                                display: "block",
                                                                fontVariantNumeric: "tabular-nums",
                                                                color: changed ? "warning.main" : "text.primary",
                                                            }, children: displayValue }), _jsx(Typography, { component: "span", variant: "caption", color: "text.secondary", noWrap: true, sx: {
                                                                display: "block",
                                                                fontSize: "0.65rem",
                                                                fontVariantNumeric: "tabular-nums",
                                                                visibility: previousValue != null ? "visible" : "hidden",
                                                            }, children: previousValue != null ? `was ${previousValue}` : "\u00a0" })] }) }) }), showUnits && (_jsx(Box, { component: "td", sx: {
                                                width: "1%",
                                                whiteSpace: "nowrap",
                                                verticalAlign: "top",
                                                py: 0.5,
                                                pl: 0.75,
                                            }, children: unit && (_jsx(Tooltip, { title: unit, arrow: true, children: _jsx(Typography, { component: "span", variant: "caption", color: "text.secondary", noWrap: true, children: unit }) })) })), _jsx(Box, { component: "td", sx: {
                                                width: "1%",
                                                whiteSpace: "nowrap",
                                                verticalAlign: "top",
                                                py: 0.25,
                                                pr: 0.5,
                                                pl: 0.5,
                                            }, children: _jsxs(Box, { sx: { display: "flex" }, children: [_jsx(Tooltip, { title: `Previous change: ${channel.name}`, children: _jsx("span", { children: _jsx(IconButton, { size: "small", sx: { p: 0.25 }, "aria-label": `Previous change for ${channel.name}`, disabled: navigationBusy || !onPreviousChange || !sample || sample.sequence <= 0, onClick: () => onPreviousChange?.(channel.channelId), children: _jsx(NavigateBeforeIcon, { fontSize: "small" }) }) }) }), _jsx(Tooltip, { title: `Next change: ${channel.name}`, children: _jsx("span", { children: _jsx(IconButton, { size: "small", sx: { p: 0.25 }, "aria-label": `Next change for ${channel.name}`, disabled: navigationBusy || !onNextChange || !sample, onClick: () => onNextChange?.(channel.channelId), children: _jsx(NavigateNextIcon, { fontSize: "small" }) }) }) })] }) })] }, channel.channelId));
                            }) }) }), visibleChannels.length === 0 && (_jsx(Typography, { variant: "caption", color: "text.secondary", sx: { display: "block", px: 1, py: 0.75 }, children: "No channels selected. Select channels in the Channels tab or enable \"Show all channels\"." }))] })] }));
}
