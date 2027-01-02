import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  CardActionArea,
  CardContent,
  Checkbox,
  CircularProgress,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
  ToggleButton,
  ToggleButtonGroup,
} from "@mui/material";
import type { SelectChangeEvent } from "@mui/material/Select";
import { ApiError } from "../../shared/api/httpClient";
import type { ChannelMetadata } from "./channelMetadata";
import type { ChartSequenceRange } from "./chartDataZoom";
import { replayApi } from "./replayApi";
import { anomalyBreakpointDraft } from "./anomalyBreakpointDraft";
import type { BreakpointDialogDraft } from "./BreakpointDialog";
import type { AnomalyEpisode, AnomalyGateOperator, AnomalyScanNoiseFilters, AnomalyScanResult, AnomalySensitivity, AnomalySuggestion, AnomalyType } from "./anomalyScanTypes";

export interface TimelineScanState {
  sessionId: string;
  loading: boolean;
  result: AnomalyScanResult | null;
  error: string | null;
  cancelled: boolean;
}

interface AnomalyScanPanelProps {
  onScanStateChange?: (state: TimelineScanState) => void;
  sessionId: string;
  channels?: ChannelMetadata[];
  onInitialScan?: () => void;
  deferInitialScan?: boolean;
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
const defaultVisibleResults = 5;
const gateOperators: AnomalyGateOperator[] = ["GreaterThan", "GreaterThanOrEqual", "LessThan", "LessThanOrEqual", "Equal", "NotEqual"];
const gateOperatorLabels: Readonly<Record<AnomalyGateOperator, string>> = {
  GreaterThan: ">",
  GreaterThanOrEqual: "≥",
  LessThan: "<",
  LessThanOrEqual: "≤",
  Equal: "=",
  NotEqual: "≠",
};

function anomalyTypeLabel(type: string): string {
  return anomalyTypeLabels[type] ?? type;
}

function parseOptionalNonNegative(value: string): number | undefined {
  if (value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : Number.NaN;
}

function secondsToNanoseconds(seconds: number): number {
  return Math.round(seconds * 1_000_000_000);
}

function hasNoiseFilters(filters: AnomalyScanNoiseFilters | undefined): boolean {
  return !!filters && (
    filters.minimumSpikeDelta !== undefined ||
    filters.minimumStepDelta !== undefined ||
    filters.minimumFlatlineDurationNanoseconds !== undefined ||
    filters.suppressIdleFlatlines === true ||
    !!filters.activeStateGate
  );
}

function episodeScopeLabel(episode: AnomalyEpisode): string {
  if (episode.channels.length > 1) return "Multiple channels";
  if (episode.channels.length === 1) return "Single channel";
  return episode.containsRecordingLevelFinding ? "Recording-wide" : "No channel";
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
}: {
  suggestion: AnomalySuggestion;
  timestampOrigin: "Unix" | "Elapsed";
  onJumpToSample: (sequence: number, channelId?: string, range?: ChartSequenceRange) => void;
  draft: BreakpointDialogDraft | null;
  onBookmark?: (suggestion: AnomalySuggestion) => void;
  onCreateBreakpoint?: (draft: BreakpointDialogDraft) => void;
}) {
  const domainText = useDomainText();
  const navigate = () => onJumpToSample(
    suggestion.triggerSequence,
    suggestion.scope === "Channel" ? suggestion.channelId ?? undefined : undefined,
    { startSequence: suggestion.startSequence, endSequence: suggestion.endSequence },
  );
  return (
    <Card variant="outlined" component="li" sx={{ listStyle: "none" }}>
      <CardContent sx={{ p: 1.25, "&:last-child": { pb: 1.25 } }}>
        <Stack spacing={0.75}>
          <CardActionArea onClick={navigate} aria-label={`Zoom to ${suggestion.channelName ?? "Recording"} ${anomalyTypeLabel(suggestion.type)} at sample ${suggestion.triggerSequence}`}>
          <Stack spacing={0.75}>
            <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center", gap: 1 }}>
              <Typography variant="subtitle2" sx={{ overflowWrap: "anywhere" }}>
                {suggestion.channelName ?? domainText("Recording")} · {anomalyTypeLabel(suggestion.type)}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: "nowrap" }}>
                Signal strength {(suggestion.severityScore * 100).toFixed(0)}%
              </Typography>
            </Stack>
            <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
              {suggestion.summary}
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
            {suggestion.evidenceType === "StepChangeEvidence" ? (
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

function EpisodeCard({ episode, timestampOrigin, onJumpToSample, renderFinding }: {
  episode: AnomalyEpisode;
  timestampOrigin: "Unix" | "Elapsed";
  onJumpToSample: AnomalyScanPanelProps["onJumpToSample"];
  renderFinding: (finding: AnomalySuggestion) => React.ReactNode;
}) {
  const domainText = useDomainText();
  const [expanded, setExpanded] = useState(false);
  const [visibleCount, setVisibleCount] = useState(50);
  const range = { startSequence: episode.startSequence, endSequence: episode.endSequence };
  return (
    <Card component="li" variant="outlined" sx={{ listStyle: "none" }}>
      <CardContent sx={{ p: 1.25, "&:last-child": { pb: 1.25 } }}>
        <Stack spacing={0.75}>
          <CardActionArea onClick={() => setExpanded(value => !value)} aria-expanded={expanded}
            aria-label={`${expanded ? "Collapse" : "Expand"} episode at sample ${episode.startSequence}`}>
            <Stack spacing={0.5}>
              <Typography variant="subtitle2">
                {episode.findingCount} {episode.findingCount === 1 ? "finding" : "findings"} · {episode.channels.length} {episode.channels.length === 1 ? "channel" : "channels"} · {episodeScopeLabel(episode)} · Max severity {(episode.maximumSeverity * 100).toFixed(0)}%
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Samples {episode.startSequence.toLocaleString()}–{episode.endSequence.toLocaleString()}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {formatTimestamp(episode.startTimestampNanoseconds, timestampOrigin)} – {formatTimestamp(episode.endTimestampNanoseconds, timestampOrigin)}
              </Typography>
              <Typography variant="caption" sx={{ overflowWrap: "anywhere" }}>
                Affected channels: {episode.channels.map(channel => channel.channelName).join(", ") || "None specified"}
                {episode.containsRecordingLevelFinding && domainText(" · Recording-wide finding")}
              </Typography>
              <Typography variant="caption" color="primary">{expanded ? "Hide findings" : "Show findings"}</Typography>
            </Stack>
          </CardActionArea>
          <Stack direction="row" sx={{ flexWrap: "wrap" }}>
            <Button size="small" onClick={() => onJumpToSample(episode.startSequence, undefined, range)}>Go to episode start</Button>
            <Button size="small" onClick={() => onJumpToSample(episode.endSequence, undefined, range)}>Go to episode end</Button>
          </Stack>
          {expanded && <Box component="ol" aria-label="Episode findings" sx={{ display: "flex", flexDirection: "column", gap: 1, p: 0, m: 0 }}>
            {episode.findings.slice(0, visibleCount).map(renderFinding)}
          </Box>}
          {expanded && visibleCount < episode.findings.length && <Button size="small"
            onClick={() => setVisibleCount(count => count + 50)}>Show more findings ({episode.findings.length - visibleCount} remaining)</Button>}
        </Stack>
      </CardContent>
    </Card>
  );
}

function ScanSummary({ result, grouped, filtered, onViewType, onClear }: {
  result: AnomalyScanResult;
  grouped: boolean;
  filtered: boolean;
  onViewType: (type: AnomalyType) => void;
  onClear: () => void;
}) {
  const domainText = useDomainText();
  const grouping = grouped ? result.episodeGrouping : undefined;
  const displayedSuggestions = grouping ? grouping.episodes.flatMap(episode => episode.findings) : result.suggestions;
  return (
    <Stack spacing={0.75}>
      <Typography variant="caption" color="text.secondary">
        {result.samplesAnalyzed.toLocaleString()} samples · {result.numericChannelsAnalyzed} channels
      </Typography>
      {!grouping && result.truncated && (
        <Alert severity="warning" sx={{ py: 0 }}>
          Showing {displayedSuggestions.length.toLocaleString()} {displayedSuggestions.length === 1 ? "entry" : "entries"} for {result.totalSuggestionCount.toLocaleString()} matching findings. Highest signal strength: {result.maximumSeverity === null ? "unavailable" : `${(result.maximumSeverity * 100).toFixed(0)}%`}.
        </Alert>
      )}
      {(result.suppressedSuggestionCount ?? 0) > 0 && (
        <Alert severity="info" sx={{ py: 0 }}>
          {(result.suppressedSuggestionCount ?? 0).toLocaleString()} {(result.suppressedSuggestionCount ?? 0) === 1 ? "finding was" : "findings were"} hidden by noise filters.
        </Alert>
      )}
      {result.eligibleSuggestionCount === 0 && (
        <Alert severity="info" sx={{ py: 0 }}>
          {filtered || (result.suppressedSuggestionCount ?? 0) > 0
            ? <>No findings match these filters. <Button size="small" onClick={onClear}>Clear filters</Button></>
            : domainText("No unusual patterns found. This does not establish that the recording is healthy.")}
        </Alert>
      )}
      {grouping ? (
        <>
          <Typography variant="caption" color="text.secondary">
            {grouping.returnedEpisodeCount.toLocaleString()} of {grouping.totalEpisodeCount.toLocaleString()} grouped episodes shown · {grouping.returnedFindingCount.toLocaleString()} findings shown · {grouping.processedFindingCount.toLocaleString()} of {grouping.eligibleFindingCount.toLocaleString()} findings processed.
          </Typography>
          {grouping.processingOmittedFindingCount > 0 && <Alert severity="warning" sx={{ py: 0 }}>
            Processing limit: {grouping.processingOmittedFindingCount.toLocaleString()} findings were not grouped. The highest-ranked {grouping.processingLimit.toLocaleString()} findings were processed; episode membership and counts may be incomplete.
          </Alert>}
          {grouping.displayOmittedEpisodeCount > 0 && <Alert severity="warning" sx={{ py: 0 }}>
            Display limit: {grouping.displayOmittedEpisodeCount.toLocaleString()} episodes ({grouping.displayOmittedFindingCount.toLocaleString()} processed findings) are not shown.
          </Alert>}
          <Typography variant="caption" color="text.secondary">Episodes group nearby findings by time only. Temporal correlation does not establish a root cause.</Typography>
        </>
      ) : <Typography variant="caption" color="text.secondary">
        {result.eligibleSuggestionCount.toLocaleString()} findings found · {displayedSuggestions.length.toLocaleString()} entries shown · {result.omittedSuggestionCount.toLocaleString()} not shown.
      </Typography>}
      <Typography variant="caption" color="text.secondary">Signal strength is a guide, not a probability of equipment failure.</Typography>
      {result.countsByType.some((count) => count.eligibleCount > 0) && (
        <Stack spacing={0.25}>
          {result.countsByType.filter((count) => count.eligibleCount > 0).map((count) => (
            <Stack key={count.type} direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
              <Typography variant="caption" color="text.secondary">
                {anomalyTypeLabel(count.type)}: {count.eligibleCount.toLocaleString()} found, {displayedSuggestions.filter((item) => item.type === count.type).length.toLocaleString()} shown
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
        <Typography variant="caption" color="text.secondary">{domainText("Recording-wide findings: ")}{displayedSuggestions.filter(finding => finding.scope === "Recording").length.toLocaleString()} shown of {result.recordingLevelSuggestionCount.toLocaleString()} found.
        </Typography>
      )}
    </Stack>
  );
}

export function AnomalyScanPanel(props: AnomalyScanPanelProps) {
  return <AnomalyScanSession key={props.sessionId} {...props} />;
}

function AnomalyScanSession({ sessionId, channels = [], timestampOrigin = "Unix", onInitialScan, deferInitialScan = false, onJumpToSample, onBookmark, onCreateBreakpoint, onScanStateChange }: AnomalyScanPanelProps) {
  const domainText = useDomainText();
  const [sensitivity, setSensitivity] = useState<AnomalySensitivity>("Balanced");
  const [anomalyType, setAnomalyType] = useState<AnomalyType | "">("");
  const [channelId, setChannelId] = useState("");
  const [result, setResult] = useState<AnomalyScanResult | null>(null);
  const [view, setView] = useState<"episodes" | "individual">("episodes");
  const [showAllResults, setShowAllResults] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  useEffect(() => {
    onScanStateChange?.({ sessionId, loading, result, error, cancelled });
  }, [sessionId, loading, result, error, cancelled, onScanStateChange]);
  const [minimumSpikeDelta, setMinimumSpikeDelta] = useState("");
  const [minimumStepDelta, setMinimumStepDelta] = useState("");
  const [minimumFlatlineDurationSeconds, setMinimumFlatlineDurationSeconds] = useState("");
  const [suppressIdleFlatlines, setSuppressIdleFlatlines] = useState(false);
  const [idleFlatlineMagnitude, setIdleFlatlineMagnitude] = useState("0");
  const [gateChannelId, setGateChannelId] = useState("");
  const [gateOperator, setGateOperator] = useState<AnomalyGateOperator>("GreaterThan");
  const [gateThreshold, setGateThreshold] = useState("");
  const [secondGateChannelId, setSecondGateChannelId] = useState("");
  const [secondGateOperator, setSecondGateOperator] = useState<AnomalyGateOperator>("GreaterThan");
  const [secondGateThreshold, setSecondGateThreshold] = useState("");
  const [gateGraceSeconds, setGateGraceSeconds] = useState("");
  const started = useRef(false);
  const requestController = useRef<AbortController | null>(null);
  const numericChannels = channels.filter((channel) => !channel.valueType || channel.valueType === "Numeric");
  const selectedChannel = numericChannels.find((channel) => channel.channelId === channelId) ?? null;
  const gateChannel = numericChannels.find((channel) => channel.channelId === gateChannelId) ?? null;
  const secondGateChannel = numericChannels.find((channel) => channel.channelId === secondGateChannelId) ?? null;
  const distinctUnits = new Set(numericChannels.map((channel) => channel.unit).filter((unit): unit is string => !!unit));
  const mixedUnits = distinctUnits.size > 1;

  useEffect(() => () => {
    requestController.current?.abort();
    requestController.current = null;
  }, []);

  const handleSensitivityChange = (event: SelectChangeEvent<AnomalySensitivity>) => {
    const selected = sensitivities.find((value) => value === event.target.value);
    if (selected) setSensitivity(selected);
  };

  const buildNoiseFilters = useCallback((): AnomalyScanNoiseFilters | string => {
    const spikeDelta = parseOptionalNonNegative(minimumSpikeDelta);
    const stepDelta = parseOptionalNonNegative(minimumStepDelta);
    const durationSeconds = parseOptionalNonNegative(minimumFlatlineDurationSeconds);
    const idleMagnitude = parseOptionalNonNegative(idleFlatlineMagnitude);
    const graceSeconds = parseOptionalNonNegative(gateGraceSeconds);
    if ([spikeDelta, stepDelta, durationSeconds, idleMagnitude, graceSeconds].some((value) => Number.isNaN(value)))
      return "Noise filters must use finite numbers greater than or equal to zero.";
    const filters: AnomalyScanNoiseFilters = {};
    if (spikeDelta !== undefined) filters.minimumSpikeDelta = spikeDelta;
    if (stepDelta !== undefined) filters.minimumStepDelta = stepDelta;
    if (durationSeconds !== undefined) filters.minimumFlatlineDurationNanoseconds = secondsToNanoseconds(durationSeconds);
    if (suppressIdleFlatlines) {
      filters.suppressIdleFlatlines = true;
      filters.idleFlatlineMagnitude = idleMagnitude ?? 0;
    }
    const clauses: NonNullable<AnomalyScanNoiseFilters["activeStateGate"]>["clauses"] = [];
    if (gateChannelId) {
      const threshold = Number(gateThreshold);
      if (gateThreshold.trim() === "" || !Number.isFinite(threshold))
        return "The active-state gate needs a finite threshold.";
      clauses.push({ channelId: gateChannelId, operator: gateOperator, threshold });
    }
    if (secondGateChannelId) {
      const threshold = Number(secondGateThreshold);
      if (secondGateThreshold.trim() === "" || !Number.isFinite(threshold))
        return "The second gate clause needs a finite threshold.";
      clauses.push({ channelId: secondGateChannelId, operator: secondGateOperator, threshold });
    }
    if (clauses.length > 0) {
      filters.activeStateGate = {
        clauses,
        ...(graceSeconds !== undefined ? { transitionGraceNanoseconds: secondsToNanoseconds(graceSeconds) } : {}),
      };
    } else if (graceSeconds !== undefined && graceSeconds > 0) {
      return "A transition grace window requires an active-state gate.";
    }
    return filters;
  }, [gateChannelId, gateGraceSeconds, gateOperator, gateThreshold, idleFlatlineMagnitude, minimumFlatlineDurationSeconds,
    minimumSpikeDelta, minimumStepDelta, secondGateChannelId, secondGateOperator, secondGateThreshold, suppressIdleFlatlines]);

  const handleScan = useCallback(async (selectedType = anomalyType, selectedChannelId = channelId, ignoreNoiseFilters = false) => {
    const noiseFilters = ignoreNoiseFilters ? {} : buildNoiseFilters();
    if (typeof noiseFilters === "string") {
      setError(noiseFilters);
      return;
    }
    started.current = true;
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    setLoading(true);
    setCancelled(false);
    setError(null);
    setResult(null);
    setShowAllResults(false);
    try {
      let scan: AnomalyScanResult | undefined;
      for (let attempt = 0; attempt < 20; attempt++) {
        try {
          scan = hasNoiseFilters(noiseFilters)
            ? await replayApi.scanAnomalies(sessionId, sensitivity, maximumSuggestions, controller.signal,
              selectedType || undefined, selectedChannelId || undefined, noiseFilters)
            : await replayApi.scanAnomalies(sessionId, sensitivity, maximumSuggestions, controller.signal,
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
        setError(reason instanceof Error ? reason.message : domainText("Unable to scan this recording."));
      }
    } finally {
      if (requestController.current === controller) {
        requestController.current = null;
        setLoading(false);
      }
    }
  }, [anomalyType, buildNoiseFilters, channelId, sensitivity, sessionId, domainText]);

  useEffect(() => {
    if (!onInitialScan) return;
    if (!deferInitialScan) {
      onInitialScan();
      void handleScan();
      return;
    }
    // Let the chart's initial range request start first. The scan is not a
    // prerequisite for rendering or replay; manual scanning wins if requested.
    const timer = window.setTimeout(() => {
      onInitialScan();
      if (!started.current) void handleScan();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [handleScan, onInitialScan, deferInitialScan]);

  const changeFilters = (type: AnomalyType | "", channel: string) => {
    setAnomalyType(type);
    setChannelId(channel);
    if (started.current) void handleScan(type, channel);
  };
  const grouped = view === "episodes" && !!result?.episodeGrouping;
  const groupedEpisodes = grouped ? result!.episodeGrouping!.episodes : [];
  const visibleEpisodes = showAllResults ? groupedEpisodes : groupedEpisodes.slice(0, defaultVisibleResults);
  const hiddenEpisodeCount = groupedEpisodes.length - visibleEpisodes.length;
  const individualFindings = result?.suggestions ?? [];
  const visibleFindings = showAllResults ? individualFindings : individualFindings.slice(0, defaultVisibleResults);
  const hiddenFindingCount = individualFindings.length - visibleFindings.length;
  const renderFinding = (suggestion: AnomalySuggestion) => (
    <SuggestionCard key={suggestion.id} suggestion={suggestion} timestampOrigin={timestampOrigin}
      onJumpToSample={onJumpToSample} onBookmark={onBookmark}
      draft={anomalyBreakpointDraft(suggestion, channels)}
      onCreateBreakpoint={onCreateBreakpoint ? (draft) => onCreateBreakpoint({ ...draft, sourceSessionId: sessionId }) : undefined} />
  );

  const handleCancel = () => {
    requestController.current?.abort();
    requestController.current = null;
    setLoading(false);
    setCancelled(true);
  };

  return (
    <Stack spacing={1} sx={{ p: 1, minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary">
        Look for unusual patterns when needed. Up to {maximumSuggestions} episode cards or individual findings are shown; expanded episodes may contain more. Replay position and saved data are unchanged.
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
      {channelId && <Typography variant="caption" color="text.secondary">{domainText("Recording-wide findings are excluded when a channel is selected.")}</Typography>}
      <details>
        <summary style={{ cursor: "pointer", fontSize: "0.8rem" }}>Noise filters</summary>
        <Stack spacing={1} sx={{ mt: 1 }}>
          <Typography variant="caption" color="text.secondary">
            Optional floors stay off until you enter them. They apply on the next scan. Dropouts stay visible as data-quality findings.
          </Typography>
          {mixedUnits && (minimumSpikeDelta.trim() !== "" || minimumStepDelta.trim() !== "") && (
            <Alert severity="warning" sx={{ py: 0 }}>
              Spike and step floors use each channel’s own units. This recording mixes units, so one floor is not comparable across channels.
            </Alert>
          )}
          <TextField size="small" label="Minimum spike change" value={minimumSpikeDelta}
            onChange={(event) => setMinimumSpikeDelta(event.target.value)} disabled={loading}
            helperText="Channel units. Leave blank to keep current spike detection." />
          <TextField size="small" label="Minimum sudden-change size" value={minimumStepDelta}
            onChange={(event) => setMinimumStepDelta(event.target.value)} disabled={loading}
            helperText="Channel units. Leave blank to keep current step-change detection." />
          <TextField size="small" label="Minimum frozen-signal duration (seconds)" value={minimumFlatlineDurationSeconds}
            onChange={(event) => setMinimumFlatlineDurationSeconds(event.target.value)} disabled={loading} />
          <FormControlLabel
            control={<Checkbox checked={suppressIdleFlatlines} onChange={(_, checked) => setSuppressIdleFlatlines(checked)} disabled={loading} />}
            label="Hide frozen signals near zero"
          />
          {suppressIdleFlatlines && (
            <TextField size="small" label="Idle magnitude around zero" value={idleFlatlineMagnitude}
              onChange={(event) => setIdleFlatlineMagnitude(event.target.value)} disabled={loading} />
          )}
          <Autocomplete
            size="small"
            options={numericChannels}
            value={gateChannel}
            getOptionLabel={(channel) => channel.name}
            isOptionEqualToValue={(left, right) => left.channelId === right.channelId}
            getOptionKey={(channel) => channel.channelId}
            onChange={(_, selected) => setGateChannelId(selected?.channelId ?? "")}
            renderInput={(params) => <TextField {...params} label="Active-state channel" placeholder="No gate" />}
            disabled={loading}
          />
          {gateChannelId && (
            <Stack direction="row" spacing={1}>
              <FormControl size="small" sx={{ minWidth: 88 }}>
                <InputLabel id="anomaly-gate-operator-label">Gate</InputLabel>
                <Select<AnomalyGateOperator>
                  labelId="anomaly-gate-operator-label"
                  label="Gate"
                  value={gateOperator}
                  onChange={(event) => setGateOperator(event.target.value)}
                  disabled={loading}
                >
                  {gateOperators.map((value) => <MenuItem key={value} value={value}>{gateOperatorLabels[value]}</MenuItem>)}
                </Select>
              </FormControl>
              <TextField size="small" label="Gate threshold" value={gateThreshold}
                onChange={(event) => setGateThreshold(event.target.value)} disabled={loading} fullWidth />
            </Stack>
          )}
          <Autocomplete
            size="small"
            options={numericChannels}
            value={secondGateChannel}
            getOptionLabel={(channel) => channel.name}
            isOptionEqualToValue={(left, right) => left.channelId === right.channelId}
            getOptionKey={(channel) => channel.channelId}
            onChange={(_, selected) => setSecondGateChannelId(selected?.channelId ?? "")}
            renderInput={(params) => <TextField {...params} label="Second active-state channel" placeholder="Optional AND clause" />}
            disabled={loading}
          />
          {secondGateChannelId && (
            <Stack direction="row" spacing={1}>
              <FormControl size="small" sx={{ minWidth: 88 }}>
                <InputLabel id="anomaly-second-gate-operator-label">Second gate</InputLabel>
                <Select<AnomalyGateOperator>
                  labelId="anomaly-second-gate-operator-label"
                  label="Second gate"
                  value={secondGateOperator}
                  onChange={(event) => setSecondGateOperator(event.target.value)}
                  disabled={loading}
                >
                  {gateOperators.map((value) => <MenuItem key={value} value={value}>{gateOperatorLabels[value]}</MenuItem>)}
                </Select>
              </FormControl>
              <TextField size="small" label="Second gate threshold" value={secondGateThreshold}
                onChange={(event) => setSecondGateThreshold(event.target.value)} disabled={loading} fullWidth />
            </Stack>
          )}
          {(gateChannelId || secondGateChannelId) && (
            <TextField size="small" label="Transition grace (seconds)" value={gateGraceSeconds}
              onChange={(event) => setGateGraceSeconds(event.target.value)} disabled={loading}
              helperText="Hides spikes, sudden changes, and frozen signals around gate on/off transitions." />
          )}
        </Stack>
      </details>
      {loading && <Typography role="status" variant="caption">{anomalyType || channelId ? "Retrieving filtered findings…" : domainText("Scanning recording…")}</Typography>}
      {cancelled && <Alert severity="info">Scan cancelled.</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
      {result && (
        <>
          {result.episodeGrouping && <ToggleButtonGroup size="small" exclusive value={view}
            aria-label="Anomaly result view" onChange={(_, selected: "episodes" | "individual" | null) => { if (selected) setView(selected); }}>
            <ToggleButton value="episodes">Episodes</ToggleButton>
            <ToggleButton value="individual">Individual findings</ToggleButton>
          </ToggleButtonGroup>}
          <ScanSummary result={result} grouped={grouped} filtered={!!anomalyType || !!channelId} onViewType={(type) => changeFilters(type, channelId)}
            onClear={() => changeFilters("", "")} />
          {(result.suppressedSuggestionCount ?? 0) > 0 && (
            <Button size="small" onClick={() => void handleScan(anomalyType, channelId, true)} disabled={loading}>
              Show hidden findings
            </Button>
          )}
          {grouped ? (
            <>
              <Box component="ol" aria-label="Anomaly episodes" sx={{ display: "flex", flexDirection: "column", gap: 1, p: 0, m: 0 }}>
                {visibleEpisodes.map(episode => <EpisodeCard key={episode.id}
                  episode={episode} timestampOrigin={timestampOrigin} onJumpToSample={onJumpToSample} renderFinding={renderFinding} />)}
              </Box>
              {hiddenEpisodeCount > 0 && (
                <Button size="small" onClick={() => setShowAllResults(true)}>
                  Show {hiddenEpisodeCount.toLocaleString()} additional {hiddenEpisodeCount === 1 ? "episode" : "episodes"}
                </Button>
              )}
            </>
          ) : result.suggestions.length > 0 && (
            <>
              <Box component="ol" aria-label="Findings" sx={{ display: "flex", flexDirection: "column", gap: 1, p: 0, m: 0 }}>
                {visibleFindings.map(renderFinding)}
              </Box>
              {hiddenFindingCount > 0 && (
                <Button size="small" onClick={() => setShowAllResults(true)}>
                  Show {hiddenFindingCount.toLocaleString()} additional {hiddenFindingCount === 1 ? "finding" : "findings"}
                </Button>
              )}
            </>
          )}
        </>
      )}
    </Stack>
  );
}
