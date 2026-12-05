import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Alert, Button, Box, Chip, Collapse, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography, } from "@mui/material";
import { useState } from "react";
import { triagePriorities, triageStatuses, } from "./triageReview";
export function TriageFileCard({ file, review, onReview, onOpen, onOpenAnyway, openBusy = false }) {
    const [confirmOpenAnyway, setConfirmOpenAnyway] = useState(false);
    const firstMatchSample = file.firstRuleSampleSequence;
    const hasFirstMatch = firstMatchSample !== null;
    const isStale = file.isStale === true;
    const fileChanged = file.staleReason === "SizeChanged" || file.staleReason === "LastWriteChanged";
    const canOpen = file.status === "Scanned" && hasFirstMatch && !isStale;
    const canOpenAnyway = file.status === "Scanned" && isStale && fileChanged;
    const openHint = isStale
        ? fileChanged
            ? "This file changed after the scan. Open anyway starts at the beginning of the current file."
            : "Rescan before opening this file."
        : hasFirstMatch
            ? `Will open at sample ${firstMatchSample.toLocaleString()}${file.firstRuleTimestamp ? ` (${formatClock(file.firstRuleTimestamp, file.timestampStart)})` : ""}`
            : "No rule match (opens at start).";
    return (_jsxs(Box, { sx: {
            border: 1,
            borderColor: "divider",
            borderRadius: 1,
            p: 1.5,
            opacity: review.status === "Excluded" ? 0.72 : 1,
        }, children: [_jsxs(Stack, { direction: "row", spacing: 1, sx: { alignItems: "center", mb: 0.5 }, children: [_jsx(Typography, { variant: "subtitle2", sx: { flex: 1, minWidth: 0, wordBreak: "break-all" }, children: file.fileName }), review.priority !== "None" && _jsx(Chip, { size: "small", label: review.priority }), _jsx(Chip, { size: "small", label: review.status, color: statusColor(review.status) }), file.isStale === true && _jsx(Chip, { size: "small", label: "Stale", color: "warning" }), _jsx(Chip, { size: "small", label: file.status, color: file.status === "Failed" ? "error" : "default" })] }), pathCaption(file) && (_jsx(Typography, { variant: "caption", color: "text.secondary", sx: { display: "block", wordBreak: "break-all" }, children: pathCaption(file) })), file.isStale === true && (_jsx(Alert, { severity: "warning", sx: { mt: 1, py: 0 }, children: staleAlert(file.staleReason) })), _jsxs(FactRow, { mt: 1.25, children: [_jsx(Fact, { label: "Size", value: formatBytes(file.sizeInBytes) }), file.sampleCount !== null && _jsx(Fact, { label: "Samples", value: file.sampleCount.toLocaleString() }), rangeText(file) && _jsx(Fact, { label: "Time", value: rangeText(file) ?? "", wide: true })] }), _jsx(RuleTable, { file: file }), file.status === "Failed" ? (_jsx(Typography, { variant: "body2", color: "error", sx: { mt: 1 }, children: file.error })) : (_jsxs(Stack, { spacing: 1.25, sx: { mt: 1.25 }, children: [_jsx(FactRow, { children: qualityFacts(file).map((fact) => (_jsx(Fact, { label: fact.label, value: fact.value }, fact.label))) }), _jsx(ChannelList, { channels: file.channels }), _jsx(ImportIssues, { issues: file.importIssues })] })), _jsxs(Stack, { spacing: 1, sx: { mt: 1.5 }, children: [_jsxs(Stack, { direction: { xs: "column", sm: "row" }, spacing: 1, useFlexGap: true, sx: { alignItems: { sm: "center" }, flexWrap: "wrap" }, children: [onOpen && (_jsx(Button, { variant: "contained", size: "small", onClick: onOpen, disabled: !canOpen || openBusy, sx: { flexShrink: 0, height: 40 }, children: "Open at first match" })), canOpenAnyway && onOpenAnyway && (_jsx(Button, { variant: "outlined", color: "warning", size: "small", onClick: () => setConfirmOpenAnyway(true), disabled: openBusy, sx: { flexShrink: 0, height: 40 }, children: "Open anyway" })), _jsx(TextField, { select: true, size: "small", label: "Status", value: review.status, onChange: (event) => onReview({ ...review, status: event.target.value }), sx: { flex: "1 1 180px" }, children: triageStatuses.map((status) => (_jsx(MenuItem, { value: status, children: status }, status))) }), _jsx(TextField, { select: true, size: "small", label: "Priority", value: review.priority, onChange: (event) => onReview({ ...review, priority: event.target.value }), sx: { flex: "1 1 140px" }, children: triagePriorities.map((priority) => (_jsx(MenuItem, { value: priority, children: priority }, priority))) }), _jsx(TextField, { size: "small", label: "Reason", value: review.reason, onChange: (event) => onReview({ ...review, reason: event.target.value }), sx: { flex: "1 1 180px" } })] }), onOpen && (_jsx(Typography, { variant: "caption", color: "text.secondary", children: openHint })), confirmOpenAnyway && canOpenAnyway && onOpenAnyway && (_jsxs(Stack, { spacing: 0.5, children: [_jsx(Alert, { severity: "warning", sx: { py: 0 }, children: "This file changed after the scan. The previous match belongs to that scan and will not be used. Open the current file from the start?" }), _jsxs(Stack, { direction: "row", spacing: 1, sx: { alignItems: "center" }, children: [_jsx(Button, { variant: "contained", color: "warning", size: "small", onClick: () => {
                                            setConfirmOpenAnyway(false);
                                            onOpenAnyway();
                                        }, disabled: openBusy, children: "Confirm open anyway" }), _jsx(Button, { variant: "text", size: "small", onClick: () => setConfirmOpenAnyway(false), disabled: openBusy, children: "Cancel" })] })] })), _jsx(TextField, { size: "small", label: "Note", value: review.note, onChange: (event) => onReview({ ...review, note: event.target.value }), fullWidth: true, multiline: true, minRows: 2 })] })] }));
}
function Fact({ label, value, wide = false }) {
    return (_jsxs(Box, { sx: { minWidth: 0, gridColumn: wide ? { sm: "span 2" } : undefined }, children: [_jsx(Typography, { variant: "caption", color: "text.secondary", sx: { display: "block", lineHeight: 1.2 }, children: label }), _jsx(Typography, { variant: "body2", children: value })] }));
}
function FactRow({ children, mt = 0 }) {
    return (_jsx(Box, { sx: {
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
            columnGap: 2,
            rowGap: 1,
            mt,
        }, children: children }));
}
function RuleTable({ file }) {
    const results = file.ruleResults ?? [];
    if (results.length === 0 && file.matchedRuleCount === null)
        return null;
    const ruleCount = results.length;
    return (_jsxs(Box, { sx: { mt: 1.5 }, children: [_jsx(Typography, { variant: "caption", color: "text.secondary", children: file.matchedRuleCount === null
                    ? "Rules"
                    : `${file.matchedRuleCount.toLocaleString()} of ${ruleCount.toLocaleString()} ${ruleCount === 1 ? "rule" : "rules"} matched` }), results.length > 0 && (_jsxs(Table, { size: "small", sx: { "& td, & th": { px: 1, borderColor: "divider" }, "& td:first-of-type, & th:first-of-type": { pl: 0 } }, children: [_jsx(TableHead, { children: _jsxs(TableRow, { children: [_jsx(TableCell, { children: "Rule" }), _jsx(TableCell, { sx: { width: "34%" }, children: "Result" }), _jsx(TableCell, { sx: { width: "7.5rem", whiteSpace: "nowrap" }, children: "First" })] }) }), _jsx(TableBody, { children: results.map((result) => (_jsxs(TableRow, { sx: { "& td": { color: result.status === "Matched" ? "text.primary" : "text.secondary" } }, children: [_jsx(TableCell, { children: result.summary }), _jsx(TableCell, { children: ruleResultValue(result) }), _jsx(TableCell, { sx: { whiteSpace: "nowrap" }, children: ruleFirst(result, file.timestampStart) })] }, `${file.filePath}:${result.ruleIndex}`))) })] }))] }));
}
function ImportIssues({ issues }) {
    const [open, setOpen] = useState(false);
    if (issues.length === 0)
        return null;
    const hidden = issues.length > 2 && !open;
    const shown = hidden ? issues.slice(0, 2) : issues;
    return (_jsxs(Box, { children: [_jsx(Typography, { variant: "caption", color: "text.secondary", sx: { display: "block", lineHeight: 1.2 }, children: "Import" }), shown.map((issue, index) => (_jsx(Typography, { variant: "body2", children: issue }, `${index}:${issue}`))), issues.length > 2 && (_jsx(Button, { size: "small", onClick: () => setOpen((current) => !current), sx: { px: 0 }, children: open ? "Hide import issues" : `${(issues.length - 2).toLocaleString()} more` }))] }));
}
function ChannelList({ channels }) {
    const [open, setOpen] = useState(false);
    if (channels.length === 0) {
        return _jsx(Typography, { variant: "body2", children: "No channels" });
    }
    if (channels.length <= 4) {
        return _jsx(Typography, { variant: "body2", children: channels.map(channelLabel).join(" · ") });
    }
    const withMissing = channels.filter((channel) => channel.missingCount > 0).length;
    const summary = withMissing > 0
        ? `${channels.length.toLocaleString()} channels, ${withMissing.toLocaleString()} with missing values`
        : `${channels.length.toLocaleString()} channels`;
    return (_jsxs(Box, { children: [_jsx(Button, { size: "small", onClick: () => setOpen((current) => !current), sx: { px: 0 }, children: open ? "Hide channels" : summary }), _jsx(Collapse, { in: open, children: open && (_jsx(Box, { sx: { display: "flex", flexWrap: "wrap", gap: 0.5, pt: 0.5 }, children: channels.map((channel) => (_jsx(Chip, { size: "small", variant: "outlined", label: channelLabel(channel) }, channel.name))) })) })] }));
}
function pathCaption(file) {
    const path = file.filePath.replaceAll("\\", "/");
    const name = file.fileName.replaceAll("\\", "/");
    if (path === name || !path.endsWith(`/${name}`))
        return path === name ? null : file.filePath;
    const parent = path.slice(0, path.length - name.length - 1);
    return parent.length === 0 ? null : file.filePath;
}
function staleAlert(reason) {
    if (reason === "Missing")
        return "This file is missing since the scan. Rescan before opening it.";
    if (reason === "SizeChanged")
        return "This file changed size since the scan. Rescan before opening it.";
    if (reason === "LastWriteChanged")
        return "This file's timestamp changed since the scan. Rescan before opening it.";
    if (reason === "NotAccessible")
        return "This file is not accessible. Rescan before opening it.";
    if (reason === "InvalidPath")
        return "This file path is invalid. Rescan before opening it.";
    return "This file is stale since the scan. Rescan before opening it.";
}
function statusColor(status) {
    if (status === "Interesting")
        return "primary";
    if (status === "Needs investigation")
        return "warning";
    if (status === "Reviewed")
        return "success";
    return "default";
}
function formatBytes(size) {
    if (size < 1024)
        return `${size} B`;
    if (size < 1024 * 1024)
        return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
function formatNanoseconds(nanoseconds) {
    if (nanoseconds === null)
        return "unknown";
    const abs = Math.abs(nanoseconds);
    if (abs % 1_000_000_000 === 0)
        return `${nanoseconds / 1_000_000_000} s`;
    if (abs >= 1_000_000_000)
        return `${(nanoseconds / 1_000_000_000).toFixed(3)} s`;
    if (abs >= 1_000_000)
        return `${(nanoseconds / 1_000_000).toFixed(3)} ms`;
    return `${nanoseconds} ns`;
}
function channelLabel(channel) {
    const extras = [
        channel.valueType === "Numeric" ? null : channel.valueType,
        channel.unit,
        channel.missingCount > 0 ? `${channel.missingCount.toLocaleString()} missing` : null,
    ].filter((part) => part !== null);
    return extras.length === 0 ? channel.name : `${channel.name} (${extras.join(", ")})`;
}
function qualityFacts(file) {
    const quality = file.timestampQuality;
    if (!quality)
        return [{ label: "Recording", value: "Timestamp quality unavailable" }];
    const facts = [
        {
            label: "Cadence",
            value: quality.cadenceSource ? formatNanoseconds(quality.cadenceNanoseconds) : "Not confirmed",
        },
        { label: "Gaps", value: quality.gapCount.toLocaleString() },
        { label: "Duplicate timestamps", value: quality.duplicateGroupCount.toLocaleString() },
    ];
    if (quality.missingTimestampCount !== null) {
        facts.push({ label: "Missing timestamps", value: quality.missingTimestampCount.toLocaleString() });
    }
    if (file.missingData && file.missingData.missingValueCount > 0) {
        const channels = file.missingData.channelsWithMissingValues;
        facts.push({
            label: "Missing values",
            value: `${file.missingData.missingValueCount.toLocaleString()} on ${channels.toLocaleString()} ${channels === 1 ? "channel" : "channels"}`,
        });
    }
    return facts;
}
function ruleResultValue(result) {
    if (result.status === "Matched")
        return result.matchCount.toLocaleString();
    if (result.status === "NotApplicable")
        return result.detail ?? "does not apply";
    return result.detail ?? "no match";
}
function ruleFirst(result, fileStart) {
    if (result.status !== "Matched" || !result.firstTimestamp)
        return "—";
    return formatClock(result.firstTimestamp, fileStart);
}
function rangeText(file) {
    if (!file.timestampStart || !file.timestampEnd)
        return null;
    if (file.timestampStart === file.timestampEnd)
        return formatClock(file.timestampStart, null);
    const sameDay = file.timestampStart.slice(0, 10) === file.timestampEnd.slice(0, 10);
    const start = formatClock(file.timestampStart, null);
    const end = formatClock(file.timestampEnd, sameDay ? file.timestampStart : null);
    return `${start} – ${end}`;
}
function formatClock(iso, sameDayAs) {
    const parts = clockParts(iso);
    if (!parts)
        return iso;
    const context = sameDayAs ? clockParts(sameDayAs) : null;
    if (context && context.day === parts.day)
        return parts.time;
    return `${parts.day} ${parts.time}`;
}
function clockParts(iso) {
    const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2}(?:\.\d+)?)(?:Z|[+-]\d{2}:\d{2})?$/.exec(iso);
    if (!match)
        return null;
    return { day: match[1], time: match[2] };
}
