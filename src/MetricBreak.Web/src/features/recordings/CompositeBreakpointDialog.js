import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, IconButton, InputLabel, MenuItem, Select, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography, } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { getSeriesColor } from "../../theme/chartTheme";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlined";
import { formatChannelExtent, } from "./channelMetadata";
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
export function CompositeBreakpointDialog({ open, channels, channelExtents = {}, seriesColors = {}, busy, error, onClose, onCreate, }) {
    const theme = useTheme();
    const seriesColorById = useMemo(() => {
        const colors = {};
        channels.forEach((channel, index) => {
            colors[channel.channelId] =
                seriesColors[channel.channelId] ?? getSeriesColor(theme.palette.mode, index);
        });
        return colors;
    }, [channels, seriesColors, theme.palette.mode]);
    const [logicalOperator, setLogicalOperator] = useState("And");
    const [conditions, setConditions] = useState([]);
    const [nextKey, setNextKey] = useState(2);
    useEffect(() => {
        if (open) {
            setLogicalOperator("And");
            setConditions([
                { key: 0, channelId: channels[0]?.channelId ?? "", operator: (channels[0]?.valueType ?? "Numeric") === "Numeric" ? "GreaterThan" : "Changed", threshold: "", value: "" },
                { key: 1, channelId: channels[0]?.channelId ?? "", operator: (channels[0]?.valueType ?? "Numeric") === "Numeric" ? "LessThan" : "Changed", threshold: "", value: "" },
            ]);
            setNextKey(2);
        }
    }, [open]);
    const update = (key, change) => setConditions(current => current.map(c => c.key === key ? { ...c, ...change } : c));
    const valid = conditions.length >= 2 && conditions.every(c => channels.some(channel => channel.channelId === c.channelId) &&
        ((channels.find(ch => ch.channelId === c.channelId)?.valueType ?? "Numeric") !== "Numeric" || c.operator === "Changed" || c.threshold.trim() !== "") && Number.isFinite(Number(c.threshold || "0")) &&
        (!["Equal", "NotEqual"].includes(c.operator) || (channels.find(ch => ch.channelId === c.channelId)?.valueType ?? "Numeric") === "Numeric" ||
            ((channels.find(ch => ch.channelId === c.channelId)?.valueType === "Boolean") ? ["true", "false"].includes(c.value) : c.value.length > 0)));
    const submit = async () => {
        if (!valid || busy)
            return;
        const parsed = conditions.map(c => ({
            channelId: c.channelId,
            operator: c.operator,
            threshold: Number(c.threshold || "0"),
            ...(["Equal", "NotEqual"].includes(c.operator) && (channels.find(ch => ch.channelId === c.channelId)?.valueType ?? "Numeric") !== "Numeric" ? { value: c.value } : {}),
        }));
        await onCreate({ logicalOperator, conditions: parsed });
    };
    return (_jsxs(Dialog, { open: open, onClose: busy ? undefined : onClose, fullWidth: true, maxWidth: "sm", children: [_jsx(DialogTitle, { children: "Create composite breakpoint" }), _jsx(DialogContent, { children: _jsxs(Stack, { spacing: 2, sx: { pt: 1 }, children: [_jsx(Typography, { variant: "body2", color: "text.secondary", children: "Pause replay when all conditions match (AND), or when any condition matches (OR)." }), _jsxs(ToggleButtonGroup, { exclusive: true, size: "small", fullWidth: true, value: logicalOperator, onChange: (_, value) => { if (value)
                                setLogicalOperator(value); }, children: [_jsx(ToggleButton, { value: "And", children: "All conditions (AND)" }), _jsx(ToggleButton, { value: "Or", children: "Any condition (OR)" })] }), conditions.map((c, index) => (_jsxs(Box, { sx: { p: 1.5, border: 1, borderColor: "divider", borderRadius: 1 }, children: [_jsxs(Stack, { direction: "row", sx: { alignItems: "center", justifyContent: "space-between", mb: 1 }, children: [_jsxs(Typography, { variant: "subtitle2", children: ["Condition ", index + 1] }), _jsx(IconButton, { size: "small", "aria-label": `Remove condition ${index + 1}`, disabled: busy || conditions.length <= 2, onClick: () => setConditions(current => current.filter(item => item.key !== c.key)), children: _jsx(DeleteOutlineIcon, { fontSize: "small" }) })] }), _jsxs(Stack, { spacing: 1.5, children: [_jsxs(FormControl, { fullWidth: true, size: "small", children: [_jsx(InputLabel, { id: `channel-${c.key}`, children: "Channel" }), _jsx(Select, { labelId: `channel-${c.key}`, label: "Channel", value: c.channelId, onChange: event => update(c.key, { channelId: event.target.value, operator: (channels.find(ch => ch.channelId === event.target.value)?.valueType ?? "Numeric") === "Numeric" ? c.operator : "Changed" }), disabled: busy, renderValue: (selected) => {
                                                        const channel = channels.find((item) => item.channelId === selected);
                                                        if (!channel)
                                                            return "";
                                                        return (_jsx(ChannelOptionLabel, { name: channel.name, color: seriesColorById[channel.channelId], range: formatChannelExtent(channelExtents[channel.channelId]) }));
                                                    }, children: channels.map(channel => (_jsx(MenuItem, { value: channel.channelId, sx: { width: "100%" }, children: _jsx(ChannelOptionLabel, { name: channel.name, color: seriesColorById[channel.channelId], range: formatChannelExtent(channelExtents[channel.channelId]) }) }, channel.channelId))) })] }), _jsxs(Stack, { direction: "row", spacing: 1, children: [_jsxs(FormControl, { size: "small", sx: { minWidth: 110 }, children: [_jsx(InputLabel, { id: `operator-${c.key}`, children: "Operator" }), _jsx(Select, { labelId: `operator-${c.key}`, label: "Operator", value: c.operator, onChange: event => update(c.key, { operator: event.target.value }), disabled: busy, children: operators.filter(op => {
                                                                const type = channels.find(ch => ch.channelId === c.channelId)?.valueType ?? "Numeric";
                                                                return type === "Numeric" || (type === "Boolean" && ["Equal", "NotEqual", "Changed", "RisingEdge", "FallingEdge"].includes(op.value)) || (type === "Categorical" && ["Equal", "NotEqual", "Changed"].includes(op.value));
                                                            }).map(op => _jsx(MenuItem, { value: op.value, children: op.label }, op.value)) })] }), ["Equal", "NotEqual"].includes(c.operator) && (channels.find(ch => ch.channelId === c.channelId)?.valueType ?? "Numeric") !== "Numeric" &&
                                                    ((channels.find(ch => ch.channelId === c.channelId)?.valueType === "Boolean") ?
                                                        _jsxs(FormControl, { size: "small", fullWidth: true, children: [_jsx(InputLabel, { children: "Value" }), _jsxs(Select, { label: "Value", value: c.value, onChange: event => update(c.key, { value: event.target.value }), children: [_jsx(MenuItem, { value: "true", children: "true" }), _jsx(MenuItem, { value: "false", children: "false" })] })] }) :
                                                        _jsx(TextField, { size: "small", fullWidth: true, label: "Value", value: c.value, onChange: event => update(c.key, { value: event.target.value }) })), (channels.find(ch => ch.channelId === c.channelId)?.valueType ?? "Numeric") === "Numeric" && c.operator !== "Changed" && _jsx(TextField, { fullWidth: true, size: "small", label: "Threshold", type: "number", value: c.threshold, disabled: busy, onChange: event => update(c.key, { threshold: event.target.value }), error: c.threshold.trim() !== "" && !Number.isFinite(Number(c.threshold)) })] })] })] }, c.key))), _jsx(Button, { startIcon: _jsx(AddIcon, {}), variant: "outlined", disabled: busy || channels.length === 0, onClick: () => {
                                setConditions(current => [...current, {
                                        key: nextKey, channelId: channels[0]?.channelId ?? "",
                                        operator: "GreaterThan", threshold: "", value: "",
                                    }]);
                                setNextKey(current => current + 1);
                            }, children: "Add condition" }), error && _jsx(Alert, { severity: "error", children: error })] }) }), _jsxs(DialogActions, { children: [_jsx(Button, { onClick: onClose, disabled: busy, children: "Cancel" }), _jsx(Button, { variant: "contained", onClick: () => void submit(), disabled: !valid || busy, children: busy ? "Creating..." : "Create breakpoint" })] })] }));
}
