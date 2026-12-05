import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Box, Button, MenuItem, Stack, TextField, Typography, } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import { conditionOperators, createRuleDraft, ruleKindOptions, } from "./triageRules";
export function TriageRulesEditor({ rules, channelNames = [], disabled = false, onChange, }) {
    function update(id, patch) {
        onChange(rules.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)));
    }
    return (_jsxs(Stack, { spacing: 1, children: [_jsxs(Stack, { direction: "row", spacing: 1, sx: { alignItems: "center" }, children: [_jsx(Typography, { variant: "subtitle2", sx: { flex: 1 }, children: "Rules" }), _jsx(Button, { size: "small", startIcon: _jsx(AddIcon, {}), disabled: disabled, onClick: () => onChange([...rules, createRuleDraft()]), children: "Add rule" })] }), rules.length === 0 ? (_jsx(Typography, { variant: "body2", color: "text.secondary", children: "No rules yet. A scan without rules lists metadata only." })) : (rules.map((rule, index) => (_jsxs(Box, { sx: {
                    display: "grid",
                    gridTemplateColumns: { xs: "1fr", sm: "minmax(180px, 220px) minmax(0, 1fr) auto" },
                    gap: 1,
                    alignItems: "center",
                }, children: [_jsx(TextField, { select: true, size: "small", label: `Rule ${index + 1}`, value: rule.kind, disabled: disabled, onChange: (event) => update(rule.id, { kind: event.target.value }), children: ruleKindOptions.map((option) => (_jsx(MenuItem, { value: option.value, children: option.label }, option.value))) }), _jsx(RuleFields, { rule: rule, channelNames: channelNames, disabled: disabled, onChange: (patch) => update(rule.id, patch) }), _jsx(Button, { size: "small", color: "inherit", disabled: disabled, onClick: () => onChange(rules.filter((item) => item.id !== rule.id)), sx: { justifySelf: "end", height: 40 }, children: "Remove" })] }, rule.id))))] }));
}
function channelOptions(channelNames, current) {
    const trimmed = current.trim();
    if (!trimmed || channelNames.includes(trimmed))
        return channelNames;
    return [trimmed, ...channelNames];
}
function ChannelSelect({ label, value, channelNames, emptyLabel, disabled, onChange, }) {
    const optional = emptyLabel !== undefined;
    return (_jsxs(TextField, { select: true, size: "small", label: label, value: value, disabled: disabled, onChange: (event) => onChange(event.target.value), sx: { flex: "2 1 220px" }, slotProps: optional
            ? { inputLabel: { shrink: true }, select: { displayEmpty: true } }
            : undefined, children: [optional
                ? _jsx(MenuItem, { value: "", children: emptyLabel })
                : value.trim() === "" && _jsx(MenuItem, { value: "", sx: { display: "none" } }), channelOptions(channelNames, value).map((name) => (_jsx(MenuItem, { value: name, children: name }, name)))] }));
}
function RuleFields({ rule, channelNames, disabled, onChange, }) {
    const needsChannel = rule.kind === "Condition"
        || rule.kind === "RequiredChannel"
        || rule.kind === "AbsentChannel"
        || rule.kind === "MissingData"
        || rule.kind === "FrozenChannel";
    const needsOperator = rule.kind === "Condition";
    const needsThreshold = rule.kind === "Condition" && rule.operator !== "Changed";
    const needsValue = rule.kind === "Condition"
        && (rule.operator === "Equal" || rule.operator === "NotEqual");
    const needsMissing = rule.kind === "MissingData"
        || rule.kind === "FrozenChannel"
        || rule.kind === "FrozenRow";
    const needsSamples = rule.kind === "MinimumSamples" || rule.kind === "MaximumSamples";
    const needsAtLeast = rule.kind === "MissingRows" || rule.kind === "DuplicateTimestamps";
    const needsDuration = rule.kind === "MinimumDuration" || rule.kind === "MaximumDuration";
    return (_jsxs(Stack, { direction: { xs: "column", sm: "row" }, spacing: 1, useFlexGap: true, sx: { alignItems: { sm: "center" }, flexWrap: "wrap" }, children: [needsChannel && channelNames.length > 0 && (rule.kind === "Condition" || rule.kind === "MissingData" || rule.kind === "FrozenChannel") ? (_jsx(ChannelSelect, { label: rule.kind === "MissingData" ? "Channel (optional)" : "Channel", value: rule.channelName, channelNames: channelNames, emptyLabel: rule.kind === "MissingData" ? "Any timestamp gap" : undefined, disabled: disabled, onChange: (channelName) => onChange({ channelName }) })) : needsChannel ? (_jsx(TextField, { size: "small", label: rule.kind === "MissingData" ? "Channel (optional)" : "Channel", value: rule.channelName, disabled: disabled, onChange: (event) => onChange({ channelName: event.target.value }), sx: { flex: "2 1 200px" } })) : null, needsOperator && (_jsx(TextField, { select: true, size: "small", label: "Operator", value: rule.operator, disabled: disabled, onChange: (event) => onChange({ operator: event.target.value }), sx: { flex: "1 1 140px" }, children: conditionOperators.map((option) => (_jsx(MenuItem, { value: option.value, children: option.label }, option.value))) })), needsThreshold && (_jsx(TextField, { size: "small", label: "Threshold", value: rule.threshold, disabled: disabled, onChange: (event) => onChange({ threshold: event.target.value }), sx: { flex: "1 1 120px" } })), needsValue && (_jsx(TextField, { size: "small", label: "Value", placeholder: "true, false, or text", value: rule.value, disabled: disabled, onChange: (event) => onChange({ value: event.target.value }), sx: { flex: "2 1 160px" } })), needsMissing && (_jsx(TextField, { size: "small", label: "Longer than (seconds)", value: rule.minimumSeconds, disabled: disabled, onChange: (event) => onChange({ minimumSeconds: event.target.value }), sx: { flex: "1 1 180px" } })), needsSamples && (_jsx(TextField, { size: "small", label: "Samples", value: rule.sampleCount, disabled: disabled, onChange: (event) => onChange({ sampleCount: event.target.value }), sx: { flex: "1 1 140px" } })), needsAtLeast && (_jsx(TextField, { size: "small", label: "At least", value: rule.sampleCount, disabled: disabled, onChange: (event) => onChange({ sampleCount: event.target.value }), sx: { flex: "1 1 140px" } })), needsDuration && (_jsx(TextField, { size: "small", label: "Seconds", value: rule.durationSeconds, disabled: disabled, onChange: (event) => onChange({ durationSeconds: event.target.value }), sx: { flex: "1 1 140px" } }))] }));
}
