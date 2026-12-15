import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  CardActionArea,
  CardContent,
  CircularProgress,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import type { SelectChangeEvent } from "@mui/material/Select";
import { ApiError } from "../../shared/api/httpClient";
import type { ChannelMetadata } from "./channelMetadata";
import type { ChartSequenceRange } from "./chartDataZoom";
import { replayApi } from "./replayApi";
import { anomalyBreakpointDraft } from "./anomalyBreakpointDraft";
import type { BreakpointDialogDraft } from "./BreakpointDialog";
import type { AnomalyScanResult, AnomalySensitivity, AnomalySuggestion, AnomalyType } from "./anomalyScanTypes";

interface AnomalyScanPanelProps {
  sessionId: string;
  channels?: ChannelMetadata[];
  onInitialScan?: () => void;
  timestampOrigin?: "Unix" | "Elapsed";
  onJumpToSample: (sequence: number, channelId?: string, range?: ChartSequenceRange) => void;
  onBookmark?: (suggestion: AnomalySuggestion) => void;
  onCreateBreakpoint?: (draft: BreakpointDialogDraft) => void;
}

const sensitivities: AnomalySensitivity[] = ["Conservative", "Balanced", "Sensitive"];
const anomalyTypes: AnomalyType[] = ["Spike", "Flatline", "StepChange", "Dropout"];
const anomalyTypeLabels: Readonly<Record<string, string>> = {
  Spike: "Spike",
  Flatline: "Frozen signal",
  StepChange: "Sudden change",
  Dropout: "Missing data",
};
const maximumSuggestions = 100;

function anomalyTypeLabel(type: string): string {
  return anomalyTypeLabels[type] ?? type;
}

function formatTimestamp(nanoseconds: number, origin: "Unix" | "Elapsed"): string {
  if (!Number.isFinite(nanoseconds)) return "Unavailable";
  if (origin === "Elapsed") {
    const seconds = nanoseconds / 1_000_000_000;
    return `${seconds.toLocaleString(undefined, { maximumFractionDigits: 3 })} s elapsed`;
  }
  const date = new Date(nanoseconds / 1_000_000);
  return Number.isNaN(date.getTime()) ? "Unavailable" : date.toLocaleString();
}

function formatEvidence(evidence: Record<string, unknown>): string {
  return JSON.stringify(evidence, null, 2);
}

function evidenceNumber(evidence: Record<string, unknown>, key: string): number | null {
  const value = evidence[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatEvidenceNumber(value: number | null): string {
  return value === null ? "unavailable" : value.toLocaleString(undefined, { maximumFractionDigits: 3 });
}

function EvidenceJson({ evidence }: { evidence: Record<string, unknown> }) {
  return (
    <Box
      component="pre"
      sx={{
        mt: 0.75,
        mb: 0,
        p: 1,
        maxHeight: 220,
        overflow: "auto",
        bgcolor: "action.hover",
        borderRadius: 1,
        fontSize: "0.68rem",
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
      }}
    >
      {formatEvidence(evidence)}
    </Box>
  );
}

function StepChangeEvidenceExplanation({ evidence }: { evidence: Record<string, unknown> }) {
  const previousBaseline = evidenceNumber(evidence, "previousBaseline");
  const newBaseline = evidenceNumber(evidence, "newBaseline");
  const percentage = evidenceNumber(evidence, "percentageDifference");
  const normalizedDeviation = evidenceNumber(evidence, "normalizedDeviation");
  const samplesPerBaseline = evidenceNumber(evidence, "samplesPerBaseline");
  const persistenceCount = evidenceNumber(evidence, "persistenceSampleCount");
  const persistenceNanoseconds = evidenceNumber(evidence, "persistenceNanoseconds");
  const transitionSequence = evidenceNumber(evidence, "transitionSequence");
  const confirmationSequence = evidenceNumber(evidence, "confirmationSequence");
  const previousMad = evidenceNumber(evidence, "previousMedianAbsoluteDeviation");
  const newMad = evidenceNumber(evidence, "newMedianAbsoluteDeviation");
  const statisticalScale = evidenceNumber(evidence, "statisticalScale");
  const scaleMethod = evidence.scaleMethod;
  const scaleDescription = scaleMethod === "MedianAbsoluteDeviation" ? "recent signal variation"
    : scaleMethod === "InterquartileRange" ? "middle-range signal variation"
    : scaleMethod === "RecurringIncrement" ? "repeated signal step"
    : "available variation data";
  const direction = evidence.direction === 1 || evidence.direction === "Downward" ? "down"
    : evidence.direction === 0 || evidence.direction === "Upward" ? "up" : "unknown";
  const elapsedSeconds = persistenceNanoseconds === null ? null : persistenceNanoseconds / 1_000_000_000;

  return (
    <Stack spacing={0.5} sx={{ mt: 1 }}>
      <Typography variant="caption" sx={{ fontWeight: 600 }}>About this finding</Typography>
      <Typography variant="caption" color="text.secondary">
        The signal level moved {direction}, from {formatEvidenceNumber(previousBaseline)} to {formatEvidenceNumber(newBaseline)}
        {percentage === null ? "." : ` (${formatEvidenceNumber(percentage)}%).`}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        The comparison used {formatEvidenceNumber(samplesPerBaseline)} samples on each side of the event location {formatEvidenceNumber(transitionSequence)}.
        It checked {formatEvidenceNumber(persistenceCount)} more samples and confirmed the change at sample {formatEvidenceNumber(confirmationSequence)}
        {elapsedSeconds === null ? "." : `, ${formatEvidenceNumber(elapsedSeconds)} seconds later.`}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        Signal variation was {formatEvidenceNumber(previousMad)} before and {formatEvidenceNumber(newMad)} after.
        {normalizedDeviation === null || statisticalScale === null
          ? " There was not enough measurable variation to rate this change. It is still shown because it persisted; this is not a failure probability."
          : ` Change strength was ${formatEvidenceNumber(normalizedDeviation)} relative to ${scaleDescription} (${formatEvidenceNumber(statisticalScale)}). This is a relative measure, not a failure probability.`}
      </Typography>
    </Stack>
  );
}

function SuggestionCard({
  suggestion,
  timestampOrigin,
  onJumpToSample,
  draft,
  onBookmark,
  onCreateBreakpoint,
  groupedChannelNames,
}: {
  suggestion: AnomalySuggestion;
  timestampOrigin: "Unix" | "Elapsed";
  onJumpToSample: (sequence: number, channelId?: string, range?: ChartSequenceRange) => void;
  draft: BreakpointDialogDraft | null;
  onBookmark?: (suggestion: AnomalySuggestion) => void;
  onCreateBreakpoint?: (draft: BreakpointDialogDraft) => void;
  groupedChannelNames: string[] | null;
}) {
  const groupedAcrossChannels = groupedChannelNames !== null;
  const navigate = () => onJumpToSample(
    suggestion.triggerSequence,
    !groupedAcrossChannels && suggestion.scope === "Channel" ? suggestion.channelId ?? undefined : undefined,
    { startSequence: suggestion.startSequence, endSequence: suggestion.endSequence },
  );
  return (
    <Card variant="outlined" component="li" sx={{ listStyle: "none" }}>
      <CardContent sx={{ p: 1.25, "&:last-child": { pb: 1.25 } }}>
        <Stack spacing={0.75}>
          <CardActionArea onClick={navigate} aria-label={`Zoom to ${groupedAcrossChannels && suggestion.type === "Flatline" ? "possible recording-wide freeze" : groupedAcrossChannels ? "all channels" : suggestion.channelName ?? "Recording"} ${anomalyTypeLabel(suggestion.type)} at sample ${suggestion.triggerSequence}`}>
          <Stack spacing={0.75}>
            <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center", gap: 1 }}>
              <Typography variant="subtitle2" sx={{ overflowWrap: "anywhere" }}>
                {groupedAcrossChannels && suggestion.type === "Flatline"
                  ? "Possible recording-wide freeze"
                  : groupedAcrossChannels ? "All channels" : suggestion.channelName ?? "Recording"} · {anomalyTypeLabel(suggestion.type)}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: "nowrap" }}>
                Signal strength {(suggestion.severityScore * 100).toFixed(0)}%
              </Typography>
            </Stack>
            <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
              {groupedAcrossChannels && suggestion.type === "Dropout"
                ? `All ${groupedChannelNames.length} numeric channels have ${suggestion.endSequence - suggestion.startSequence + 1} consecutive missing or invalid samples.`
                : groupedAcrossChannels && suggestion.type === "Flatline"
                  ? `All ${groupedChannelNames.length} numeric channels were unusually stable over ${suggestion.endSequence - suggestion.startSequence + 1} samples. This may indicate a recording-wide freeze, but steady process conditions can also cause this.`
                  : suggestion.summary}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Confidence {(suggestion.confidence * 100).toFixed(0)}% · Samples {suggestion.startSequence.toLocaleString()}–{suggestion.endSequence.toLocaleString()}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>
              {formatTimestamp(suggestion.startTimestampNanoseconds, timestampOrigin)} – {formatTimestamp(suggestion.endTimestampNanoseconds, timestampOrigin)}
            </Typography>
          </Stack>
          </CardActionArea>
          <Box>
            <Button size="small" onClick={navigate}>
              Go to event location {suggestion.triggerSequence.toLocaleString()}
            </Button>
          </Box>
          <details>
            <summary style={{ cursor: "pointer", fontSize: "0.8rem" }}>
              Details
            </summary>
            {groupedAcrossChannels ? (
              <Typography variant="caption" component="div" sx={{ mt: 0.75, overflowWrap: "anywhere" }}>
                Affected channels: {groupedChannelNames.join(", ")}
              </Typography>
            ) : suggestion.evidenceType === "StepChangeEvidence" ? (
              <>
                <StepChangeEvidenceExplanation evidence={suggestion.evidence} />
                <details>
                  <summary style={{ cursor: "pointer", fontSize: "0.75rem", marginTop: "0.5rem" }}>
                    Technical details (JSON)
                  </summary>
                  <EvidenceJson evidence={suggestion.evidence} />
                </details>
              </>
            ) : (
              <EvidenceJson evidence={suggestion.evidence} />
            )}
          </details>
          {onBookmark && <Button size="small" onClick={() => onBookmark(suggestion)}>Bookmark anomaly</Button>}
          {draft && onCreateBreakpoint ? (
            <Button size="small" onClick={() => onCreateBreakpoint(draft)}>Create breakpoint</Button>
          ) : groupedAcrossChannels ? (
            <Typography variant="caption" color="text.secondary">
              A single-channel breakpoint is not applicable to this all-channel finding.
            </Typography>
          ) : (
            <Typography variant="caption" color="text.secondary">
              No compatible breakpoint condition is available for this finding.
            </Typography>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}

function groupSynchronizedFindings(
  suggestions: AnomalySuggestion[],
  numericChannelsAnalyzed: number,
): { suggestion: AnomalySuggestion; channelNames: string[] | null }[] {
  const groups = new Map<string, AnomalySuggestion[]>();
  for (const suggestion of suggestions) {
    if ((suggestion.type !== "Dropout" && suggestion.type !== "Flatline") ||
        suggestion.scope !== "Channel" || !suggestion.channelId) continue;
    const key = `${suggestion.type}:${suggestion.startSequence}:${suggestion.endSequence}`;
    const group = groups.get(key);
    if (group) group.push(suggestion);
    else groups.set(key, [suggestion]);
  }

  const synchronizedGroups = new Map<string, string[]>();
  if (numericChannelsAnalyzed > 1) {
    for (const [key, group] of groups) {
      const channels = new Map(group.map((suggestion) => [suggestion.channelId!, suggestion.channelName!]));
      if (channels.size === numericChannelsAnalyzed) {
        synchronizedGroups.set(key, [...channels.values()].sort((left, right) => left.localeCompare(right)));
      }
    }
  }

  const emittedGroups = new Set<string>();
  const displayed: { suggestion: AnomalySuggestion; channelNames: string[] | null }[] = [];
  for (const suggestion of suggestions) {
    const key = `${suggestion.type}:${suggestion.startSequence}:${suggestion.endSequence}`;
    const channelNames = suggestion.scope === "Channel"
      ? synchronizedGroups.get(key)
      : undefined;
    if (channelNames) {
      if (emittedGroups.has(key)) continue;
      emittedGroups.add(key);
      displayed.push({ suggestion, channelNames });
    } else {
      displayed.push({ suggestion, channelNames: null });
    }
  }
  return displayed;
}

function ScanSummary({ result, displayedSuggestions, filtered, onViewType, onClear }: {
  result: AnomalyScanResult;
  displayedSuggestions: { suggestion: AnomalySuggestion; channelNames: string[] | null }[];
  filtered: boolean;
  onViewType: (type: AnomalyType) => void;
  onClear: () => void;
}) {
  return (
    <Stack spacing={0.75}>
      <Typography variant="caption" color="text.secondary">
        {result.samplesAnalyzed.toLocaleString()} samples · {result.numericChannelsAnalyzed} channels
      </Typography>
      {result.truncated && (
        <Alert severity="warning" sx={{ py: 0 }}>
          Showing {displayedSuggestions.length.toLocaleString()} {displayedSuggestions.length === 1 ? "entry" : "entries"} for {result.totalSuggestionCount.toLocaleString()} matching findings. Highest signal strength: {result.maximumSeverity === null ? "unavailable" : `${(result.maximumSeverity * 100).toFixed(0)}%`}.
        </Alert>
      )}
      {!result.truncated && result.suggestions.length === 0 && (
        <Alert severity="info" sx={{ py: 0 }}>
          {filtered ? <>No findings match these filters. <Button size="small" onClick={onClear}>Clear filters</Button></> : "No unusual patterns found. This does not establish that the recording is healthy."}
        </Alert>
      )}
      <Typography variant="caption" color="text.secondary">
        {result.eligibleSuggestionCount.toLocaleString()} findings found · {displayedSuggestions.length.toLocaleString()} entries shown · {result.omittedSuggestionCount.toLocaleString()} not shown.
        Signal strength is a guide, not a probability of equipment failure.
      </Typography>
      {displayedSuggestions.some((item) => item.channelNames !== null) && (
        <Typography variant="caption" color="text.secondary">
          Missing-data and frozen-signal findings affecting all numeric channels over the same samples are grouped into one entry. A grouped frozen signal may reflect a recording-wide freeze or steady process conditions.
        </Typography>
      )}
      {result.countsByType.some((count) => count.eligibleCount > 0) && (
        <Stack spacing={0.25}>
          {result.countsByType.filter((count) => count.eligibleCount > 0).map((count) => (
            <Stack key={count.type} direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
              <Typography variant="caption" color="text.secondary">
                {anomalyTypeLabel(count.type)}: {count.eligibleCount.toLocaleString()} found, {displayedSuggestions.filter((item) => item.suggestion.type === count.type).length.toLocaleString()} shown
              </Typography>
              {!filtered && (
                <Button size="small" onClick={() => onViewType(count.type)}>
                  View {anomalyTypeLabel(count.type).toLowerCase()} findings
                </Button>
              )}
            </Stack>
          ))}
        </Stack>
      )}
      {result.recordingLevelSuggestionCount > 0 && (
        <Typography variant="caption" color="text.secondary">
          Recording-wide findings: {result.returnedRecordingLevelSuggestionCount.toLocaleString()} shown of {result.recordingLevelSuggestionCount.toLocaleString()} found.
        </Typography>
      )}
    </Stack>
  );
}

export function AnomalyScanPanel(props: AnomalyScanPanelProps) {
  return <AnomalyScanSession key={props.sessionId} {...props} />;
}

function AnomalyScanSession({ sessionId, channels = [], timestampOrigin = "Unix", onInitialScan, onJumpToSample, onBookmark, onCreateBreakpoint }: AnomalyScanPanelProps) {
  const [sensitivity, setSensitivity] = useState<AnomalySensitivity>("Balanced");
  const [anomalyType, setAnomalyType] = useState<AnomalyType | "">("");
  const [channelId, setChannelId] = useState("");
  const [result, setResult] = useState<AnomalyScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const started = useRef(false);
  const requestController = useRef<AbortController | null>(null);
  const numericChannels = channels.filter((channel) => !channel.valueType || channel.valueType === "Numeric");
  const selectedChannel = numericChannels.find((channel) => channel.channelId === channelId) ?? null;

  useEffect(() => () => {
    requestController.current?.abort();
    requestController.current = null;
  }, []);

  const handleSensitivityChange = (event: SelectChangeEvent<AnomalySensitivity>) => {
    const selected = sensitivities.find((value) => value === event.target.value);
    if (selected) setSensitivity(selected);
  };

  const handleScan = useCallback(async (selectedType = anomalyType, selectedChannelId = channelId) => {
    started.current = true;
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    setLoading(true);
    setCancelled(false);
    setError(null);
    setResult(null);
    try {
      let scan: AnomalyScanResult | undefined;
      for (let attempt = 0; attempt < 20; attempt++) {
        try {
          scan = await replayApi.scanAnomalies(sessionId, sensitivity, maximumSuggestions, controller.signal,
            selectedType || undefined, selectedChannelId || undefined);
          break;
        } catch (reason) {
          if (controller.signal.aborted || !(reason instanceof ApiError) || reason.status !== 429 || attempt === 19) throw reason;
          await new Promise<void>((resolve) => setTimeout(resolve, 150));
          if (controller.signal.aborted) return;
        }
      }
      if (scan && !controller.signal.aborted && requestController.current === controller) setResult(scan);
    } catch (reason) {
      if (!controller.signal.aborted && requestController.current === controller) {
        setError(reason instanceof Error ? reason.message : "Unable to scan this recording.");
      }
    } finally {
      if (requestController.current === controller) {
        requestController.current = null;
        setLoading(false);
      }
    }
  }, [anomalyType, channelId, sensitivity, sessionId]);

  useEffect(() => {
    if (!onInitialScan) return;
    onInitialScan();
    void handleScan();
  }, [handleScan, onInitialScan]);

  const changeFilters = (type: AnomalyType | "", channel: string) => {
    setAnomalyType(type);
    setChannelId(channel);
    if (started.current) void handleScan(type, channel);
  };
  const displayedSuggestions = result
    ? groupSynchronizedFindings(result.suggestions, result.numericChannelsAnalyzed)
    : [];

  const handleCancel = () => {
    requestController.current?.abort();
    requestController.current = null;
    setLoading(false);
    setCancelled(true);
  };

  return (
    <Stack spacing={1} sx={{ p: 1, minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary">
        Look for unusual patterns when needed. Up to {maximumSuggestions} findings are shown; replay position and saved data are unchanged.
      </Typography>
      <Stack direction="row" spacing={1}>
        <Button size="small" variant="contained" onClick={() => void handleScan()} disabled={loading}>
          {loading ? <CircularProgress size={18} color="inherit" aria-label="Finding anomalies" /> : "Find anomalies"}
        </Button>
        {loading && <Button size="small" onClick={handleCancel}>Cancel</Button>}
      </Stack>
      <details>
        <summary style={{ cursor: "pointer", fontSize: "0.8rem" }}>Sensitivity: {sensitivity}</summary>
      <FormControl size="small" fullWidth sx={{ mt: 1 }}>
        <InputLabel id="anomaly-sensitivity-label">Sensitivity</InputLabel>
        <Select
          labelId="anomaly-sensitivity-label"
          label="Sensitivity"
          value={sensitivity}
          onChange={handleSensitivityChange}
          disabled={loading}
        >
          {sensitivities.map((value) => <MenuItem key={value} value={value}>{value}</MenuItem>)}
        </Select>
      </FormControl>
      </details>
      <FormControl size="small" fullWidth>
        <InputLabel id="anomaly-type-label">Finding type</InputLabel>
        <Select<AnomalyType | "">
          labelId="anomaly-type-label"
          label="Finding type"
          value={anomalyType}
          onChange={(event) => {
            const selected = anomalyTypes.find((value) => value === event.target.value);
            if (selected || event.target.value === "") changeFilters(selected ?? "", channelId);
          }}
        >
          <MenuItem value="">All findings</MenuItem>
          {anomalyTypes.map((value) => <MenuItem key={value} value={value}>{anomalyTypeLabel(value)}</MenuItem>)}
        </Select>
      </FormControl>
      <Autocomplete
        size="small"
        options={numericChannels}
        value={selectedChannel}
        getOptionLabel={(channel) => numericChannels.filter((item) => item.name === channel.name).length > 1
          ? `${channel.name} (${channel.unit || "no unit"}; ${channel.channelId})` : channel.name}
        isOptionEqualToValue={(left, right) => left.channelId === right.channelId}
        getOptionKey={(channel) => channel.channelId}
        onChange={(_, selected) => changeFilters(anomalyType, selected?.channelId ?? "")}
        renderInput={(params) => <TextField {...params} label="Channel" placeholder="All channels" />}
      />
      {channelId && <Typography variant="caption" color="text.secondary">Recording-wide findings are excluded when a channel is selected.</Typography>}
      {loading && <Typography role="status" variant="caption">{anomalyType || channelId ? "Retrieving filtered findings…" : "Scanning recording…"}</Typography>}
      {cancelled && <Alert severity="info">Scan cancelled.</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
      {result && (
        <>
          <ScanSummary result={result} displayedSuggestions={displayedSuggestions} filtered={!!anomalyType || !!channelId} onViewType={(type) => changeFilters(type, channelId)}
            onClear={() => changeFilters("", "")} />
          {result.suggestions.length > 0 && (
            <Box component="ol" aria-label="Findings" sx={{ display: "flex", flexDirection: "column", gap: 1, p: 0, m: 0 }}>
              {displayedSuggestions.map(({ suggestion, channelNames }) => (
                <SuggestionCard
                  key={suggestion.id}
                  suggestion={suggestion}
                  timestampOrigin={timestampOrigin}
                  onJumpToSample={onJumpToSample}
                  onBookmark={onBookmark}
                  draft={channelNames ? null : anomalyBreakpointDraft(suggestion, channels)}
                  onCreateBreakpoint={onCreateBreakpoint ? (draft) => onCreateBreakpoint({ ...draft, sourceSessionId: sessionId }) : undefined}
                  groupedChannelNames={channelNames}
                />
              ))}
            </Box>
          )}
        </>
      )}
    </Stack>
  );
}
