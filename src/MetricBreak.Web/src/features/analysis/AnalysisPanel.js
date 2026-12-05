import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Box, Button, Checkbox, CircularProgress, FormControlLabel, MenuItem, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography, } from "@mui/material";
import { analysisApi } from "./analysisApi";
import { EventAnalysisSection, RecordingComparisonSection } from "./HitAnalysis";
const visibleComparisons = 8;
export function AnalysisPanel({ session, channels, selectedChannelIds, breakpointKey = "", breakpointHit = null, onInspectSample, onBookmarkChange, }) {
    const [startInput, setStartInput] = useState("0");
    const [endInput, setEndInput] = useState("0");
    const [chartChannelsOnly, setChartChannelsOnly] = useState(false);
    const [showPercentiles, setShowPercentiles] = useState(false);
    const [cadenceInput, setCadenceInput] = useState("");
    const [cadenceUnit, setCadenceUnit] = useState("s");
    const [analysis, setAnalysis] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const cadenceRef = useRef(null);
    const loadedKeyRef = useRef(null);
    const sessionKey = session && session.sampleCount > 0
        ? `${session.sessionId}:${session.sampleCount}`
        : null;
    const [resetKey, setResetKey] = useState(null);
    if (sessionKey !== resetKey) {
        setResetKey(sessionKey);
        setCadenceInput("");
        setChartChannelsOnly(false);
        setStartInput("0");
        setEndInput(session && session.sampleCount > 0 ? String(session.sampleCount - 1) : "0");
        setAnalysis(null);
        setError(null);
    }
    const load = useCallback(async (start, end, chartOnly) => {
        if (!session)
            return;
        const limitToChart = chartOnly && selectedChannelIds.length > 0;
        const channelIds = limitToChart ? selectedChannelIds : undefined;
        setLoading(true);
        setError(null);
        try {
            const result = await analysisApi.getWindow(session.sessionId, start, end, channelIds, cadenceRef.current);
            setAnalysis(result);
        }
        catch (err) {
            setAnalysis(null);
            setError(err instanceof Error ? err.message : "Unable to analyze this recording.");
        }
        finally {
            setLoading(false);
        }
    }, [selectedChannelIds, session]);
    useEffect(() => {
        if (!session || session.sampleCount < 1) {
            cadenceRef.current = null;
            loadedKeyRef.current = null;
            return;
        }
        const key = `${session.sessionId}:${session.sampleCount}`;
        if (loadedKeyRef.current === key)
            return;
        loadedKeyRef.current = key;
        cadenceRef.current = null;
        void load(0, session.sampleCount - 1, false);
    }, [session, load]);
    if (!session) {
        return (_jsxs(Box, { sx: { p: 2 }, children: [_jsx(Typography, { variant: "h6", children: "Analysis" }), _jsx(Typography, { color: "text.secondary", sx: { mt: 1 }, children: "Import a recording to check its timeline and summarize channels." })] }));
    }
    const lastSequence = Math.max(0, session.sampleCount - 1);
    const cursor = session.currentSample?.sequence ?? 0;
    const statsHidden = chartChannelsOnly && selectedChannelIds.length === 0;
    const numericChannels = analysis?.channels.filter((channel) => channel.valueType === "Numeric") ?? [];
    const otherChannels = analysis?.channels.filter((channel) => channel.valueType !== "Numeric") ?? [];
    const shownComparisons = statsHidden
        ? []
        : analysis?.comparisons.slice(0, visibleComparisons) ?? [];
    const applyWindow = (start, end) => {
        const clampedStart = Math.max(0, Math.min(start, lastSequence));
        const clampedEnd = Math.max(clampedStart, Math.min(end, lastSequence));
        setStartInput(String(clampedStart));
        setEndInput(String(clampedEnd));
        void load(clampedStart, clampedEnd, chartChannelsOnly);
    };
    const updateFromInputs = () => {
        const start = Number(startInput);
        const end = Number(endInput);
        if (!Number.isInteger(start) || !Number.isInteger(end)) {
            setError("Enter whole sample sequences.");
            return;
        }
        applyWindow(start, end);
    };
    const applyCadence = () => {
        const parsed = cadenceToNanoseconds(cadenceInput, cadenceUnit);
        if (parsed == null) {
            setError("Enter an expected interval greater than zero.");
            return;
        }
        cadenceRef.current = parsed;
        void load(startNumber(startInput), endNumber(endInput, lastSequence), chartChannelsOnly);
    };
    const clearCadence = () => {
        cadenceRef.current = null;
        setCadenceInput("");
        void load(startNumber(startInput), endNumber(endInput, lastSequence), chartChannelsOnly);
    };
    return (_jsxs(Box, { sx: {
            display: "flex",
            flexDirection: "column",
            height: "100%",
            minHeight: 0,
            minWidth: 0,
        }, children: [_jsxs(Box, { sx: { flexShrink: 0, px: { xs: 1, md: 2 }, pt: { xs: 1, md: 2 }, pb: 1 }, children: [_jsx(Typography, { variant: "h6", children: "Analysis" }), _jsx(Typography, { variant: "body2", color: "text.secondary", children: "Inspect the replay cursor, compare another recording, then summarize a sample window." }), error && _jsx(Alert, { severity: "error", sx: { mt: 1 }, children: error }), loading && _jsx(CircularProgress, { size: 24, sx: { mt: 1 } })] }), _jsxs(Stack, { spacing: 2, sx: {
                    flex: 1,
                    minHeight: 0,
                    overflow: "auto",
                    px: { xs: 1, md: 2 },
                    pb: { xs: 1, md: 2 },
                }, children: [session.sampleCount > 0 && (_jsxs(_Fragment, { children: [breakpointHit && breakpointHit.sequence !== (session.currentSample?.sequence ?? 0) && (_jsx(EventAnalysisSection, { session: session, breakpointKey: breakpointKey, sequence: breakpointHit.sequence, title: breakpointHit.label
                                    ? `What changed before the breakpoint (${breakpointHit.label})`
                                    : "What changed before the breakpoint", onInspectSample: onInspectSample, onBookmarkChange: onBookmarkChange })), _jsx(EventAnalysisSection, { session: session, breakpointKey: breakpointKey, title: breakpointHit && breakpointHit.sequence === (session.currentSample?.sequence ?? 0)
                                    ? "What changed before this breakpoint"
                                    : undefined, onInspectSample: onInspectSample, onBookmarkChange: onBookmarkChange }), _jsx(RecordingComparisonSection, { session: session, onInspectSample: onInspectSample })] })), analysis && (_jsx(SamplingSection, { sampling: analysis.sampling, origin: session.timestampOrigin, cadenceInput: cadenceInput, cadenceUnit: cadenceUnit, loading: loading, onCadenceInput: setCadenceInput, onCadenceUnit: setCadenceUnit, onApplyCadence: applyCadence, onClearCadence: clearCadence, onInspectSample: onInspectSample })), _jsxs(Box, { children: [_jsx(Typography, { variant: "h6", children: "Descriptive statistics" }), _jsx(Typography, { variant: "body2", color: "text.secondary", children: "Numeric channels in the selected window. Standard deviation uses the sample formula. Min and max open that sample on the recording." })] }), _jsxs(Stack, { direction: "row", spacing: 1, useFlexGap: true, sx: { flexWrap: "wrap", alignItems: "center" }, children: [_jsx(TextField, { size: "small", label: "Start sequence", value: startInput, onChange: (event) => setStartInput(event.target.value), sx: { width: 140 } }), _jsx(TextField, { size: "small", label: "End sequence", value: endInput, onChange: (event) => setEndInput(event.target.value), sx: { width: 140 } }), _jsx(Button, { size: "small", variant: "contained", onClick: updateFromInputs, disabled: loading, children: "Update" }), _jsx(Button, { size: "small", onClick: () => applyWindow(0, lastSequence), disabled: loading, children: "Entire recording" }), _jsx(Button, { size: "small", onClick: () => applyWindow(cursor, endNumber(endInput, lastSequence)), disabled: loading, children: "Start at cursor" }), _jsx(Button, { size: "small", onClick: () => applyWindow(startNumber(startInput), cursor), disabled: loading, children: "End at cursor" }), _jsx(Button, { size: "small", onClick: () => applyWindow(cursor - 60, cursor + 60), disabled: loading, children: "\u00B160 samples" })] }), _jsxs(Stack, { direction: "row", spacing: 2, useFlexGap: true, sx: { flexWrap: "wrap" }, children: [_jsx(FormControlLabel, { control: (_jsx(Checkbox, { size: "small", checked: chartChannelsOnly, onChange: (event) => {
                                        const next = event.target.checked;
                                        setChartChannelsOnly(next);
                                        void load(startNumber(startInput), endNumber(endInput, lastSequence), next);
                                    } })), label: `Chart channels only (${selectedChannelIds.length} of ${channels.length})` }), _jsx(FormControlLabel, { control: (_jsx(Checkbox, { size: "small", checked: showPercentiles, onChange: (event) => setShowPercentiles(event.target.checked) })), label: "Show percentiles" })] }), analysis && statsHidden && (_jsx(Typography, { variant: "body2", color: "text.secondary", children: "Select one or more channels on the Recordings chart." })), analysis && !statsHidden && (_jsxs(_Fragment, { children: [_jsxs(Typography, { variant: "body2", children: ["Samples ", analysis.startSequence.toLocaleString(), "\u2013", analysis.endSequence.toLocaleString(), " · ", analysis.sampleCount.toLocaleString(), " samples", " · ", formatTimestamp(analysis.startTimestampNanoseconds, session.timestampOrigin), " – ", formatTimestamp(analysis.endTimestampNanoseconds, session.timestampOrigin)] }), _jsx(TableContainer, { sx: { overflow: "visible" }, children: _jsxs(Table, { size: "small", stickyHeader: true, sx: { "& .MuiTableCell-stickyHeader": { bgcolor: "background.paper" } }, children: [_jsx(TableHead, { children: _jsxs(TableRow, { children: [_jsx(TableCell, { children: "Channel" }), _jsx(TableCell, { align: "right", children: "Valid" }), _jsx(TableCell, { align: "right", children: "Missing" }), _jsx(TableCell, { children: "Min" }), _jsx(TableCell, { children: "Max" }), _jsx(TableCell, { align: "right", children: "Mean" }), _jsx(TableCell, { align: "right", children: "Median" }), _jsx(TableCell, { align: "right", children: "Std dev" }), showPercentiles && (_jsxs(_Fragment, { children: [_jsx(TableCell, { align: "right", children: "P5" }), _jsx(TableCell, { align: "right", children: "P25" }), _jsx(TableCell, { align: "right", children: "P75" }), _jsx(TableCell, { align: "right", children: "P95" })] }))] }) }), _jsx(TableBody, { children: numericChannels.length === 0 ? (_jsx(TableRow, { children: _jsx(TableCell, { colSpan: showPercentiles ? 12 : 8, children: "No numeric channels in this window." }) })) : numericChannels.map((channel) => (_jsxs(TableRow, { hover: true, children: [_jsx(TableCell, { children: channelLabel(channel) }), _jsx(TableCell, { align: "right", children: channel.presentCount.toLocaleString() }), _jsx(TableCell, { align: "right", children: channel.missingCount.toLocaleString() }), _jsx(TableCell, { children: _jsx(Extreme, { value: channel.minimum, sequence: channel.minimumSequence, onInspectSample: onInspectSample }) }), _jsx(TableCell, { children: _jsx(Extreme, { value: channel.maximum, sequence: channel.maximumSequence, onInspectSample: onInspectSample }) }), _jsx(TableCell, { align: "right", children: formatOptional(channel.mean) }), _jsx(TableCell, { align: "right", children: formatOptional(channel.median) }), _jsx(TableCell, { align: "right", children: formatOptional(channel.standardDeviation) }), showPercentiles && (_jsxs(_Fragment, { children: [_jsx(TableCell, { align: "right", children: formatOptional(channel.percentile05) }), _jsx(TableCell, { align: "right", children: formatOptional(channel.percentile25) }), _jsx(TableCell, { align: "right", children: formatOptional(channel.percentile75) }), _jsx(TableCell, { align: "right", children: formatOptional(channel.percentile95) })] }))] }, channel.channelId))) })] }) }), otherChannels.length > 0 && (_jsxs(Box, { children: [_jsx(Typography, { variant: "subtitle2", children: "Other channels" }), _jsxs(Table, { size: "small", children: [_jsx(TableHead, { children: _jsxs(TableRow, { children: [_jsx(TableCell, { children: "Channel" }), _jsx(TableCell, { children: "Type" }), _jsx(TableCell, { align: "right", children: "Valid" }), _jsx(TableCell, { align: "right", children: "Missing" }), _jsx(TableCell, { children: "Summary" })] }) }), _jsx(TableBody, { children: otherChannels.map((channel) => (_jsxs(TableRow, { hover: true, children: [_jsx(TableCell, { children: channelLabel(channel) }), _jsx(TableCell, { children: channel.valueType }), _jsx(TableCell, { align: "right", children: channel.presentCount.toLocaleString() }), _jsx(TableCell, { align: "right", children: channel.missingCount.toLocaleString() }), _jsx(TableCell, { children: renderOtherSummary(channel) })] }, channel.channelId))) })] })] })), _jsxs(Box, { children: [_jsx(Typography, { variant: "subtitle2", children: "Numeric comparison" }), _jsx(Typography, { variant: "caption", color: "text.secondary", children: "Pearson correlation where both channels have a value. 1 means they move together. \u22121 means they move in opposite directions." }), shownComparisons.length === 0 ? (_jsx(Typography, { variant: "body2", color: "text.secondary", sx: { mt: 1 }, children: "Two numeric channels in this window are needed for a comparison." })) : (_jsxs(Table, { size: "small", children: [_jsx(TableHead, { children: _jsxs(TableRow, { children: [_jsx(TableCell, { children: "Channels" }), _jsx(TableCell, { align: "right", children: "Overlap" }), _jsx(TableCell, { align: "right", children: "Correlation" })] }) }), _jsx(TableBody, { children: shownComparisons.map((pair) => (_jsxs(TableRow, { hover: true, children: [_jsxs(TableCell, { children: [pair.leftChannelName, " \u00B7 ", pair.rightChannelName] }), _jsx(TableCell, { align: "right", children: pair.overlapCount.toLocaleString() }), _jsx(TableCell, { align: "right", children: pair.correlation == null ? "—" : pair.correlation.toFixed(3) })] }, `${pair.leftChannelId}:${pair.rightChannelId}`))) })] })), analysis.comparisons.length > shownComparisons.length && (_jsxs(Typography, { variant: "caption", color: "text.secondary", children: ["Showing the ", shownComparisons.length, " strongest of ", analysis.comparisons.length, " pairs."] }))] })] }))] })] }));
}
function SamplingSection({ sampling, origin, cadenceInput, cadenceUnit, loading, onCadenceInput, onCadenceUnit, onApplyCadence, onClearCadence, onInspectSample, }) {
    const completeChannels = sampling.channelCount - sampling.missingChannels.length;
    return (_jsxs(Stack, { spacing: 1.5, children: [_jsxs(Box, { children: [_jsx(Typography, { variant: "h6", children: "Data health" }), _jsx(Typography, { variant: "body2", color: "text.secondary", children: "Recording span, observed spacing, duplicate timestamps, missing values, and gaps. Duplicate samples stay in the recording." })] }), _jsxs(Typography, { variant: "body2", children: [formatTimestamp(sampling.startTimestampNanoseconds, origin), " – ", formatTimestamp(sampling.endTimestampNanoseconds, origin), " · ", formatDuration(durationBetween(sampling.startTimestampNanoseconds, sampling.endTimestampNanoseconds)), " · ", sampling.sampleCount.toLocaleString(), " samples"] }), _jsx(Typography, { variant: "body2", children: sampling.positiveIntervalCount === 0
                    ? "No positive interval between samples."
                    : (_jsxs(_Fragment, { children: ["Observed intervals: min ", formatDuration(sampling.intervalMinimumNanoseconds), " · ", "median ", formatDuration(sampling.intervalMedianNanoseconds), " · ", "most common ", formatDuration(sampling.intervalModeNanoseconds), " (", sampling.intervalModeCount.toLocaleString(), " of ", sampling.positiveIntervalCount.toLocaleString(), ") · ", "max ", formatDuration(sampling.intervalMaximumNanoseconds)] })) }), _jsx(Typography, { variant: "body2", children: cadenceSentence(sampling) }), _jsxs(Stack, { direction: "row", spacing: 1, useFlexGap: true, sx: { flexWrap: "wrap", alignItems: "center" }, children: [_jsx(TextField, { size: "small", label: "Expected interval", value: cadenceInput, onChange: (event) => onCadenceInput(event.target.value), sx: { width: 160 } }), _jsxs(TextField, { select: true, size: "small", label: "Unit", value: cadenceUnit, onChange: (event) => onCadenceUnit(event.target.value), sx: { width: 130 }, children: [_jsx(MenuItem, { value: "ms", children: "milliseconds" }), _jsx(MenuItem, { value: "s", children: "seconds" }), _jsx(MenuItem, { value: "min", children: "minutes" })] }), _jsx(Button, { size: "small", variant: "outlined", onClick: onApplyCadence, disabled: loading, children: "Declare" }), sampling.cadenceSource === "declared" && (_jsx(Button, { size: "small", onClick: onClearCadence, disabled: loading, children: "Clear declared interval" }))] }), _jsxs(Box, { children: [_jsx(Typography, { variant: "subtitle2", children: "Duplicate timestamps" }), sampling.duplicateGroupCount === 0 ? (_jsx(Typography, { variant: "body2", color: "text.secondary", children: "No duplicate timestamps." })) : (_jsxs(_Fragment, { children: [_jsxs(Typography, { variant: "body2", color: "text.secondary", sx: { mb: 0.5 }, children: [sampling.duplicateGroupCount.toLocaleString(), " timestamps are shared by", " ", sampling.duplicateSampleCount.toLocaleString(), " samples. Each sample is kept."] }), _jsx(TableContainer, { sx: { maxHeight: 240 }, children: _jsxs(Table, { size: "small", stickyHeader: true, children: [_jsx(TableHead, { children: _jsxs(TableRow, { children: [_jsx(TableCell, { children: "Timestamp" }), _jsx(TableCell, { children: "Samples" })] }) }), _jsx(TableBody, { children: sampling.duplicates.map((group) => (_jsxs(TableRow, { hover: true, children: [_jsx(TableCell, { children: formatTimestamp(group.timestampNanoseconds, origin) }), _jsx(TableCell, { children: _jsx(SequenceList, { sequences: group.sequences, onInspectSample: onInspectSample }) })] }, group.timestampNanoseconds))) })] }) })] }))] }), _jsxs(Box, { children: [_jsx(Typography, { variant: "subtitle2", children: "Missing channel values" }), sampling.missingChannels.length === 0 ? (_jsx(Typography, { variant: "body2", color: "text.secondary", children: "Every channel has a value on every sample." })) : (_jsxs(_Fragment, { children: [_jsxs(Typography, { variant: "body2", color: "text.secondary", sx: { mb: 0.5 }, children: [completeChannels.toLocaleString(), " of ", sampling.channelCount.toLocaleString(), " channels are complete. The first missing sample opens on the recording."] }), _jsx(TableContainer, { sx: { maxHeight: 240 }, children: _jsxs(Table, { size: "small", stickyHeader: true, children: [_jsx(TableHead, { children: _jsxs(TableRow, { children: [_jsx(TableCell, { children: "Channel" }), _jsx(TableCell, { align: "right", children: "Missing" }), _jsx(TableCell, { children: "First missing" })] }) }), _jsx(TableBody, { children: sampling.missingChannels.map((channel) => (_jsxs(TableRow, { hover: true, children: [_jsx(TableCell, { children: coverageLabel(channel) }), _jsx(TableCell, { align: "right", children: channel.missingCount.toLocaleString() }), _jsx(TableCell, { children: _jsx(SequenceLink, { sequence: channel.firstSequence, onInspectSample: onInspectSample }) })] }, channel.channelId))) })] }) })] }))] }), _jsxs(Box, { children: [_jsx(Typography, { variant: "subtitle2", children: "Gaps" }), _jsxs(Typography, { variant: "caption", color: "text.secondary", children: ["Each gap opens the sample before it and the sample after it.", sampling.missingTimestampCount == null
                                ? " Missing timestamps are not counted until a cadence is confirmed or declared."
                                : ` ${sampling.missingTimestampCount.toLocaleString()} timestamps are missing at the current cadence.`] }), sampling.gapCount === 0 ? (_jsx(Typography, { variant: "body2", color: "text.secondary", sx: { mt: 0.5 }, children: "No gaps in the sample spacing." })) : (_jsx(TableContainer, { sx: { maxHeight: 280, mt: 0.5 }, children: _jsxs(Table, { size: "small", stickyHeader: true, children: [_jsx(TableHead, { children: _jsxs(TableRow, { children: [_jsx(TableCell, { children: "Before" }), _jsx(TableCell, { children: "After" }), _jsx(TableCell, { children: "Interval" }), _jsx(TableCell, { align: "right", children: "Missing timestamps" })] }) }), _jsx(TableBody, { children: sampling.gaps.map((gap) => (_jsxs(TableRow, { hover: true, children: [_jsx(TableCell, { children: _jsx(SequenceLink, { sequence: gap.beforeSequence, onInspectSample: onInspectSample }) }), _jsx(TableCell, { children: _jsx(SequenceLink, { sequence: gap.afterSequence, onInspectSample: onInspectSample }) }), _jsx(TableCell, { children: gapIntervalLabel(gap) }), _jsx(TableCell, { align: "right", children: gap.missingTimestamps == null ? "—" : gap.missingTimestamps.toLocaleString() })] }, `${gap.beforeSequence}:${gap.afterSequence}`))) })] }) }))] })] }));
}
function cadenceSentence(sampling) {
    if (sampling.cadenceSource === "declared" && sampling.cadenceNanoseconds) {
        return `Declared cadence: ${formatDuration(sampling.cadenceNanoseconds)}. Missing timestamps use this interval.`;
    }
    if (sampling.cadenceSource === "confirmed" && sampling.cadenceNanoseconds) {
        return `Confirmed cadence: ${formatDuration(sampling.cadenceNanoseconds)}, from the most common interval. Missing timestamps use this interval.`;
    }
    return "Intervals do not share one cadence, so missing timestamps are not counted. Declare an expected interval to count them.";
}
function gapIntervalLabel(gap) {
    if (gap.intervalNanoseconds.startsWith("-")) {
        return `Clock moved backward ${formatDuration(gap.intervalNanoseconds.slice(1))}`;
    }
    return formatDuration(gap.intervalNanoseconds);
}
function SequenceList({ sequences, onInspectSample, }) {
    return (_jsx(Box, { sx: { display: "flex", flexWrap: "wrap", gap: 1 }, children: sequences.map((sequence) => (_jsx(SequenceLink, { sequence: sequence, onInspectSample: onInspectSample }, sequence))) }));
}
function Extreme({ value, sequence, onInspectSample, }) {
    if (value == null)
        return _jsx("span", { children: "\u2014" });
    return (_jsxs("span", { children: [formatMeasure(value), " at ", _jsx(SequenceLink, { sequence: sequence, onInspectSample: onInspectSample })] }));
}
function startNumber(value) {
    const parsed = Number(value);
    return Number.isInteger(parsed) ? parsed : 0;
}
function endNumber(value, fallback) {
    const parsed = Number(value);
    return Number.isInteger(parsed) ? parsed : fallback;
}
function channelLabel(channel) {
    return channel.unit ? `${channel.name} (${channel.unit})` : channel.name;
}
function coverageLabel(channel) {
    return channel.unit ? `${channel.name} (${channel.unit})` : channel.name;
}
function formatMeasure(value) {
    return value.toLocaleString(undefined, { maximumFractionDigits: 3 });
}
function formatOptional(value) {
    return value == null ? "—" : formatMeasure(value);
}
function cadenceToNanoseconds(input, unit) {
    const value = Number(input);
    if (!Number.isFinite(value) || value <= 0)
        return null;
    const scale = unit === "ms" ? 1_000_000 : unit === "min" ? 60_000_000_000 : 1_000_000_000;
    const nanoseconds = Math.round(value * scale);
    if (!Number.isSafeInteger(nanoseconds) || nanoseconds <= 0)
        return null;
    return String(nanoseconds);
}
function durationBetween(start, end) {
    try {
        return (BigInt(end) - BigInt(start)).toString();
    }
    catch {
        return "0";
    }
}
function formatDuration(nanoseconds) {
    if (nanoseconds == null)
        return "—";
    let value;
    try {
        value = BigInt(nanoseconds);
    }
    catch {
        return nanoseconds;
    }
    const sign = value < 0n ? "-" : "";
    const magnitude = value < 0n ? -value : value;
    const seconds = magnitude / 1000000000n;
    const remainder = magnitude % 1000000000n;
    if (seconds === 0n) {
        const milliseconds = remainder / 1000000n;
        if (milliseconds === 0n)
            return `${sign}${remainder.toString()} ns`;
        return `${sign}${milliseconds.toString()} ms`;
    }
    if (seconds < 60n) {
        if (remainder === 0n)
            return `${sign}${seconds.toString()} s`;
        const milliseconds = (remainder / 1000000n).toString().padStart(3, "0").replace(/0+$/, "");
        return `${sign}${seconds.toString()}.${milliseconds} s`;
    }
    const minutes = seconds / 60n;
    const leftoverSeconds = seconds % 60n;
    if (minutes < 60n) {
        return leftoverSeconds === 0n
            ? `${sign}${minutes.toString()} min`
            : `${sign}${minutes.toString()} min ${leftoverSeconds.toString()} s`;
    }
    const hours = minutes / 60n;
    const leftoverMinutes = minutes % 60n;
    return leftoverMinutes === 0n
        ? `${sign}${hours.toString()} h`
        : `${sign}${hours.toString()} h ${leftoverMinutes.toString()} min`;
}
function formatTimestamp(nanoseconds, origin) {
    try {
        const value = BigInt(nanoseconds);
        if (origin === "Elapsed") {
            const negative = value < 0n;
            const magnitude = negative ? -value : value;
            const seconds = magnitude / 1000000000n;
            const fraction = (magnitude % 1000000000n)
                .toString()
                .padStart(9, "0")
                .replace(/0+$/, "");
            const body = fraction.length === 0 ? seconds.toString() : `${seconds}.${fraction}`;
            return `${negative ? "-" : ""}${body} s`;
        }
        const date = new Date(Number(value / 1000000n));
        return Number.isNaN(date.getTime()) ? nanoseconds : date.toISOString();
    }
    catch {
        return nanoseconds;
    }
}
function renderOtherSummary(channel) {
    if (channel.valueType === "Boolean") {
        return `${channel.trueCount ?? 0} true · ${channel.falseCount ?? 0} false · ${channel.changeCount ?? 0} changes`;
    }
    const mode = channel.mode == null
        ? "no mode"
        : `${channel.mode} (${channel.modeCount ?? 0})`;
    return `${channel.distinctCount ?? 0} distinct · mode ${mode} · ${channel.changeCount ?? 0} changes`;
}
function SequenceLink({ sequence, onInspectSample, }) {
    if (sequence == null)
        return _jsx("span", { children: "\u2014" });
    return (_jsxs(Button, { size: "small", sx: { minWidth: 0, p: 0, verticalAlign: "baseline" }, onClick: () => onInspectSample(sequence), children: ["#", sequence.toLocaleString()] }));
}
