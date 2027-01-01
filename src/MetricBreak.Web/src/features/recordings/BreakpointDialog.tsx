import { useDomainText } from "../../presentation/DomainPresentationProvider";

import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import { BreakpointChannelOptionLabel } from "./BreakpointChannelOptionLabel";
import { useTheme } from "@mui/material/styles";

import { getSeriesColor } from "../../theme/chartTheme";
import {
  formatChannelExtent,
  type ChannelExtent,
  type ChannelMetadata,
} from "./channelMetadata";
import type {
  ComparisonOperator,
  CreateBreakpointRequest,
  StatefulConditionKind,
  StatefulBreakpointOptions,
  CreateMissingDataBreakpointRequest,
  CreateTimelineBreakpointRequest,
} from "./breakpointApi";
import type { RecordingTimeline, TimelineEntry } from "./recordingTimelineTypes";

export interface BreakpointDialogDraft {
  channelId?: string;
  operator?: ComparisonOperator;
  threshold?: number;
  caption?: string;
  breakpointId?: string;
  sourceSessionId?: string;
  missing?: CreateMissingDataBreakpointRequest;
  stateful?: StatefulBreakpointOptions | null;
  value?: string;
  timeline?: {
    kind: "Event" | "Stage";
    name?: string;
  };
}

interface BreakpointDialogProps {
  open: boolean;
  channels: ChannelMetadata[];
  /** Chart selection is display-only; every imported channel stays eligible. */
  plottedChannelIds?: readonly string[];
  /** Recording minimum and maximum for each numeric channel. */
  channelExtents?: Record<string, ChannelExtent>;
  /** Chart series colors keyed by channel id. Missing channels use the palette by index. */
  seriesColors?: Record<string, string>;
  busy: boolean;
  error?: string | null;
  draft?: BreakpointDialogDraft | null;
  timeline?: RecordingTimeline | null;
  onClose: () => void;
  onCreate: (request: CreateBreakpointRequest) => Promise<void>;
  onCreateFrozenRow: (minimumSeconds: number) => Promise<void>;
  onCreateMissingData: (request: CreateMissingDataBreakpointRequest) => Promise<void>;
  onCreateTimeline: (request: CreateTimelineBreakpointRequest) => Promise<void>;
}

type BreakpointKind = "comparison" | "missing" | "timeline" | "frozen-row";

function uniqueMarkerNames(entries: readonly TimelineEntry[]): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const entry of entries) {
    const key = entry.name.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    names.push(entry.name.trim());
  }
  return names;
}


const operators: {
  value: ComparisonOperator;
  label: string;
}[] = [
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

export function BreakpointDialog({
  open,
  channels,
  plottedChannelIds,
  channelExtents = {},
  seriesColors = {},
  busy,
  error,
  draft,
  timeline = null,
  onClose,
  onCreate,
  onCreateFrozenRow,
  onCreateMissingData,
  onCreateTimeline,
}: BreakpointDialogProps) {
  const domainText = useDomainText();
  const theme = useTheme();
  const [kind, setKind] = useState<BreakpointKind>("comparison");
  const [channelId, setChannelId] = useState("");
  const [operator, setOperator] =
    useState<ComparisonOperator>("GreaterThan");
  const [mode, setMode] = useState<StatefulConditionKind>("None");
  const [hold, setHold] = useState("");
  const [holdSamples, setHoldSamples] = useState("");
  const [tolerance, setTolerance] = useState("0");
  const [lookback, setLookback] = useState("1");
  const [windowSamples, setWindowSamples] = useState("10");
  const [threshold, setThreshold] = useState("");
  const [typedValue, setTypedValue] = useState("");
  const [missingSeconds, setMissingSeconds] = useState("5");
  const [missingChannelId, setMissingChannelId] = useState("recording");
  const [markerKind, setMarkerKind] = useState<"Event" | "Stage">("Event");
  const [markerName, setMarkerName] = useState("");

  const hasTimelineEvents = (timeline?.events.length ?? 0) > 0;
  const hasTimelineStages = (timeline?.stages.length ?? 0) > 0;

  useEffect(() => {
    if (!open) return;
    setKind(draft?.missing ? "missing" : draft?.timeline ? "timeline" : "comparison");
    setChannelId(draft?.channelId ?? "");
    setOperator(draft?.operator ?? "GreaterThan");
    setThreshold(
      draft?.threshold !== undefined && Number.isFinite(draft.threshold)
        ? String(draft.threshold)
        : "",
    );
    setMode(draft?.stateful?.kind ?? "None");
    setHold(draft?.stateful?.minHoldSeconds?.toString() ?? "");
    setHoldSamples(draft?.stateful?.minHoldSamples?.toString() ?? "");
    setTolerance(draft?.stateful?.flatlineTolerance?.toString() ?? "0");
    setLookback(draft?.stateful?.lookbackSamples?.toString() ?? "1");
    setWindowSamples(draft?.stateful?.minWindowSamples?.toString() ?? "10");
    setTypedValue(draft?.value ?? "");
    setMissingSeconds(draft?.missing?.minimumSeconds.toString() ?? "5");
    setMissingChannelId(draft?.missing?.channelId ?? "recording");
    const preferredKind = draft?.timeline?.kind
              ?? (hasTimelineEvents || !hasTimelineStages ? "Event" : "Stage");
        setMarkerKind(preferredKind);
        setMarkerName(draft?.timeline?.name?.trim() ?? "");
      }, [open, draft, hasTimelineEvents, hasTimelineStages]);

  const seriesColorById = useMemo(() => {
    const colors: Record<string, string> = {};
    channels.forEach((channel, index) => {
      colors[channel.channelId] =
        seriesColors[channel.channelId] ?? getSeriesColor(theme.palette.mode, index);
    });
    return colors;
  }, [channels, seriesColors, theme.palette.mode]);
  const selectedType = channels.find(c => c.channelId === channelId)?.valueType ?? "Numeric";
  const conditionMode = selectedType === "Numeric" ? mode : "None";
  const edgeOperators = ["Changed", "RisingEdge", "FallingEdge"];
  const allowedOperators = operators.filter(o => selectedType === "Numeric" ||
    (selectedType === "Boolean" && ["Equal", "NotEqual", "Changed", "RisingEdge", "FallingEdge"].includes(o.value)) ||
    (selectedType === "Categorical" && ["Equal", "NotEqual", "Changed"].includes(o.value)))
    .filter(o => conditionMode === "None" && !hold.trim() && !holdSamples.trim() || !edgeOperators.includes(o.value));
  const needsThreshold = selectedType === "Numeric" && conditionMode !== "Flatline" && operator !== "Changed";
  const numericThreshold = needsThreshold ? Number(threshold) : 0;

  const needsTypedValue = conditionMode !== "Flatline" && selectedType !== "Numeric" && ["Equal", "NotEqual"].includes(operator);
  const missingDuration = Number(missingSeconds);
  const validFrozenRow = Number.isFinite(missingDuration) && missingDuration > 0;
  const validMissing =
    missingSeconds.trim() !== "" &&
    Number.isFinite(missingDuration) &&
    missingDuration > 0 &&
    (missingChannelId === "recording" || channels.some((channel) => channel.channelId === missingChannelId));
  const valid =
    channelId !== "" &&
    channels.some((channel) => channel.channelId === channelId) &&
    (!needsThreshold || threshold.trim() !== "") &&
    Number.isFinite(numericThreshold) &&
    Number.isFinite(Number(hold)) && Number(hold) >= 0 &&
    (!holdSamples.trim() || Number.isInteger(Number(holdSamples)) && Number(holdSamples) > 0 && Number(holdSamples) <= 2147483647) &&
    (conditionMode !== "Flatline" || Number.isFinite(Number(tolerance)) && Number(tolerance) >= 0 &&
      Number.isInteger(Number(windowSamples)) && Number(windowSamples) >= 1 && Number(windowSamples) <= 2147483647) &&
    (conditionMode !== "RateOfChange" ||
      Number.isInteger(Number(lookback)) && Number(lookback) >= 1 && Number(lookback) <= 2147483647) &&
    (conditionMode === "Flatline" || allowedOperators.some(o => o.value === operator)) &&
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
  const markerNoun = markerKind === "Stage" ? domainText("stage") : domainText("event");

  const handleCreate = async () => {
    if (busy) return;

    if (kind === "frozen-row") {
      if (validFrozenRow) await onCreateFrozenRow(missingDuration);
      return;
    }

    if (kind === "missing") {
      if (!validMissing) return;
      await onCreateMissingData({
        minimumSeconds: missingDuration,
        ...(missingChannelId !== "recording" ? { channelId: missingChannelId } : {}),
      });
      return;
    }

    if (kind === "timeline") {
      if (!validTimeline) return;
      await onCreateTimeline({
        kind: markerKind,
        ...(markerName.trim() ? { name: markerName.trim() } : {}),
      });
      return;
    }

    if (!valid) return;

    await onCreate({
      channelId,
      operator: conditionMode === "Flatline" ? "Equal" : operator,
      threshold: numericThreshold,
      ...(conditionMode !== "None" || hold.trim() || holdSamples.trim() ? {
        stateful: {
          ...(conditionMode === (draft?.stateful?.kind ?? "None") ? draft?.stateful : {}),
          kind: conditionMode,
          minHoldSeconds: hold.trim() ? Number(hold) : null,
          minHoldSamples: holdSamples.trim() ? Number(holdSamples) : null,
          ...(conditionMode === "Flatline" ? {
            flatlineTolerance: Number(tolerance), minWindowSamples: Number(windowSamples),
          } : {}),
          ...(conditionMode === "RateOfChange" ? { lookbackSamples: Number(lookback) } : {}),
        },
      } : {}),
      ...(needsTypedValue ? { value: typedValue } : {}),
    });
  };

  return (
    <ModalDialog open={open} onClose={busy ? undefined : onClose}
      fullWidth maxWidth="sm">
      <DialogTitle>{draft?.breakpointId ? "Edit Breakpoint" : "Add Breakpoint"}</DialogTitle>

      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          {draft?.caption && (
            <Typography variant="caption" color="text.secondary">
              {draft.caption}
            </Typography>
          )}
          {!draft?.breakpointId && <FormControl fullWidth size="small">
            <InputLabel>Type</InputLabel>
            <Select
              label="Type"
              value={kind}
              onChange={(event) => setKind(event.target.value as BreakpointKind)}
            >
              <MenuItem value="comparison">Value comparison</MenuItem>
              <MenuItem value="missing">Missing data</MenuItem>
              <MenuItem value="frozen-row">Frozen Row</MenuItem>
              <MenuItem value="timeline">{domainText("Event or stage")}</MenuItem>
            </Select>
          </FormControl>}
          {(kind === "comparison" || kind === "missing") && (
            <Typography variant="caption" color="text.secondary">
              All imported channels are available, even when not displayed on the chart.
            </Typography>
          )}
          {kind === "timeline" ? (
            <>
              <FormControl fullWidth size="small">
                <InputLabel>Marker</InputLabel>
                <Select
                  label="Marker"
                  value={markerKind}
                  onChange={(event) => {
                    setMarkerKind(event.target.value as "Event" | "Stage");
                    setMarkerName("");
                  }}
                >
                  <MenuItem value="Event">{domainText("Event")}</MenuItem>
                  <MenuItem value="Stage">{domainText("Stage")}</MenuItem>
                </Select>
              </FormControl>
              <FormControl fullWidth size="small" disabled={!validTimeline}>
                <InputLabel shrink>Name</InputLabel>
                <Select
                  label="Name"
                  displayEmpty
                  value={markerName}
                  onChange={(event) => setMarkerName(event.target.value)}
                >
                  <MenuItem value="">Any</MenuItem>
                  {markerNameOptions.map((name) => (
                    <MenuItem key={name} value={name}>{name}</MenuItem>
                  ))}
                </Select>
              </FormControl>
              <Typography variant="caption" color="text.secondary">
                {timeline == null
                  ? domainText("Events and stages load with the recording.")
                  : validTimeline
                    ? `Stops on the sample where this ${markerNoun} is recorded. Any stops on every ${markerNoun}${domainText(". A stage stops at its start, not on the samples that follow.")}`
                    : `${domainText("This recording has no ")}${markerNoun}s.`}
              </Typography>
            </>
          ) : kind === "frozen-row" ? (
            <TextField
              label="Longer than (seconds)"
              type="number"
              size="small"
              value={missingSeconds}
              onChange={(event) => setMissingSeconds(event.target.value)}
              helperText="Stops when all channels in a row stay unchanged for longer than this."
              fullWidth
            />
          ) : kind === "missing" ? (
            <>
              <FormControl fullWidth size="small">
                <InputLabel>Scope</InputLabel>
                <Select
                  label="Scope"
                  value={missingChannelId}
                  onChange={(event) => setMissingChannelId(event.target.value)}
                >
                  <MenuItem value="recording">{domainText("Recording time gap")}</MenuItem>
                  {channels.map((channel) => (
                    <MenuItem key={channel.channelId} value={channel.channelId}>
                      <BreakpointChannelOptionLabel
                        name={`${channel.name} empty`}
                        color={seriesColorById[channel.channelId]}
                        hidden={plottedChannelIds !== undefined && !plottedChannelIds.includes(channel.channelId)}
                        range={formatChannelExtent(channelExtents[channel.channelId])}
                      />
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <TextField
                label="Longer than (seconds)"
                type="number"
                size="small"
                value={missingSeconds}
                onChange={(event) => setMissingSeconds(event.target.value)}
                helperText={domainText("Stops when the gap is longer than this. A recording time gap is the clock jump between samples. A channel stops once that channel has stayed empty for longer than this.")}
                fullWidth
              />
            </>
          ) : (
          <>
          <FormControl fullWidth size="small">
            <InputLabel>Channel</InputLabel>
            <Select
              label="Channel"
              value={channelId}
              onChange={(event) => {
                setChannelId(event.target.value);
                const nextType = channels.find(c => c.channelId === event.target.value)?.valueType ?? "Numeric";
                if (nextType !== "Numeric") setOperator("Changed");
                setTypedValue("");
              }}
              renderValue={(selected) => {
                const channel = channels.find((item) => item.channelId === selected);
                if (!channel) return "";
                return (
                  <BreakpointChannelOptionLabel
                    name={channel.name}
                    color={seriesColorById[channel.channelId]}
                    hidden={plottedChannelIds !== undefined && !plottedChannelIds.includes(channel.channelId)}
                    range={formatChannelExtent(channelExtents[channel.channelId])}
                  />
                );
              }}
            >
              {channels.map((channel) => (
                <MenuItem
                  key={channel.channelId}
                  value={channel.channelId}
                  sx={{ width: "100%" }}
                >
                  <BreakpointChannelOptionLabel
                    name={channel.name}
                    color={seriesColorById[channel.channelId]}
                    hidden={plottedChannelIds !== undefined && !plottedChannelIds.includes(channel.channelId)}
                    range={formatChannelExtent(channelExtents[channel.channelId])}
                  />
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          {selectedType === "Numeric" && (
            <FormControl fullWidth size="small">
              <InputLabel id="condition-mode-label">Condition Mode</InputLabel>
              <Select labelId="condition-mode-label" label="Condition Mode" value={conditionMode}
                onChange={(event) => {
                  setMode(event.target.value as StatefulConditionKind);
                  if (edgeOperators.includes(operator)) setOperator("GreaterThan");
                }}>
                <MenuItem value="None">Threshold</MenuItem>
                <MenuItem value="RateOfChange">Rate of Change (Δ/s)</MenuItem>
                <MenuItem value="Flatline">Frozen signal</MenuItem>
              </Select>
            </FormControl>
          )}
          <TextField label="Min Hold (sec)" type="number" size="small" value={hold}
            onChange={(event) => {
              setHold(event.target.value);
              if (event.target.value && edgeOperators.includes(operator))
                setOperator(selectedType === "Numeric" ? "GreaterThan" : "Equal");
            }} />
          {conditionMode === "Flatline" && (
            <Stack direction="row" spacing={2}>
              <TextField label="Tolerance" type="number" size="small" value={tolerance} fullWidth
                onChange={(event) => setTolerance(event.target.value)} />
              <TextField label="Min Window Samples" type="number" size="small" value={windowSamples} fullWidth
                onChange={(event) => setWindowSamples(event.target.value)} />
            </Stack>
          )}
          <TextField label="Minimum hold samples" type="number" size="small" value={holdSamples}
            onChange={(event) => setHoldSamples(event.target.value)} />
          {conditionMode === "RateOfChange" && (
            <TextField label="Lookback Samples" type="number" size="small" value={lookback}
              onChange={(event) => setLookback(event.target.value)} />
          )}
          {conditionMode !== "Flatline" && <FormControl fullWidth size="small">
            <InputLabel>Operator</InputLabel>
            <Select
              label="Operator"
              value={operator}
              onChange={(event) =>
                setOperator(event.target.value as ComparisonOperator)
              }
            >
              {allowedOperators.map((item) => (
                <MenuItem key={item.value} value={item.value}>
                  {item.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>}

          {needsTypedValue && (selectedType === "Boolean" ?
            <FormControl fullWidth size="small"><InputLabel>Value</InputLabel>
              <Select label="Value" value={typedValue} onChange={event => setTypedValue(event.target.value)}>
                <MenuItem value="true">true</MenuItem><MenuItem value="false">false</MenuItem>
              </Select></FormControl> :
            <TextField label="Value" size="small" value={typedValue}
              onChange={event => setTypedValue(event.target.value)} fullWidth />)}
          {needsThreshold && <TextField
            label={conditionMode === "RateOfChange" ? "Threshold (Δ/s)" : "Threshold"}
            type="number"
            size="small"
            value={threshold}
            onChange={(event) => setThreshold(event.target.value)}
            fullWidth
          />}
          </>
          )}
        </Stack>
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant="contained"
          onClick={handleCreate}
          disabled={(kind === "frozen-row" ? !validFrozenRow : kind === "missing" ? !validMissing : kind === "timeline" ? !validTimeline : !valid) || busy}
        >
          {draft?.breakpointId ? "Save Breakpoint" : "Create Breakpoint"}
        </Button>
      </DialogActions>
    </ModalDialog>
  );
}
