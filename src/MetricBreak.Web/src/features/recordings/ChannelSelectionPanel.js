import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useMemo, useState } from "react";
import { Box, Button, Checkbox, IconButton, InputAdornment, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography, } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import SearchIcon from "@mui/icons-material/Search";
import VisibilityIcon from "@mui/icons-material/Visibility";
import VisibilityOffIcon from "@mui/icons-material/VisibilityOff";
import { assignChartSeriesColors, getSeriesColor } from "../../theme/chartTheme";
export function ChannelSelectionPanel({ channels, selectedChannelIds, axisPins = {}, effectiveRightAxisChannelIds = [], onSelectionChange, onAxisPinChange, onClearAllAxisPins, showAxisControls = true, }) {
    const theme = useTheme();
    const [search, setSearch] = useState("");
    const seriesColorById = useMemo(() => {
        const right = new Set(effectiveRightAxisChannelIds);
        const selected = new Set(selectedChannelIds);
        const inputs = channels
            .map((channel, channelIndex) => ({ channel, channelIndex }))
            .filter(({ channel }) => selected.has(channel.channelId))
            .map(({ channel, channelIndex }) => ({
            channelId: channel.channelId,
            channelName: channel.name,
            channelIndex,
            yAxisIndex: (right.has(channel.channelId) ? 1 : 0),
        }));
        const assigned = assignChartSeriesColors(theme.palette.mode, inputs, right.size > 0);
        const colors = {};
        channels.forEach((channel, index) => {
            colors[channel.channelId] =
                assigned.get(channel.channelId) ?? getSeriesColor(theme.palette.mode, index);
        });
        return colors;
    }, [channels, selectedChannelIds, effectiveRightAxisChannelIds, theme.palette.mode]);
    const filteredChannels = useMemo(() => channels.filter((channel) => channel.name.toLowerCase().includes(search.toLowerCase())), [channels, search]);
    const toggleChannel = (channelId) => {
        onSelectionChange(selectedChannelIds.includes(channelId)
            ? selectedChannelIds.filter((id) => id !== channelId)
            : [...selectedChannelIds, channelId]);
    };
    const allSelected = channels.length > 0 &&
        selectedChannelIds.length === channels.length;
    const rightAxisSet = useMemo(() => new Set(effectiveRightAxisChannelIds), [effectiveRightAxisChannelIds]);
    const hasPins = Object.keys(axisPins).length > 0;
    return (_jsxs(Box, { sx: {
            display: "flex",
            flexDirection: "column",
            height: "100%",
            minHeight: 0,
            gap: 1,
        }, children: [_jsx(TextField, { size: "small", fullWidth: true, placeholder: "Search channels", value: search, onChange: (event) => setSearch(event.target.value), slotProps: {
                    input: {
                        startAdornment: (_jsx(InputAdornment, { position: "start", children: _jsx(SearchIcon, { fontSize: "small" }) })),
                    },
                } }), _jsxs(Box, { sx: { display: "flex", flexDirection: "column", gap: 0.75, px: 0.5 }, children: [_jsxs(Box, { sx: {
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 1,
                        }, children: [_jsx(Typography, { variant: "caption", sx: { color: "text.primary", fontWeight: 600, fontSize: "0.75rem" }, children: showAxisControls
                                    ? `${selectedChannelIds.length} of ${channels.length} on chart`
                                    : `${selectedChannelIds.length} of ${channels.length} selected` }), showAxisControls ? (_jsx(Tooltip, { title: allSelected ? "Hide all" : "Show all", children: _jsx(IconButton, { size: "small", onClick: () => onSelectionChange(allSelected
                                        ? []
                                        : channels.map((channel) => channel.channelId)), children: allSelected ? (_jsx(VisibilityOffIcon, { fontSize: "small" })) : (_jsx(VisibilityIcon, { fontSize: "small" })) }) })) : (_jsxs(Box, { sx: { display: "flex", gap: 0.5 }, children: [_jsx(Button, { size: "small", disabled: allSelected || channels.length === 0, onClick: () => onSelectionChange(channels.map((channel) => channel.channelId)), children: "Select all" }), _jsx(Button, { size: "small", disabled: selectedChannelIds.length === 0, onClick: () => onSelectionChange([]), children: "Clear" })] }))] }), showAxisControls && (_jsxs(Box, { sx: {
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 1,
                            bgcolor: "action.hover",
                            borderRadius: 0.75,
                            px: 1,
                            py: 0.5,
                        }, children: [_jsxs(Typography, { variant: "caption", component: "div", sx: {
                                    fontSize: "0.72rem",
                                    lineHeight: 1.45,
                                    color: "text.secondary",
                                }, children: [_jsx(Box, { component: "span", sx: { fontWeight: 700, color: "text.primary" }, children: "A" }), " = auto axis from scale", _jsx("br", {}), _jsx(Box, { component: "span", sx: { fontWeight: 700, color: "text.primary" }, children: "L" }), " / ", _jsx(Box, { component: "span", sx: { fontWeight: 700, color: "text.primary" }, children: "R" }), " = pin left (solid) or right (dashed)"] }), onClearAllAxisPins && (_jsx(Button, { size: "small", variant: "text", disabled: !hasPins, onClick: onClearAllAxisPins, sx: {
                                    flexShrink: 0,
                                    p: 0,
                                    minWidth: 0,
                                    whiteSpace: "nowrap",
                                    visibility: hasPins ? "visible" : "hidden",
                                }, children: "Reset all to auto" }))] }))] }), _jsx(Box, { sx: {
                    flex: 1,
                    minHeight: 0,
                    overflowY: "auto",
                    scrollbarGutter: "stable",
                    overflowAnchor: "none",
                }, children: filteredChannels.map((channel) => {
                    const checked = selectedChannelIds.includes(channel.channelId);
                    return (_jsxs(Box, { onClick: () => toggleChannel(channel.channelId), sx: {
                            display: "flex",
                            alignItems: "center",
                            minHeight: 36,
                            borderRadius: 1,
                            cursor: "pointer",
                            "&:hover": {
                                bgcolor: "action.hover",
                            },
                        }, children: [_jsx(Checkbox, { size: "small", checked: checked, tabIndex: -1, onClick: (event) => event.stopPropagation(), onChange: () => toggleChannel(channel.channelId), slotProps: {
                                    input: { "aria-label": channel.name },
                                } }), _jsx(Box, { "aria-hidden": true, sx: {
                                    width: 8,
                                    height: 8,
                                    borderRadius: "50%",
                                    bgcolor: seriesColorById[channel.channelId],
                                    flexShrink: 0,
                                    mr: 1,
                                } }), _jsxs(Box, { sx: { minWidth: 0, flex: 1 }, children: [_jsx(Typography, { variant: "body2", noWrap: true, title: channel.name, color: checked ? "text.primary" : "text.secondary", children: channel.name }), channel.unit && (_jsx(Typography, { variant: "caption", color: "text.secondary", children: channel.unit }))] }), showAxisControls && checked && onAxisPinChange && (_jsxs(ToggleButtonGroup, { onClick: (event) => event.stopPropagation(), size: "small", exclusive: true, value: axisPins[channel.channelId] ?? "auto", onChange: (_, value) => {
                                    if (value)
                                        onAxisPinChange(channel.channelId, value);
                                }, "aria-label": `Y-axis for ${channel.name}`, sx: {
                                    flexShrink: 0,
                                    ml: 0.5,
                                    "& .MuiToggleButton-root": {
                                        px: 0.75,
                                        py: 0.15,
                                        fontSize: "0.65rem",
                                        fontWeight: 700,
                                        lineHeight: 1.2,
                                        minWidth: 26,
                                    },
                                }, children: [_jsx(Tooltip, { title: rightAxisSet.has(channel.channelId)
                                            ? "Auto (currently right)"
                                            : "Auto (currently left)", children: _jsx(ToggleButton, { value: "auto", "aria-label": "Auto Y-axis", children: "A" }) }), _jsx(Tooltip, { title: "Pin left Y-axis (solid)", children: _jsx(ToggleButton, { value: "left", "aria-label": "Left Y-axis", children: "L" }) }), _jsx(Tooltip, { title: "Pin right Y-axis (dashed)", children: _jsx(ToggleButton, { value: "right", "aria-label": "Right Y-axis", children: "R" }) })] }))] }, channel.channelId));
                }) })] }));
}
