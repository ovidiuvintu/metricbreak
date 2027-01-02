import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { releaseReplaySession } from "./sessionLifecycle";
import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Checkbox,
  FormControlLabel,
  TextField,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Step,
  StepLabel,
  Stepper,
  Typography,
} from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import BugReportOutlinedIcon from "@mui/icons-material/BugReportOutlined";
import PlayArrowOutlinedIcon from "@mui/icons-material/PlayArrowOutlined";
import UploadFileIcon from "@mui/icons-material/UploadFile";

import { CalculatedChannelEditor } from "./CalculatedChannelEditor";
import { describeCalculation, type CalculatedChannel } from "./calculatedChannels";
import { SeparateTimeColumnSelect } from "./SeparateTimeColumnSelect";
import { ChannelMappingEditor } from "./ChannelMappingEditor";
import { effectiveChannelMappings, mappedChannelNames, mappingValidationError, type CsvChannelMapping } from "./channelMappings";
import { csvMappingApi, type SaveCsvMappingRequest } from "./csvMappingApi";
import { ChannelSelectionPanel } from "./ChannelSelectionPanel";
import { BreakpointPanel } from "./BreakpointPanel";
import {
  isCsvFile,
  recordingApi,
  TIMESTAMP_FORMATS,
  makeTimestampMapping,
  type TimestampMapping,
  type TimestampPreview,
} from "./recordingApi";
import type { CreateSessionResponse, WellMatchResult } from "./recordingTypes";
import type { ChannelMetadata } from "./channelMetadata";
import { breakpointApi, type Breakpoint, type CompositeBreakpoint } from "./breakpointApi";
import { bindPresetBreakpoints, parseForensicsPreset, type ForensicsPreset } from "./forensicsPreset";

import { useWellIdentity } from "./useWellIdentity";
import { identityConflict, identityReady, createTreatmentMetadata, type TreatmentMetadataDraft } from "./treatmentMetadata";
import { recordingCatalogApi } from "./recordingCatalogApi";

const steps = ["Channels", "Breakpoints", "Debug or run"] as const;

type Phase = "pick" | "reading" | "timestamp" | "importing" | "setup" | "failed";

export type CsvWizardFinish = "investigate" | "debug" | "run";

interface CsvOpenWizardProps {
  open: boolean;
  treatmentWell?: { projectId: string; name: string };
  initialFile: File | null;
  /** When true, always confirm the timestamp column before the three setup steps. */
  confirmTimestamp: boolean;
  /** The built-in first investigation, with instructions for its planted pressure step. */
  guide?: boolean;
  sessionReady: boolean;
  channels: ChannelMetadata[];
  selectedChannelIds: string[];
  onSelectionChange: (ids: string[]) => void;
  breakpoints: Breakpoint[];
  compositeBreakpoints: CompositeBreakpoint[];
  breakpointBusy: boolean;
  breakpointError: string | null;
  onAddBreakpoint: () => void;
  onAddComposite: () => void;
  onSetBreakpointEnabled: (breakpointId: string, isEnabled: boolean) => void;
  onDeleteBreakpoint: (breakpointId: string) => void;
  onImported: (session: CreateSessionResponse, keepUnassigned?: boolean) => Promise<boolean>;
  /** Quick-open completes on successful import instead of requiring setup steps. */
  onQuickOpened?: (session: CreateSessionResponse, warnings: string[], match: WellMatchResult | null, hasPreset: boolean) => void;
  onClose: (imported: boolean) => void;
  onFinish: (mode: CsvWizardFinish) => Promise<void>;
}

export function CsvOpenWizard({
  open,
  initialFile,
  treatmentWell,
  confirmTimestamp,
  guide = false,
  sessionReady,
  channels,
  selectedChannelIds,
  onSelectionChange,
  breakpoints,
  compositeBreakpoints,
  breakpointBusy,
  breakpointError,
  onAddBreakpoint,
  onAddComposite,
  onSetBreakpointEnabled,
  onDeleteBreakpoint,
  onImported,
  onQuickOpened,
  onClose,
  onFinish,
}: CsvOpenWizardProps) {
  const domainText = useDomainText();
  const identity = useWellIdentity(open, treatmentWell?.projectId);
  const expectedApi = identity?.identity?.apiUwi ?? null;
  const [metadata, setMetadata] = useState<TreatmentMetadataDraft | null>(null);
  const [keepUnassigned, setKeepUnassigned] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>("pick");
  const [step, setStep] = useState(0);
  const [preview, setPreview] = useState<TimestampPreview | null>(null);
  const match = preview?.wellMatch;
  const activeWellEligible = !!match && (match.status === "Unassigned"
    || (match.status === "Matched" && match.suggestedWell?.projectId === treatmentWell?.projectId));
  const assignToActiveWell = Boolean(treatmentWell && !keepUnassigned && activeWellEligible);
  const [columnIndex, setColumnIndex] = useState<number | "">("");
  const [timeColumnIndex, setTimeColumnIndex] = useState<number | "">("");
  const [format, setFormat] = useState("");
  const [saveMapping, setSaveMapping] = useState(false);
  const [channelMappings, setChannelMappings] = useState<CsvChannelMapping[]>([]);
  const [mappingName, setMappingName] = useState("");
  const [error, setError] = useState("");
  const [calculations, setCalculations] = useState<CalculatedChannel[]>([]);
  const [preset, setPreset] = useState<ForensicsPreset | null>(null);
  const [presetError, setPresetError] = useState("");
  const [presetLoading, setPresetLoading] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [finishing, setFinishing] = useState(false);
  const [created, setCreated] = useState<CreateSessionResponse | null>(null);
  const [seenOpen, setSeenOpen] = useState(open);
  const [launchId, setLaunchId] = useState(0);

  const requestRef = useRef(0);
  const importingRef = useRef(false);
  const onImportedRef = useRef(onImported);

  useEffect(() => {
    onImportedRef.current = onImported;
  }, [onImported]);

  useEffect(() => {
    if (!open) requestRef.current++;
    return () => { requestRef.current++; };
  }, [open]);

  if (open !== seenOpen) {
    setSeenOpen(open);
    if (open) {
      setFile(initialFile);
      setMetadata(null);
      setKeepUnassigned(false);
      setPhase(initialFile ? "reading" : "pick");
      setStep(0);
      setPreview(null);
      setColumnIndex("");
      setTimeColumnIndex("");
      setFormat("");
      setSaveMapping(false);
      setChannelMappings([]);
      setMappingName("");
      setError("");
      setWarnings([]);
      setCalculations([]);
      setPreset(null);
      setPresetError("");
      setPresetLoading(false);
      setCreated(null);
      if (initialFile) setLaunchId((id) => id + 1);
    }
  }

  const stillCurrent = (request: number) => request === requestRef.current;

  async function commitImport(
    selected: File,
    mapping: TimestampMapping,
    request: number,
    definitions: CalculatedChannel[] = [],
    selectedPreset: ForensicsPreset | null = null,
    mappingToSave?: SaveCsvMappingRequest,
    mapped: CsvChannelMapping[] = [],
    quickMatch: WellMatchResult | null = null,
  ) {
    if (importingRef.current || !stillCurrent(request)) return;
    if (treatmentWell && assignToActiveWell && (!metadata?.treatmentName.trim() || (!identity?.identity || !identityReady(metadata, treatmentWell.name, expectedApi)))) return;
    importingRef.current = true;
    setPhase("importing");
    setError("");
    setWarnings([]);
    try {
      const session = await (mapped.length
        ? recordingApi.importCsv(selected, mapping, definitions, mapped)
        : recordingApi.importCsv(selected, mapping, definitions));
      if (!stillCurrent(request)) {
        void releaseReplaySession(session.sessionId);
        return;
      }
      if (selectedPreset) {
        try {
          const importedChannels = await recordingApi.getChannels(session.sessionId);
          const rules = bindPresetBreakpoints(selectedPreset, importedChannels);
          for (const rule of rules) {
            if (!stillCurrent(request)) throw new Error("Preset import cancelled.");
            if (rule.logicalOperator) {
              await breakpointApi.createComposite(session.sessionId, {
                logicalOperator: rule.logicalOperator, conditions: rule.conditions,
              });
            } else {
              await breakpointApi.create(session.sessionId, rule.conditions[0]);
            }
          }
        } catch (failure) {
          // Do not adopt a partially configured session. The API retains the
          // imported recording in its catalog, as for other abandoned imports.
          await releaseReplaySession(session.sessionId);
          throw failure;
        }
        if (!stillCurrent(request)) {
          void releaseReplaySession(session.sessionId);
          return;
        }
      }
      const importWarnings = [...(session.warnings ?? [])];
      if (treatmentWell && assignToActiveWell && metadata) {
        try {
          await recordingCatalogApi.registerTreatment(treatmentWell.projectId, session.recordingId, {
            treatmentName: metadata.treatmentName.trim(),
            stageNumber: metadata.stageNumber.trim() || null,
            wellName: metadata.wellName.trim() || null,
            apiUwi: metadata.apiUwi.trim() || null,
            detectionSource: metadata.detectionSource,
            wellConflictConfirmed: metadata.wellConflictConfirmed,
            detectedWellName: metadata.detectedWellName || null, detectedApiUwi: metadata.detectedApiUwi || null,
            overrideReason: metadata.overrideReason.trim() || null,
          });
        } catch (failure) {
          await releaseReplaySession(session.sessionId);
          throw failure;
        }
      }
      if (!stillCurrent(request)) {
        void releaseReplaySession(session.sessionId);
        return;
      }
      const loaded = onQuickOpened || (treatmentWell && !assignToActiveWell)
        ? await onImportedRef.current(session, true)
        : await onImportedRef.current(session);
      if (!stillCurrent(request)) return;
      if (!loaded) {
        setError(domainText("The file was imported, but the recording could not be opened."));
        setPhase("failed");
        return;
      }
      if (mappingToSave) {
        try {
          await csvMappingApi.save(mappingToSave);
        } catch (failure) {
          importWarnings.push(`${domainText("Recording opened, but the CSV mapping could not be saved: ")}${failure instanceof Error ? failure.message : "Unknown error"}`);
        }
      }
      if (!stillCurrent(request)) return;
      if (onQuickOpened) {
        onQuickOpened(session, importWarnings, quickMatch, selectedPreset !== null);
        return;
      }
      setCreated(session);
      setWarnings(importWarnings);
      setPhase("setup");
      setStep(0);
    } catch (err) {
      if (!stillCurrent(request)) return;
      setError(err instanceof Error ? err.message : domainText("Unable to import recording."));
      setPhase("timestamp");
    } finally {
      importingRef.current = false;
    }
  }

  async function readFile(selected: File, request: number, confirm: boolean) {
    let nextPreview: TimestampPreview | null = null;
    setWarnings([]);
    try {
      nextPreview = await recordingApi.previewTimestamp(selected);
      if (!stillCurrent(request)) return;
      setPreview(nextPreview);
      const detectedWell = nextPreview.wellMatch;
      setKeepUnassigned(Boolean(treatmentWell &&
        (!detectedWell || detectedWell.status !== "Matched" || detectedWell.suggestedWell?.projectId !== treatmentWell.projectId)));
      const draft = treatmentWell ? createTreatmentMetadata(selected.name, treatmentWell.name) : null;
      if (draft && detectedWell) {
        // Source identity is authoritative. Filename-based treatment labels may
        // still be reviewed, but never populate the well identity from the filename.
        draft.detectedWellName = detectedWell.detectedWellName ?? "";
        draft.detectedApiUwi = detectedWell.normalizedApiUwi ?? "";
        draft.wellName = draft.detectedWellName || treatmentWell!.name;
        draft.apiUwi = draft.detectedApiUwi;
        draft.detectionSource = draft.detectedWellName || draft.detectedApiUwi ? "CsvHeader" : "Manual";
      }
      setMetadata(draft);
      // The API has validated any matched local mapping against this file.
      setColumnIndex(nextPreview.appliedColumnIndex);
      setTimeColumnIndex(nextPreview.appliedTimeColumnIndex ?? "");
      setFormat(nextPreview.appliedFormat);
      setSaveMapping(false);
      setChannelMappings(!nextPreview.savedMappingRejected && nextPreview.savedMapping?.timestampColumnIndex === nextPreview.appliedColumnIndex &&
        (nextPreview.savedMapping?.timestampTimeColumnIndex ?? null) === (nextPreview.appliedTimeColumnIndex ?? null)
        ? nextPreview.savedMapping.channelMappings ?? [] : []);
      setMappingName(nextPreview.savedMapping?.name ?? selected.name.replace(/\.csv$/i, "").slice(0, 100));

      const detected = !nextPreview.ambiguous
        && nextPreview.suggestedFormat.trim().length > 0
        && Number.isInteger(nextPreview.suggestedColumnIndex)
        && (!onQuickOpened || nextPreview.preview.length > 0);

      if (detected && !treatmentWell && !confirm && !nextPreview.savedMapping && !nextPreview.mappingWarning && !nextPreview.savedMappingRejected) {
        await commitImport(
          selected,
          makeTimestampMapping(nextPreview.suggestedColumnIndex, nextPreview.suggestedFormat, nextPreview.suggestedTimeColumnIndex),
          request, [], null, undefined, [], detectedWell ?? null,
        );
        return;
      }

      setPhase("timestamp");
    } catch (err) {
      if (!stillCurrent(request)) return;
      setError(err instanceof Error ? err.message : "Unable to read the CSV.");
      setPhase(nextPreview ? "timestamp" : "failed");
    }
  }

  async function reloadPreview(mapping: TimestampMapping) {
    if (!file) return;
    const request = requestRef.current;
    setPhase("reading");
    setError("");
    try {
      const next = await recordingApi.previewTimestamp(file, mapping);
      if (!stillCurrent(request)) return;
      setPreview(next);
      setPhase("timestamp");
    } catch (err) {
      if (!stillCurrent(request)) return;
      setError(err instanceof Error ? err.message : "Unable to read the timestamp column.");
      setPreview(previous => previous ? { ...previous, preview: [] } : previous);
      setPhase("timestamp");
    }
  }

  useEffect(() => {
    if (!open || !initialFile || launchId === 0) return;
    const request = ++requestRef.current;
    void readFile(initialFile, request, confirmTimestamp);
    // readFile is recreated each render and reads the latest setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialFile, launchId, confirmTimestamp]);

  const busy = phase === "reading" || phase === "importing" || finishing || presetLoading;
  const mappingError = mappingValidationError(preview?.columns ?? [], columnIndex, channelMappings, timeColumnIndex);
  const imported = phase === "setup" || created !== null;
  const breakpointCount = breakpoints.length + compositeBreakpoints.length;

  function requestClose() {
    if (busy) return;
    requestRef.current += 1;
    onClose(imported);
  }

  async function finish(mode: CsvWizardFinish) {
    if (finishing) return;
    setFinishing(true);
    setError("");
    try {
      await onFinish(mode);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to save the investigation.");
    } finally {
      setFinishing(false);
    }
  }

  function chooseFile(selected: File | null) {
    if (!selected) return;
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
    setKeepUnassigned(false);
    setSaveMapping(false);
    setChannelMappings([]);
    setMappingName("");
    setCalculations([]);
    setPreset(null);
    setPresetError("");
    setPresetLoading(false);
    setCreated(null);
    setStep(0);
    void readFile(selected, request, confirmTimestamp);
  }

  const title = file ? file.name : "Open a CSV";

  return (
    <ModalDialog
      open={open}
      onClose={(_, reason) => {
        if (reason === "backdropClick" || busy) return;
        requestClose();
      }}
      fullWidth
      maxWidth="md"
    >
      <DialogTitle sx={{ pb: 1 }}>
        <Typography variant="h6" component="div" noWrap title={title}>
          {title}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {onQuickOpened ? "Open the treatment to inspect it now. You can save or assign it to a well later." : "Choose which channels to display, or configure breakpoints before opening the investigation."}
        </Typography>
      </DialogTitle>

      <DialogContent
        sx={{
          display: "flex",
          flexDirection: "column",
          gap: 2,
        }}
      >
        {!onQuickOpened && <Stepper activeStep={phase === "setup" ? step : -1}>
          {steps.map((label) => (
            <Step key={label}>
              <StepLabel>{label}</StepLabel>
            </Step>
          ))}
        </Stepper>}

        {error && <Alert severity="error">{error}</Alert>}
        {warnings.length > 0 && (
          <Alert severity="warning">
            {warnings.map((warning, index) => (
              <Typography key={index} variant="body2">
                {warning}
              </Typography>
            ))}
          </Alert>
        )}

        {phase === "pick" && (
          <Stack spacing={1.5} sx={{ alignItems: "flex-start", pt: 1 }}>
            <Typography variant="body2" color="text.secondary">
              {onQuickOpened ? "Choose a treatment CSV." : "Choose a CSV, then select the channels to display."}
            </Typography>
            <Button component="label" variant="contained" startIcon={<UploadFileIcon />}>
              Choose CSV
              <input
                type="file"
                accept=".csv,text/csv"
                hidden
                onChange={(event) => {
                  const selected = event.target.files?.[0] ?? null;
                  event.target.value = "";
                  chooseFile(selected);
                }}
              />
            </Button>
          </Stack>
        )}

        {(phase === "reading" || phase === "importing") && (
          <Stack spacing={1.5} sx={{ alignItems: "center", justifyContent: "center", flex: 1 }}>
            <CircularProgress size={32} />
            <Typography variant="body2" color="text.secondary">
              {phase === "importing" ? domainText("Importing the recording…") : "Reading the CSV…"}
            </Typography>
          </Stack>
        )}

        {phase === "failed" && (
          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <Button
              variant="contained"
              onClick={() => {
                if (!file) return;
                chooseFile(file);
              }}
              disabled={!file || !isCsvFile(file)}
            >
              Try again
            </Button>
            <Button component="label" variant="outlined">
              Choose another CSV
              <input
                type="file"
                accept=".csv,text/csv"
                hidden
                onChange={(event) => {
                  const selected = event.target.files?.[0] ?? null;
                  event.target.value = "";
                  chooseFile(selected);
                }}
              />
            </Button>
          </Stack>
        )}

        {phase === "timestamp" && treatmentWell && (
          <Stack spacing={1} sx={{ mb: 2 }}>
            <FormControlLabel
              label="Keep recording unassigned (no well)"
              control={<Checkbox checked={!assignToActiveWell} disabled={!activeWellEligible}
                onChange={(_, checked) => setKeepUnassigned(checked)} />}
            />
            {!assignToActiveWell && <Alert severity="info">
              The active well will close and the recording will open independently. You can assign it later from Unassigned recordings.
            </Alert>}
            {!activeWellEligible && <Alert severity="warning">
              CSV well identity does not uniquely match the active well. Keep this recording unassigned for review.
            </Alert>}
          </Stack>
        )}
        {phase === "timestamp" && treatmentWell && assignToActiveWell && metadata && (
          <Stack spacing={1.5} sx={{ mb: 2 }}>
            <Typography variant="subtitle1">Treatment identification</Typography>
            <Typography variant="body2" color="text.secondary">
              Active well: {treatmentWell.name}. Review the treatment identity before importing.
            </Typography>
            <TextField label="Treatment name" required size="small" value={metadata.treatmentName}
              onChange={event => setMetadata({ ...metadata, treatmentName: event.target.value })} />
            <TextField label="Frac stage number" size="small" value={metadata.stageNumber}
              onChange={event => setMetadata({ ...metadata, stageNumber: event.target.value })} />
            <TextField label="Well name" size="small" value={metadata.wellName}
              onChange={event => setMetadata({ ...metadata, wellName: event.target.value,
                wellConflictConfirmed: false, overrideReason: "" })} />
            <TextField label="API / UWI" size="small" value={metadata.apiUwi}
              onChange={event => setMetadata({ ...metadata, apiUwi: event.target.value, wellConflictConfirmed: false, overrideReason: "" })} />
            {!identity?.identity && <Alert severity={identity?.error ? "error" : "info"}>{identity?.error ?? "Loading well identity…"}</Alert>}
            {identityConflict(metadata, treatmentWell.name, expectedApi) && (
              <Alert severity="warning">
                Identity conflict. Expected well: {treatmentWell.name}; API/UWI: {expectedApi ?? "not configured"}.
                <TextField label="Override reason" value={metadata.overrideReason} onChange={e => setMetadata({ ...metadata, overrideReason: e.target.value })} />
                <FormControlLabel label="Confirm import into the active well despite the mismatch"
                  control={<Checkbox checked={metadata.wellConflictConfirmed}
                    onChange={(_, checked) => setMetadata({ ...metadata, wellConflictConfirmed: checked })} />} />
              </Alert>
            )}
          </Stack>
        )}
        {phase === "timestamp" && preview && columnIndex !== "" && (
          <Stack spacing={2}>
            {preview.mappingWarning && <Alert severity="warning">{preview.mappingWarning}</Alert>}
            {preview.savedMapping && (
              <Alert severity={preview.savedMappingRejected ? "warning" : "info"}>
                {preview.savedMappingRejected
                  ? `Saved CSV mapping "${preview.savedMapping.name}" is incompatible with this file. Review the detected timestamp settings.`
                  : `Matching CSV mapping: ${preview.savedMapping.name}. Review the normalized timestamp preview before continuing.`}
              </Alert>
            )}
            {preview.ambiguous && preview.appliedFormat && (
              <Alert severity="info">
                Several timestamp mappings fit this file. Confirm the column and format.
              </Alert>
            )}
            {preview.note && <Alert severity="warning">{preview.note}</Alert>}
            {!preview.ambiguous && !preview.note && (
              <Typography variant="body2" color="text.secondary">
                {timeColumnIndex === "" ? "Confirm the timestamp column, then continue to channel selection." : "Confirm the date and time columns, then continue to channel selection."}
              </Typography>
            )}

            <FormControl size="small" fullWidth disabled={busy}>
              <InputLabel id="wizard-timestamp-column-label">{timeColumnIndex === "" ? "Timestamp column" : "Date column"}</InputLabel>
              <Select
                labelId="wizard-timestamp-column-label"
                label={timeColumnIndex === "" ? "Timestamp column" : "Date column"}
                value={columnIndex}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  setColumnIndex(next);
                  setChannelMappings([]);
                  setCalculations([]);
                  setPreset(null);
                  setPresetError("");
                  if (format) void reloadPreview(makeTimestampMapping(next, format, timeColumnIndex));
                }}
              >
                {preview.columns.filter(column => column.index !== timeColumnIndex).map((column) => (
                  <MenuItem key={column.index} value={column.index}>
                    {column.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <SeparateTimeColumnSelect id="wizard-time-column-label" columns={preview.columns}
              dateColumn={columnIndex} timeColumn={timeColumnIndex} disabled={busy}
              onChange={next => {
                setTimeColumnIndex(next);
                setChannelMappings([]);
                setCalculations([]);
                setPreset(null);
                setPresetError("");
                setError("");
                if (format && (next === "" || format.startsWith("Calendar")))
                  void reloadPreview(makeTimestampMapping(columnIndex, format, next));
                else {
                  setFormat("");
                  setPreview(previous => previous ? { ...previous, preview: [] } : previous);
                }
              }} />
            <FormControl size="small" fullWidth disabled={busy}>
              <InputLabel id="wizard-timestamp-format-label">Timestamp format</InputLabel>
              <Select
                labelId="wizard-timestamp-format-label"
                label="Timestamp format"
                value={format}
                onChange={(event) => {
                  const next = event.target.value;
                  setFormat(next);
                  void reloadPreview(makeTimestampMapping(columnIndex, next, timeColumnIndex));
                }}
              >
                {TIMESTAMP_FORMATS.filter(item => timeColumnIndex === "" || item.value.startsWith("Calendar")).map((item) => (
                  <MenuItem key={item.value} value={item.value}>
                    {item.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            {(format.startsWith("Calendar") || format.startsWith("ExcelSerial")) && (
              <Typography variant="caption" color="text.secondary">
                Timestamps without an offset are interpreted as UTC.{format.startsWith("ExcelSerial") && " Confirm the workbook's date system."}
              </Typography>
            )}

            <ChannelMappingEditor key={`mapping-${file?.name}-${columnIndex}-${timeColumnIndex}`}
              columns={preview.columns.filter(column => column.index !== columnIndex && column.index !== timeColumnIndex)}
              mappings={channelMappings}
              error={mappingError} disabled={busy}
              onChange={next => {
                setChannelMappings(next);
                setCalculations([]);
                setPreset(null);
                setPresetError("");
                setError("");
              }} />

            <Stack spacing={0.5}>
              <FormControlLabel
                control={<Checkbox checked={saveMapping} onChange={event => setSaveMapping(event.target.checked)} />}
                label={preview.savedMapping ? "Update saved CSV mapping" : "Save CSV mapping for matching files"}
              />
              {saveMapping && (
                <TextField size="small" label="Mapping name" value={mappingName}
                  onChange={event => setMappingName(event.target.value)}
                  slotProps={{ htmlInput: { maxLength: 100 } }}
                  helperText="Reuses the timestamp and channel mappings when column names, order and units match." />
              )}
            </Stack>

            <Stack spacing={1}>
              {!preset && (
                <Button component="label" variant="outlined" disabled={busy || calculations.length > 0}
                  sx={{ alignSelf: "flex-start" }}>
                  Load forensics preset (optional)
                  <input type="file" accept=".json,application/json" hidden aria-label="Choose forensics preset"
                    disabled={busy || calculations.length > 0}
                    onChange={async event => {
                      const selected = event.target.files?.[0];
                      event.target.value = "";
                      if (!selected) return;
                      const request = requestRef.current;
                      setPresetLoading(true);
                      setPresetError("");
                      try {
                        if (selected.size > 32768) throw new Error("Preset exceeds the 32 KB limit.");
                        const loaded = parseForensicsPreset(await selected.text(),
                          mappedChannelNames(preview.columns, columnIndex, channelMappings, timeColumnIndex));
                        if (!stillCurrent(request)) return;
                        setPreset(loaded);
                        setCalculations(loaded.calculatedChannels);
                        setError("");
                      } catch (failure) {
                        if (stillCurrent(request)) setPresetError(failure instanceof Error ? failure.message : "Invalid preset.");
                      } finally {
                        if (stillCurrent(request)) setPresetLoading(false);
                      }
                    }} />
                </Button>
              )}
              {presetError && <Alert severity="error" onClose={() => setPresetError("")}>{presetError}</Alert>}
              {preset && (
                <Alert severity="info" action={<Button size="small" color="inherit" disabled={busy}
                  onClick={() => { setPreset(null); setCalculations([]); setPresetError(""); setError(""); }}>
                  Remove preset
                </Button>}>
                  <Typography variant="body2">{preset.name}</Typography>
                  <Typography variant="caption" component="div">
                    {preset.calculatedChannels.length} calculations and {preset.breakpoints.length} breakpoints will be created on import.
                    Review the input channel names and units before continuing.
                  </Typography>
                  {preset.breakpoints.map(rule => (
                    <Typography key={rule.name} variant="caption" component="div">{rule.severity}: {rule.name}</Typography>
                  ))}
                  {preset.anomalyScans.map((scan, index) => (
                    <Typography key={index} variant="caption" component="div">
                      Optional scan: {scan.channelName} — {scan.sensitivity} ({scan.types.join(", ")})
                    </Typography>
                  ))}
                </Alert>
              )}
            </Stack>
            {preset ? (
              <Stack spacing={0.5}>
                {calculations.map(calculation => (
                  <Typography key={calculation.name} variant="body2">
                    {calculation.name}: {describeCalculation(calculation)}
                  </Typography>
                ))}
              </Stack>
            ) : <CalculatedChannelEditor
              key={`${file?.name}-${columnIndex}-${timeColumnIndex}`}
              columns={mappedChannelNames(preview.columns, columnIndex, channelMappings, timeColumnIndex)}
              definitions={calculations}
              onChange={(next) => { setCalculations(next); setError(""); }}
            />}

            {preview.preview.length > 0 && (
              <Stack spacing={0.5}>
                <Typography variant="caption" color="text.secondary">
                  Normalized preview
                </Typography>
                {preview.preview.map((row) => (
                  <Typography key={row.sampleIndex} variant="body2">
                    {row.raw} → {row.normalized}
                  </Typography>
                ))}
              </Stack>
            )}
          </Stack>
        )}

        {phase === "setup" && !sessionReady && (
          <Stack spacing={1.5} sx={{ alignItems: "center", justifyContent: "center", flex: 1 }}>
            <CircularProgress size={32} />
            <Typography variant="body2" color="text.secondary">
              Loading channels…
            </Typography>
          </Stack>
        )}

        {phase === "setup" && sessionReady && step === 0 && (
          <Stack spacing={1} sx={{ flex: 1, minHeight: 0 }}>
            <Typography variant="body2" color="text.secondary">
              {guide
                ? "Select Treating pressure, Slurry rate, and Active pumps. During the simulated pump trip, all three fall."
                : "Select the channels to display. All imported channels remain available for breakpoints, even if none are plotted."}
              {created
                ? ` This file has ${created.sampleCount.toLocaleString()} samples and ${channels.length} channels.`
                : ""}
            </Typography>
            <Box sx={{ height: 340, minHeight: 0 }}>
              <ChannelSelectionPanel
                channels={channels}
                selectedChannelIds={selectedChannelIds}
                onSelectionChange={onSelectionChange}
                showAxisControls={false}
              />
            </Box>
          </Stack>
        )}

        {phase === "setup" && sessionReady && step === 1 && (
          <Stack spacing={1} sx={{ flex: 1, minHeight: 0 }}>
            <Typography variant="body2" color="text.secondary">
              {guide
                ? "Add a breakpoint on Slurry rate with the Less Than operator and a threshold of 50 barrels per minute. You can also add it after setup."
                : "Add breakpoints if playback should stop on a value, a change, or missing data. This step can be skipped."}
            </Typography>
            <Box sx={{ height: 340, overflow: "auto" }}>
              <BreakpointPanel
                breakpoints={breakpoints}
                compositeBreakpoints={compositeBreakpoints}
                channels={channels}
                loading={false}
                busy={breakpointBusy}
                error={breakpointError}
                onAdd={onAddBreakpoint}
                onAddComposite={onAddComposite}
                onSetEnabled={onSetBreakpointEnabled}
                onDelete={onDeleteBreakpoint}
                emptyMessage="No breakpoints yet. Add one, or continue and add them later."
              />
            </Box>
          </Stack>
        )}

        {phase === "setup" && sessionReady && step === 2 && (
          <Stack spacing={1.5}>
            {guide && breakpointCount > 0 && (
              <Typography variant="body2" color="text.secondary">
                Choose Run to jump to the first sample where slurry rate falls below 50 barrels per minute. Then bookmark the stop and save the investigation.
              </Typography>
            )}
            {guide && breakpointCount === 0 && (
              <Typography variant="body2" color="text.secondary">
                Go back and add Slurry rate &lt; 50, or add it later with Add breakpoint. Then choose Find next hit.
              </Typography>
            )}
            <Typography variant="body2" color="text.secondary">
              {selectedChannelIds.length} {selectedChannelIds.length === 1 ? "channel" : "channels"} on chart.
              {" "}
              {breakpointCount === 0
                ? "No breakpoints yet, so a run plays straight through."
                : `${breakpointCount} ${breakpointCount === 1 ? "breakpoint" : "breakpoints"} will stop the run at the first hit.`}
            </Typography>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
              <Button
                variant="outlined"
                onClick={() => void finish("debug")}
                disabled={breakpointBusy || finishing}
                sx={{
                  flex: 1,
                  justifyContent: "flex-start",
                  alignItems: "flex-start",
                  textAlign: "left",
                  py: 2,
                  px: 2,
                }}
              >
                <Stack spacing={0.75}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                    <BugReportOutlinedIcon color="primary" />
                    <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                      Debug
                    </Typography>
                  </Stack>
                  <Typography variant="body2" color="text.secondary">{domainText("Open the recording paused. Step through samples and stop on breakpoints yourself.")}</Typography>
                </Stack>
              </Button>
              <Button
                variant="outlined"
                onClick={() => void finish("run")}
                disabled={breakpointBusy || finishing}
                sx={{
                  flex: 1,
                  justifyContent: "flex-start",
                  alignItems: "flex-start",
                  textAlign: "left",
                  py: 2,
                  px: 2,
                }}
              >
                <Stack spacing={0.75}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                    <PlayArrowOutlinedIcon color="primary" />
                    <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                      Run
                    </Typography>
                  </Stack>
                  <Typography variant="body2" color="text.secondary">
                    {breakpointCount === 0
                      ? "Play from the start."
                      : "Jump from the start to the first breakpoint hit."}
                  </Typography>
                </Stack>
              </Button>
            </Stack>
          </Stack>
        )}
      </DialogContent>

      <DialogActions>
        <Button onClick={requestClose} disabled={busy}>
          {imported ? "Close" : "Cancel"}
        </Button>
        {phase === "timestamp" && (
          <Button
            variant="contained"
            disabled={busy || (!!treatmentWell && assignToActiveWell && (!metadata?.treatmentName.trim() || (!identity?.identity || !identityReady(metadata, treatmentWell.name, expectedApi)))) || !file || !preview || columnIndex === "" || !format || error !== "" || presetError !== "" || !!mappingError || preview.preview.length === 0 || (saveMapping && !mappingName.trim())}
            onClick={() => {
              if (!file || !preview || columnIndex === "" || !format) return;
              const mapped = effectiveChannelMappings(channelMappings);
              const mappingToSave = saveMapping ? {
                name: mappingName.trim(),
                columns: preview.columns.map(column => ({ name: column.name, unit: column.unit ?? null })),
                timestampColumnIndex: columnIndex,
                timestampFormat: format,
                ...(timeColumnIndex !== "" ? { timestampTimeColumnIndex: timeColumnIndex } : {}),
                ...(mapped.length ? { channelMappings: mapped } : {}),
              } : undefined;
              void commitImport(file, makeTimestampMapping(columnIndex, format, timeColumnIndex), requestRef.current, calculations, preset, mappingToSave, mapped, preview.wellMatch ?? null);
            }}
          >
            {onQuickOpened ? "Open treatment" : "Continue"}
          </Button>
        )}
        {phase === "setup" && sessionReady && step > 0 && (
          <Button onClick={() => setStep((current) => current - 1)} disabled={breakpointBusy || finishing}>
            Back
          </Button>
        )}
        {phase === "setup" && sessionReady && step === 0 && (
          <>
            <Button disabled={finishing} onClick={() => setStep(1)}>Configure breakpoints</Button>
            <Button variant="contained" disabled={finishing} onClick={() => void finish("investigate")}>
              {finishing ? "Saving…" : "Open investigation"}
            </Button>
          </>
        )}
        {phase === "setup" && sessionReady && step === 1 && (
          <Button variant="contained" disabled={breakpointBusy || finishing} onClick={() => setStep(2)}>Continue</Button>
        )}
      </DialogActions>
    </ModalDialog>
  );
}
