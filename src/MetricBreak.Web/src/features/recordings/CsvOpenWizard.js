import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useRef, useState } from "react";
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, InputLabel, MenuItem, Select, Stack, Step, StepLabel, Stepper, Typography, } from "@mui/material";
import BugReportOutlinedIcon from "@mui/icons-material/BugReportOutlined";
import PlayArrowOutlinedIcon from "@mui/icons-material/PlayArrowOutlined";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import { ChannelSelectionPanel } from "./ChannelSelectionPanel";
import { BreakpointPanel } from "./BreakpointPanel";
import { isCsvFile, recordingApi, TIMESTAMP_FORMATS, } from "./recordingApi";
const steps = ["Channels", "Breakpoints", "Debug or run"];
export function CsvOpenWizard({ open, initialFile, confirmTimestamp, guide = false, sessionReady, channels, selectedChannelIds, onSelectionChange, breakpoints, compositeBreakpoints, breakpointBusy, breakpointError, onAddBreakpoint, onAddComposite, onSetBreakpointEnabled, onDeleteBreakpoint, onImported, onClose, onFinish, }) {
    const [file, setFile] = useState(null);
    const [phase, setPhase] = useState("pick");
    const [step, setStep] = useState(0);
    const [preview, setPreview] = useState(null);
    const [columnIndex, setColumnIndex] = useState("");
    const [format, setFormat] = useState("");
    const [error, setError] = useState("");
    const [warnings, setWarnings] = useState([]);
    const [created, setCreated] = useState(null);
    const [seenOpen, setSeenOpen] = useState(open);
    const [launchId, setLaunchId] = useState(0);
    const requestRef = useRef(0);
    const importingRef = useRef(false);
    const onImportedRef = useRef(onImported);
    useEffect(() => {
        onImportedRef.current = onImported;
    }, [onImported]);
    if (open !== seenOpen) {
        setSeenOpen(open);
        if (open) {
            setFile(initialFile);
            setPhase(initialFile ? "reading" : "pick");
            setStep(0);
            setPreview(null);
            setColumnIndex("");
            setFormat("");
            setError("");
            setWarnings([]);
            setCreated(null);
            if (initialFile)
                setLaunchId((id) => id + 1);
        }
    }
    const stillCurrent = (request) => request === requestRef.current;
    async function commitImport(selected, mapping, request) {
        if (importingRef.current || !stillCurrent(request))
            return;
        importingRef.current = true;
        setPhase("importing");
        setError("");
        setWarnings([]);
        try {
            const session = await recordingApi.importCsv(selected, mapping);
            if (!stillCurrent(request))
                return;
            const loaded = await onImportedRef.current(session);
            if (!stillCurrent(request))
                return;
            if (!loaded) {
                setError("The file was imported, but the session could not be opened.");
                setPhase("failed");
                return;
            }
            setCreated(session);
            setWarnings(session.warnings ?? []);
            setPhase("setup");
            setStep(0);
        }
        catch (err) {
            if (!stillCurrent(request))
                return;
            setError(err instanceof Error ? err.message : "Unable to import recording.");
            setPhase("timestamp");
        }
        finally {
            importingRef.current = false;
        }
    }
    async function readFile(selected, request, confirm) {
        let nextPreview = null;
        setWarnings([]);
        try {
            nextPreview = await recordingApi.previewTimestamp(selected);
            if (!stillCurrent(request))
                return;
            setPreview(nextPreview);
            setColumnIndex(nextPreview.suggestedColumnIndex);
            setFormat(nextPreview.suggestedFormat);
            const detected = !nextPreview.ambiguous
                && nextPreview.suggestedFormat.trim().length > 0
                && Number.isInteger(nextPreview.suggestedColumnIndex);
            if (detected && !confirm) {
                await commitImport(selected, {
                    columnIndex: nextPreview.suggestedColumnIndex,
                    format: nextPreview.suggestedFormat,
                }, request);
                return;
            }
            setPhase("timestamp");
        }
        catch (err) {
            if (!stillCurrent(request))
                return;
            setError(err instanceof Error ? err.message : "Unable to read the CSV.");
            setPhase(nextPreview ? "timestamp" : "failed");
        }
    }
    async function reloadPreview(mapping) {
        if (!file)
            return;
        const request = requestRef.current;
        setPhase("reading");
        setError("");
        try {
            const next = await recordingApi.previewTimestamp(file, mapping);
            if (!stillCurrent(request))
                return;
            setPreview(next);
            setPhase("timestamp");
        }
        catch (err) {
            if (!stillCurrent(request))
                return;
            setError(err instanceof Error ? err.message : "Unable to read the timestamp column.");
            setPhase("timestamp");
        }
    }
    useEffect(() => {
        if (!open || !initialFile || launchId === 0)
            return;
        const request = ++requestRef.current;
        void readFile(initialFile, request, confirmTimestamp);
        // readFile is recreated each render and reads the latest setters.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, initialFile, launchId, confirmTimestamp]);
    const busy = phase === "reading" || phase === "importing";
    const imported = phase === "setup" || created !== null;
    const breakpointCount = breakpoints.length + compositeBreakpoints.length;
    const canContinueChannels = channels.length === 0 || selectedChannelIds.length > 0;
    function requestClose() {
        if (busy)
            return;
        requestRef.current += 1;
        onClose(imported);
    }
    function chooseFile(selected) {
        if (!selected)
            return;
        if (!isCsvFile(selected)) {
            setFile(selected);
            setError("Choose a .csv file.");
            setPhase("failed");
            return;
        }
        const request = ++requestRef.current;
        setFile(selected);
        setPhase("reading");
        setError("");
        setPreview(null);
        setCreated(null);
        setStep(0);
        void readFile(selected, request, confirmTimestamp);
    }
    const title = file ? file.name : "Open a CSV";
    return (_jsxs(Dialog, { open: open, onClose: (_, reason) => {
            if (reason === "backdropClick" || busy)
                return;
            requestClose();
        }, fullWidth: true, maxWidth: "md", children: [_jsxs(DialogTitle, { sx: { pb: 1 }, children: [_jsx(Typography, { variant: "h6", component: "div", noWrap: true, title: title, children: title }), _jsx(Typography, { variant: "body2", color: "text.secondary", children: "Set up the recording, then debug it or run it." })] }), _jsxs(DialogContent, { sx: {
                    display: "flex",
                    flexDirection: "column",
                    gap: 2,
                }, children: [_jsx(Stepper, { activeStep: phase === "setup" ? step : -1, children: steps.map((label) => (_jsx(Step, { children: _jsx(StepLabel, { children: label }) }, label))) }), error && _jsx(Alert, { severity: "error", children: error }), warnings.length > 0 && (_jsx(Alert, { severity: "warning", children: warnings.map((warning, index) => (_jsx(Typography, { variant: "body2", children: warning }, index))) })), phase === "pick" && (_jsxs(Stack, { spacing: 1.5, sx: { alignItems: "flex-start", pt: 1 }, children: [_jsx(Typography, { variant: "body2", color: "text.secondary", children: "Choose a CSV. You will pick channels, add breakpoints, then debug or run." }), _jsxs(Button, { component: "label", variant: "contained", startIcon: _jsx(UploadFileIcon, {}), children: ["Choose CSV", _jsx("input", { type: "file", accept: ".csv,text/csv", hidden: true, onChange: (event) => {
                                            const selected = event.target.files?.[0] ?? null;
                                            event.target.value = "";
                                            chooseFile(selected);
                                        } })] })] })), (phase === "reading" || phase === "importing") && (_jsxs(Stack, { spacing: 1.5, sx: { alignItems: "center", justifyContent: "center", flex: 1 }, children: [_jsx(CircularProgress, { size: 32 }), _jsx(Typography, { variant: "body2", color: "text.secondary", children: phase === "importing" ? "Importing the recording…" : "Reading the CSV…" })] })), phase === "failed" && (_jsxs(Stack, { direction: "row", spacing: 1, sx: { alignItems: "center" }, children: [_jsx(Button, { variant: "contained", onClick: () => {
                                    if (!file)
                                        return;
                                    chooseFile(file);
                                }, disabled: !file || !isCsvFile(file), children: "Try again" }), _jsxs(Button, { component: "label", variant: "outlined", children: ["Choose another CSV", _jsx("input", { type: "file", accept: ".csv,text/csv", hidden: true, onChange: (event) => {
                                            const selected = event.target.files?.[0] ?? null;
                                            event.target.value = "";
                                            chooseFile(selected);
                                        } })] })] })), phase === "timestamp" && preview && columnIndex !== "" && (_jsxs(Stack, { spacing: 2, children: [preview.ambiguous && (_jsx(Alert, { severity: "info", children: "Several timestamp mappings fit this file. Confirm the column and format." })), preview.note && _jsx(Alert, { severity: "warning", children: preview.note }), !preview.ambiguous && !preview.note && (_jsx(Typography, { variant: "body2", color: "text.secondary", children: "Confirm the timestamp column, then continue to channel selection." })), _jsxs(FormControl, { size: "small", fullWidth: true, disabled: busy, children: [_jsx(InputLabel, { id: "wizard-timestamp-column-label", children: "Timestamp column" }), _jsx(Select, { labelId: "wizard-timestamp-column-label", label: "Timestamp column", value: columnIndex, onChange: (event) => {
                                            const next = Number(event.target.value);
                                            setColumnIndex(next);
                                            if (format)
                                                void reloadPreview({ columnIndex: next, format });
                                        }, children: preview.columns.map((column) => (_jsx(MenuItem, { value: column.index, children: column.name }, column.index))) })] }), _jsxs(FormControl, { size: "small", fullWidth: true, disabled: busy, children: [_jsx(InputLabel, { id: "wizard-timestamp-format-label", children: "Timestamp format" }), _jsx(Select, { labelId: "wizard-timestamp-format-label", label: "Timestamp format", value: format, onChange: (event) => {
                                            const next = event.target.value;
                                            setFormat(next);
                                            void reloadPreview({ columnIndex, format: next });
                                        }, children: TIMESTAMP_FORMATS.map((item) => (_jsx(MenuItem, { value: item.value, children: item.label }, item.value))) })] }), _jsxs(Stack, { spacing: 0.5, children: [_jsx(Typography, { variant: "caption", color: "text.secondary", children: "Normalized preview" }), preview.preview.map((row) => (_jsxs(Typography, { variant: "body2", children: [row.raw, " \u2192 ", row.normalized] }, row.sampleIndex)))] })] })), phase === "setup" && !sessionReady && (_jsxs(Stack, { spacing: 1.5, sx: { alignItems: "center", justifyContent: "center", flex: 1 }, children: [_jsx(CircularProgress, { size: 32 }), _jsx(Typography, { variant: "body2", color: "text.secondary", children: "Loading channels\u2026" })] })), phase === "setup" && sessionReady && step === 0 && (_jsxs(Stack, { spacing: 1, sx: { flex: 1, minHeight: 0 }, children: [_jsxs(Typography, { variant: "body2", color: "text.secondary", children: [guide
                                        ? "Select Pressure and Rate. Pressure holds at 100, then steps to 200. Rate stays at 10."
                                        : "Select the channels to display.", created
                                        ? ` This file has ${created.sampleCount.toLocaleString()} samples and ${channels.length} channels.`
                                        : ""] }), _jsx(Box, { sx: { height: 340, minHeight: 0 }, children: _jsx(ChannelSelectionPanel, { channels: channels, selectedChannelIds: selectedChannelIds, onSelectionChange: onSelectionChange, showAxisControls: false }) })] })), phase === "setup" && sessionReady && step === 1 && (_jsxs(Stack, { spacing: 1, sx: { flex: 1, minHeight: 0 }, children: [_jsx(Typography, { variant: "body2", color: "text.secondary", children: guide
                                    ? "Add a breakpoint on Pressure, operator >, threshold 150. Run will stop where pressure steps from 100 to 200. You can also add it after setup."
                                    : "Add breakpoints if playback should stop on a value, a change, or missing data. This step can be skipped." }), _jsx(Box, { sx: { height: 340, overflow: "auto" }, children: _jsx(BreakpointPanel, { breakpoints: breakpoints, compositeBreakpoints: compositeBreakpoints, channels: channels, loading: false, busy: breakpointBusy, error: breakpointError, onAdd: onAddBreakpoint, onAddComposite: onAddComposite, onSetEnabled: onSetBreakpointEnabled, onDelete: onDeleteBreakpoint, emptyMessage: "No breakpoints yet. Add one, or continue and add them later." }) })] })), phase === "setup" && sessionReady && step === 2 && (_jsxs(Stack, { spacing: 1.5, children: [guide && breakpointCount > 0 && (_jsx(Typography, { variant: "body2", color: "text.secondary", children: "Choose Run. It jumps to the first sample where Pressure is above 150. Then inspect what changed, bookmark it, and save the investigation." })), guide && breakpointCount === 0 && (_jsx(Typography, { variant: "body2", color: "text.secondary", children: "Go back and add Pressure > 150, or add it later with Add breakpoint. Then use Continue replay to find the hit." })), _jsxs(Typography, { variant: "body2", color: "text.secondary", children: [selectedChannelIds.length, " ", selectedChannelIds.length === 1 ? "channel" : "channels", " selected.", " ", breakpointCount === 0
                                        ? "No breakpoints yet, so a run plays straight through."
                                        : `${breakpointCount} ${breakpointCount === 1 ? "breakpoint" : "breakpoints"} will stop the run at the first hit.`] }), _jsxs(Stack, { direction: { xs: "column", sm: "row" }, spacing: 1.5, children: [_jsx(Button, { variant: "outlined", onClick: () => onFinish("debug"), disabled: breakpointBusy, sx: {
                                            flex: 1,
                                            justifyContent: "flex-start",
                                            alignItems: "flex-start",
                                            textAlign: "left",
                                            py: 2,
                                            px: 2,
                                        }, children: _jsxs(Stack, { spacing: 0.75, children: [_jsxs(Stack, { direction: "row", spacing: 1, sx: { alignItems: "center" }, children: [_jsx(BugReportOutlinedIcon, { color: "primary" }), _jsx(Typography, { variant: "subtitle1", sx: { fontWeight: 700 }, children: "Debug" })] }), _jsx(Typography, { variant: "body2", color: "text.secondary", children: "Open the recording paused. Step through samples and stop on breakpoints yourself." })] }) }), _jsx(Button, { variant: "outlined", onClick: () => onFinish("run"), disabled: breakpointBusy, sx: {
                                            flex: 1,
                                            justifyContent: "flex-start",
                                            alignItems: "flex-start",
                                            textAlign: "left",
                                            py: 2,
                                            px: 2,
                                        }, children: _jsxs(Stack, { spacing: 0.75, children: [_jsxs(Stack, { direction: "row", spacing: 1, sx: { alignItems: "center" }, children: [_jsx(PlayArrowOutlinedIcon, { color: "primary" }), _jsx(Typography, { variant: "subtitle1", sx: { fontWeight: 700 }, children: "Run" })] }), _jsx(Typography, { variant: "body2", color: "text.secondary", children: breakpointCount === 0
                                                        ? "Play from the start."
                                                        : "Jump from the start to the first breakpoint hit." })] }) })] })] }))] }), _jsxs(DialogActions, { children: [_jsx(Button, { onClick: requestClose, disabled: busy, children: imported ? "Close" : "Cancel" }), phase === "timestamp" && (_jsx(Button, { variant: "contained", disabled: !file || !preview || columnIndex === "" || !format || error !== "", onClick: () => {
                            if (!file || columnIndex === "" || !format)
                                return;
                            void commitImport(file, { columnIndex, format }, requestRef.current);
                        }, children: "Continue" })), phase === "setup" && sessionReady && step > 0 && (_jsx(Button, { onClick: () => setStep((current) => current - 1), disabled: breakpointBusy, children: "Back" })), phase === "setup" && sessionReady && step < 2 && (_jsx(Button, { variant: "contained", disabled: step === 0 && !canContinueChannels, onClick: () => setStep((current) => current + 1), children: "Continue" }))] })] }));
}
