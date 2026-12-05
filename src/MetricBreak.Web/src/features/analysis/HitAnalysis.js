import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useState } from "react";
import { Alert, Box, Button, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography, } from "@mui/material";
import { recordingCatalogApi } from "../recordings/recordingCatalogApi";
import { analysisApi } from "./analysisApi";
const defaultLookback = 10;
const maxLookback = 10_000;
export function EventAnalysisSection({ session, breakpointKey, sequence: sequenceOverride, title, onInspectSample, onBookmarkChange, }) {
    const sequence = sequenceOverride ?? session.currentSample?.sequence ?? 0;
    const [lookbackInput, setLookbackInput] = useState(String(defaultLookback));
    const [lookback, setLookback] = useState(defaultLookback);
    const [analysis, setAnalysis] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    useEffect(() => {
        if (session.sampleCount < 1) {
            setAnalysis(null);
            return;
        }
        let cancelled = false;
        setLoading(true);
        setError(null);
        void analysisApi.getEvent(session.sessionId, sequence, lookback)
            .then((result) => {
            if (!cancelled)
                setAnalysis(result);
        })
            .catch((err) => {
            if (cancelled)
                return;
            setAnalysis(null);
            setError(err instanceof Error ? err.message : "Unable to inspect this sample.");
        })
            .finally(() => {
            if (!cancelled)
                setLoading(false);
        });
        return () => {
            cancelled = true;
        };
    }, [session.sessionId, session.sampleCount, sequence, lookback, breakpointKey]);
    const applyLookback = () => {
        const parsed = Number(lookbackInput);
        if (!Number.isInteger(parsed) || parsed < 0 || parsed > maxLookback) {
            setError(`Enter a lookback from 0 to ${maxLookback.toLocaleString()} samples.`);
            return;
        }
        setError(null);
        setLookback(parsed);
    };
    return (_jsxs(Box, { children: [_jsx(Typography, { variant: "h6", children: title ?? "At the replay cursor" }), _jsxs(Typography, { variant: "body2", color: "text.secondary", children: ["Sample ", sequence.toLocaleString(), analysis
                        ? ` · ${formatTimestamp(analysis.eventTimestampNanoseconds, session.timestampOrigin)}`
                        : "", ". These answers follow the cursor."] }), error && _jsx(Alert, { severity: "error", sx: { mt: 1 }, children: error }), _jsxs(Stack, { direction: "row", spacing: 1, useFlexGap: true, sx: { flexWrap: "wrap", alignItems: "center", mt: 1 }, children: [_jsx(TextField, { size: "small", label: "Samples before cursor", value: lookbackInput, onChange: (event) => setLookbackInput(event.target.value), sx: { width: 180 } }), _jsx(Button, { size: "small", variant: "outlined", onClick: applyLookback, disabled: loading, children: "Update lookback" })] }), analysis && (_jsxs(Stack, { spacing: 2, sx: { mt: 2 }, children: [_jsxs(Box, { children: [_jsx(Typography, { variant: "subtitle2", children: "What changed immediately before this sample?" }), analysis.precedingSequence == null ? (_jsx(Typography, { variant: "body2", color: "text.secondary", sx: { mt: 0.5 }, children: "This is the first sample, so nothing precedes it." })) : analysis.immediateChanges.length === 0 ? (_jsxs(Typography, { variant: "body2", color: "text.secondary", sx: { mt: 0.5 }, children: ["No channel changed between", " ", _jsx(SequenceLink, { sequence: analysis.precedingSequence, onInspectSample: onInspectSample }), " ", "and this sample."] })) : (_jsxs(_Fragment, { children: [onBookmarkChange && analysis.precedingSequence != null && (_jsx(Button, { size: "small", variant: "outlined", sx: { mt: 1 }, onClick: () => {
                                            const preceding = analysis.precedingSequence;
                                            if (preceding == null)
                                                return;
                                            const summary = analysis.immediateChanges
                                                .map((change) => `${channelLabel(change.name, change.unit)}: ${formatReading(change.previous)} → ${formatReading(change.current)}`)
                                                .join("; ");
                                            onBookmarkChange({
                                                sequence: preceding,
                                                title: `Before sample ${sequence.toLocaleString()}`,
                                                annotation: summary,
                                            });
                                        }, children: "Bookmark what changed" })), _jsxs(Table, { size: "small", children: [_jsx(TableHead, { children: _jsxs(TableRow, { children: [_jsx(TableCell, { children: "Channel" }), _jsx(TableCell, { children: "Previous" }), _jsx(TableCell, { children: "At this sample" })] }) }), _jsx(TableBody, { children: analysis.immediateChanges.map((change) => (_jsxs(TableRow, { hover: true, children: [_jsx(TableCell, { children: channelLabel(change.name, change.unit) }), _jsxs(TableCell, { children: [formatReading(change.previous), " ", _jsx(SequenceLink, { sequence: change.previousSequence, onInspectSample: onInspectSample })] }), _jsxs(TableCell, { children: [formatReading(change.current), " ", _jsx(SequenceLink, { sequence: change.eventSequence, onInspectSample: onInspectSample })] })] }, change.channelId))) })] })] }))] }), _jsxs(Box, { children: [_jsx(Typography, { variant: "subtitle2", children: "Which channels moved first?" }), _jsxs(Typography, { variant: "caption", color: "text.secondary", children: ["Earliest departure from the value at sample ", analysis.lookbackStartSequence.toLocaleString(), ", through this sample. The first row moved first."] }), analysis.firstMoves.length === 0 ? (_jsx(Typography, { variant: "body2", color: "text.secondary", sx: { mt: 0.5 }, children: lookback === 0
                                    ? "Set a lookback above zero to order the lead-up."
                                    : "No channel changed in this lookback." })) : (_jsxs(Table, { size: "small", children: [_jsx(TableHead, { children: _jsxs(TableRow, { children: [_jsx(TableCell, { children: "Order" }), _jsx(TableCell, { children: "Channel" }), _jsx(TableCell, { children: "From" }), _jsx(TableCell, { children: "To" }), _jsx(TableCell, { children: "First change" })] }) }), _jsx(TableBody, { children: analysis.firstMoves.map((move, index) => (_jsxs(TableRow, { hover: true, children: [_jsx(TableCell, { children: index + 1 }), _jsx(TableCell, { children: channelLabel(move.name, move.unit) }), _jsx(TableCell, { children: formatReading(move.baseline) }), _jsx(TableCell, { children: formatReading(move.value) }), _jsx(TableCell, { children: _jsx(SequenceLink, { sequence: move.firstChangeSequence, onInspectSample: onInspectSample }) })] }, move.channelId))) })] }))] }), _jsxs(Box, { children: [_jsx(Typography, { variant: "subtitle2", children: "State of all channels at this sample" }), _jsxs(Table, { size: "small", children: [_jsx(TableHead, { children: _jsxs(TableRow, { children: [_jsx(TableCell, { children: "Channel" }), _jsx(TableCell, { children: "Value" }), _jsx(TableCell, { children: "Sample" })] }) }), _jsx(TableBody, { children: analysis.states.map((state) => (_jsxs(TableRow, { hover: true, children: [_jsx(TableCell, { children: channelLabel(state.name, state.unit) }), _jsx(TableCell, { children: formatReading(state.value) }), _jsx(TableCell, { children: _jsx(SequenceLink, { sequence: state.sequence, onInspectSample: onInspectSample }) })] }, state.channelId))) })] })] }), _jsxs(Box, { children: [_jsx(Typography, { variant: "subtitle2", children: "Did this condition persist?" }), _jsx(Typography, { variant: "caption", color: "text.secondary", children: "Length of the run that contains this sample. Open the start sample to jump to where the condition became true." }), analysis.conditionRuns.length === 0 ? (_jsx(Typography, { variant: "body2", color: "text.secondary", sx: { mt: 0.5 }, children: "No breakpoints are configured." })) : (_jsxs(Table, { size: "small", children: [_jsx(TableHead, { children: _jsxs(TableRow, { children: [_jsx(TableCell, { children: "Breakpoint" }), _jsx(TableCell, { children: "At this sample" }), _jsx(TableCell, { children: "Run" })] }) }), _jsx(TableBody, { children: analysis.conditionRuns.map((run) => (_jsxs(TableRow, { hover: true, children: [_jsx(TableCell, { children: run.label }), _jsxs(TableCell, { children: [run.matchesAtEvent ? "Holds" : "Does not hold", run.isEnabled ? "" : " · disabled"] }), _jsx(TableCell, { children: renderRun(run, onInspectSample) })] }, run.breakpointId))) })] }))] })] }))] }));
}
export function RecordingComparisonSection({ session, onInspectSample, }) {
    const [recordings, setRecordings] = useState([]);
    const [catalogLoaded, setCatalogLoaded] = useState(false);
    const [referenceId, setReferenceId] = useState("");
    const [comparison, setComparison] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    useEffect(() => {
        let cancelled = false;
        setCatalogLoaded(false);
        void recordingCatalogApi.list()
            .then((response) => {
            if (!cancelled)
                setRecordings(response.recordings);
        })
            .catch((err) => {
            if (!cancelled) {
                setError(err instanceof Error ? err.message : "Unable to list recordings.");
            }
        })
            .finally(() => {
            if (!cancelled)
                setCatalogLoaded(true);
        });
        return () => {
            cancelled = true;
        };
    }, [session.recordingId]);
    useEffect(() => {
        setComparison(null);
        setReferenceId("");
        setError(null);
    }, [session.sessionId]);
    const choices = recordings.filter((item) => item.recordingId !== session.recordingId);
    const compare = () => {
        if (!referenceId)
            return;
        setLoading(true);
        setError(null);
        void analysisApi.compareRecording(session.sessionId, referenceId)
            .then((result) => setComparison(result))
            .catch((err) => {
            setComparison(null);
            setError(err instanceof Error ? err.message : "Unable to compare recordings.");
        })
            .finally(() => setLoading(false));
    };
    const mismatches = comparison?.channels.filter((channel) => channel.mismatchCount > 0) ?? [];
    const matches = (comparison?.channels.length ?? 0) - mismatches.length;
    return (_jsxs(Box, { children: [_jsx(Typography, { variant: "h6", children: "Compare with a known-good recording" }), _jsx(Typography, { variant: "body2", color: "text.secondary", children: "Channels with the same name are aligned by sample number. A difference opens that sample on this recording." }), error && _jsx(Alert, { severity: "error", sx: { mt: 1 }, children: error }), !catalogLoaded ? null : choices.length === 0 ? (_jsx(Typography, { variant: "body2", color: "text.secondary", sx: { mt: 1 }, children: "Import another recording to use it as the known-good reference." })) : (_jsxs(Stack, { direction: "row", spacing: 1, useFlexGap: true, sx: { flexWrap: "wrap", alignItems: "center", mt: 1 }, children: [_jsx(TextField, { select: true, size: "small", label: "Known-good recording", value: referenceId, onChange: (event) => setReferenceId(event.target.value), sx: { minWidth: 260 }, children: choices.map((item) => (_jsxs(MenuItem, { value: item.recordingId, children: [item.name, " \u00B7 ", item.sampleCount.toLocaleString(), " samples"] }, item.recordingId))) }), _jsx(Button, { size: "small", variant: "contained", onClick: compare, disabled: !referenceId || loading, children: "Compare" })] })), comparison && (_jsxs(Box, { sx: { mt: 1.5 }, children: [_jsxs(Typography, { variant: "body2", children: ["Compared the first ", comparison.comparedSampleCount.toLocaleString(), " samples", " ", "of ", comparison.referenceName, ". This recording has ", comparison.subjectSampleCount.toLocaleString(), " samples. The known-good recording has ", comparison.referenceSampleCount.toLocaleString(), ".", " ", matches === comparison.channels.length
                                ? "Every shared channel matches."
                                : `${matches.toLocaleString()} shared ${matches === 1 ? "channel matches" : "channels match"}.`] }), comparison.onlyInSubject.length > 0 && (_jsxs(Typography, { variant: "body2", color: "text.secondary", children: ["Only in this recording: ", comparison.onlyInSubject.join(", ")] })), comparison.onlyInReference.length > 0 && (_jsxs(Typography, { variant: "body2", color: "text.secondary", children: ["Only in the known-good recording: ", comparison.onlyInReference.join(", ")] })), mismatches.length > 0 && (_jsxs(Table, { size: "small", children: [_jsx(TableHead, { children: _jsxs(TableRow, { children: [_jsx(TableCell, { children: "Channel" }), _jsx(TableCell, { align: "right", children: "Mismatches" }), _jsx(TableCell, { children: "First difference" }), _jsx(TableCell, { align: "right", children: "Largest numeric gap" })] }) }), _jsx(TableBody, { children: mismatches.map((channel) => (_jsxs(TableRow, { hover: true, children: [_jsx(TableCell, { children: channelLabel(channel.name, channel.unit) }), _jsxs(TableCell, { align: "right", children: [channel.mismatchCount.toLocaleString(), " / ", channel.comparedCount.toLocaleString()] }), _jsx(TableCell, { children: _jsx(SequenceLink, { sequence: channel.firstMismatchSequence, onInspectSample: onInspectSample }) }), _jsx(TableCell, { align: "right", children: channel.maxAbsoluteDelta == null
                                                ? "—"
                                                : (_jsxs(_Fragment, { children: [channel.maxAbsoluteDelta.toLocaleString(), " at ", _jsx(SequenceLink, { sequence: channel.maxAbsoluteDeltaSequence, onInspectSample: onInspectSample })] })) })] }, channel.channelId))) })] }))] }))] }));
}
function renderRun(run, onInspectSample) {
    if (!run.matchesAtEvent || run.sampleCount == null || run.startSequence == null || run.endSequence == null) {
        return "—";
    }
    const span = formatSpan(run.sampleCount, run.durationNanoseconds);
    if (run.startSequence === run.endSequence) {
        return (_jsxs(_Fragment, { children: [span, " · ", _jsx(SequenceLink, { sequence: run.startSequence, onInspectSample: onInspectSample })] }));
    }
    return (_jsxs(_Fragment, { children: [span, " · ", _jsx(SequenceLink, { sequence: run.startSequence, onInspectSample: onInspectSample }), "–", _jsx(SequenceLink, { sequence: run.endSequence, onInspectSample: onInspectSample })] }));
}
function formatSpan(samples, nanoseconds) {
    const sampleLabel = samples === 1 ? "1 sample" : `${samples.toLocaleString()} samples`;
    const duration = nanoseconds ? formatDuration(nanoseconds) : "";
    return duration.length === 0 ? sampleLabel : `${sampleLabel} · ${duration}`;
}
function formatDuration(nanoseconds) {
    let value;
    try {
        value = BigInt(nanoseconds);
    }
    catch {
        return "";
    }
    if (value <= 0n)
        return "";
    const seconds = value / 1000000000n;
    const millis = (value % 1000000000n) / 1000000n;
    if (seconds < 10n) {
        if (millis === 0n)
            return `${seconds}s`;
        const fraction = millis.toString().padStart(3, "0").replace(/0+$/, "");
        return `${seconds}.${fraction}s`;
    }
    if (seconds < 60n)
        return `${seconds}s`;
    const minutes = seconds / 60n;
    const remainder = seconds % 60n;
    if (minutes < 60n)
        return remainder === 0n ? `${minutes}m` : `${minutes}m ${remainder}s`;
    const hours = minutes / 60n;
    const mins = minutes % 60n;
    return mins === 0n ? `${hours}h` : `${hours}h ${mins}m`;
}
function formatReading(reading) {
    if (reading.valueType === "Numeric") {
        return reading.numericValue == null || !Number.isFinite(reading.numericValue)
            ? "N/A"
            : reading.numericValue.toLocaleString();
    }
    if (reading.valueType === "Boolean")
        return reading.booleanValue ? "True" : "False";
    if (reading.valueType === "Categorical")
        return reading.text ?? "N/A";
    return "N/A";
}
function channelLabel(name, unit) {
    const trimmed = unit?.trim();
    return trimmed ? `${name} (${trimmed})` : name;
}
function formatTimestamp(nanoseconds, origin) {
    try {
        const value = BigInt(nanoseconds);
        if (origin === "Elapsed") {
            const negative = value < 0n;
            const magnitude = negative ? -value : value;
            const seconds = magnitude / 1000000000n;
            return `${negative ? "-" : ""}${seconds.toString()} s`;
        }
        const date = new Date(Number(value / 1000000n));
        return Number.isNaN(date.getTime()) ? nanoseconds : date.toISOString();
    }
    catch {
        return nanoseconds;
    }
}
function SequenceLink({ sequence, onInspectSample, }) {
    if (sequence == null)
        return _jsx("span", { children: "\u2014" });
    return (_jsxs(Button, { size: "small", sx: { minWidth: 0, p: 0, verticalAlign: "baseline" }, onClick: () => onInspectSample(sequence), children: ["#", sequence.toLocaleString()] }));
}
