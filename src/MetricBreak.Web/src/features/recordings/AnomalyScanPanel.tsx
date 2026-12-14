import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Typography,
} from "@mui/material";
import type { SelectChangeEvent } from "@mui/material/Select";
import { replayApi } from "./replayApi";
import type { AnomalyScanResult, AnomalySensitivity, AnomalySuggestion, AnomalyType } from "./anomalyScanTypes";

interface AnomalyScanPanelProps {
  sessionId: string;
  timestampOrigin?: "Unix" | "Elapsed";
  onJumpToSample: (sequence: number) => void;
}

const sensitivities: AnomalySensitivity[] = ["Conservative", "Balanced", "Sensitive"];
const anomalyTypes: AnomalyType[] = ["Spike", "Flatline", "StepChange", "Dropout"];
const maximumSuggestions = 100;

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
  const threshold = evidenceNumber(evidence, "detectionThreshold");
  const samplesPerBaseline = evidenceNumber(evidence, "samplesPerBaseline");
  const persistenceCount = evidenceNumber(evidence, "persistenceSampleCount");
  const persistenceNanoseconds = evidenceNumber(evidence, "persistenceNanoseconds");
  const transitionSequence = evidenceNumber(evidence, "transitionSequence");
  const confirmationSequence = evidenceNumber(evidence, "confirmationSequence");
  const previousMad = evidenceNumber(evidence, "previousMedianAbsoluteDeviation");
  const newMad = evidenceNumber(evidence, "newMedianAbsoluteDeviation");
  const direction = evidence.direction === 1 || evidence.direction === "Downward" ? "downward"
    : evidence.direction === 0 || evidence.direction === "Upward" ? "upward" : "unknown direction";
  const elapsedSeconds = persistenceNanoseconds === null ? null : persistenceNanoseconds / 1_000_000_000;

  return (
    <Stack spacing={0.5} sx={{ mt: 1 }}>
      <Typography variant="caption" sx={{ fontWeight: 600 }}>What this evidence means</Typography>
      <Typography variant="caption" color="text.secondary">
        The baseline changed {direction}, from {formatEvidenceNumber(previousBaseline)} to {formatEvidenceNumber(newBaseline)}
        {percentage === null ? "." : ` (${formatEvidenceNumber(percentage)}%).`}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        The detector compared medians from {formatEvidenceNumber(samplesPerBaseline)} samples on each side of the estimated transition at sample {formatEvidenceNumber(transitionSequence)}.
        It checked {formatEvidenceNumber(persistenceCount)} more samples and confirmed the change at sample {formatEvidenceNumber(confirmationSequence)}
        {elapsedSeconds === null ? "." : `, ${formatEvidenceNumber(elapsedSeconds)} seconds later.`}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        Median absolute deviation (MAD), a measure of variation around each baseline, was {formatEvidenceNumber(previousMad)} before and {formatEvidenceNumber(newMad)} after.
        Normalized deviation was {formatEvidenceNumber(normalizedDeviation)} against a threshold of {formatEvidenceNumber(threshold)}.
        {previousMad === 0 && newMad === 0 ? " With both MADs at zero, detection uses a small numerical floor, so normalized deviation can be very large. Ranking uses the threshold-reference severity and reduced heuristic confidence because statistical variability could not be estimated; neither is a probability." : " This is a relative change measure, not a probability."}
      </Typography>
    </Stack>
  );
}

function SuggestionCard({
  suggestion,
  timestampOrigin,
  onJumpToSample,
}: {
  suggestion: AnomalySuggestion;
  timestampOrigin: "Unix" | "Elapsed";
  onJumpToSample: (sequence: number) => void;
}) {
  return (
    <Card variant="outlined" component="li" sx={{ listStyle: "none" }}>
      <CardContent sx={{ p: 1.25, "&:last-child": { pb: 1.25 } }}>
        <Stack spacing={0.75}>
          <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center", gap: 1 }}>
            <Typography variant="subtitle2" sx={{ overflowWrap: "anywhere" }}>
              {suggestion.channelName ?? "Recording"} · {suggestion.type}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: "nowrap" }}>
              Severity {(suggestion.severityScore * 100).toFixed(0)}%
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
          <Box>
            <Button size="small" onClick={() => onJumpToSample(suggestion.triggerSequence)}>
              Jump to sample {suggestion.triggerSequence.toLocaleString()}
            </Button>
          </Box>
          <details>
            <summary style={{ cursor: "pointer", fontSize: "0.8rem" }}>
              Evidence · {suggestion.evidenceType}
            </summary>
            {suggestion.evidenceType === "StepChangeEvidence" ? (
              <>
                <StepChangeEvidenceExplanation evidence={suggestion.evidence} />
                <details>
                  <summary style={{ cursor: "pointer", fontSize: "0.75rem", marginTop: "0.5rem" }}>
                    Raw evidence (JSON)
                  </summary>
                  <EvidenceJson evidence={suggestion.evidence} />
                </details>
              </>
            ) : (
              <EvidenceJson evidence={suggestion.evidence} />
            )}
          </details>
          {suggestion.suggestedBreakpointType && (
            <Typography variant="caption" color="text.secondary">
              Optional proposal: {suggestion.suggestedBreakpointType}
            </Typography>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}

function ScanSummary({ result, filtered, onViewType }: {
  result: AnomalyScanResult;
  filtered: boolean;
  onViewType: (type: AnomalyType) => void;
}) {
  return (
    <Stack spacing={0.75}>
      <Typography variant="caption" color="text.secondary">
        {result.samplesAnalyzed.toLocaleString()} samples · {result.numericChannelsAnalyzed} numeric channels · {result.algorithmVersion}
      </Typography>
      {result.truncated && (
        <Alert severity="warning" sx={{ py: 0 }}>
          Showing {result.suggestions.length.toLocaleString()} of {result.totalSuggestionCount.toLocaleString()} findings. Highest severity across all findings: {result.maximumSeverity === null ? "unavailable" : `${(result.maximumSeverity * 100).toFixed(0)}%`}.
        </Alert>
      )}
      {!result.truncated && result.suggestions.length === 0 && (
        <Alert severity="info" sx={{ py: 0 }}>
          {filtered ? "No candidates match the selected anomaly type." : "No candidates found. This does not establish that the recording is healthy."}
        </Alert>
      )}
      <Typography variant="caption" color="text.secondary">
        {result.eligibleSuggestionCount.toLocaleString()} eligible findings · {result.suggestions.length.toLocaleString()} returned · {result.omittedSuggestionCount.toLocaleString()} omitted.
        Scores are heuristic, not probabilities of equipment failure.
      </Typography>
      {result.countsByType.some((count) => count.eligibleCount > 0) && (
        <Stack spacing={0.25}>
          {result.countsByType.filter((count) => count.eligibleCount > 0).map((count) => (
            <Stack key={count.type} direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
              <Typography variant="caption" color="text.secondary">
                {count.type}: {count.eligibleCount.toLocaleString()} detected, {count.returnedCount.toLocaleString()} returned
              </Typography>
              {!filtered && (
                <Button size="small" onClick={() => onViewType(count.type)}>
                  View {count.type.toLowerCase()} findings
                </Button>
              )}
            </Stack>
          ))}
        </Stack>
      )}
      {result.recordingLevelSuggestionCount > 0 && (
        <Typography variant="caption" color="text.secondary">
          Recording-level findings: {result.returnedRecordingLevelSuggestionCount.toLocaleString()} returned of {result.recordingLevelSuggestionCount.toLocaleString()} detected.
        </Typography>
      )}
    </Stack>
  );
}

export function AnomalyScanPanel({ sessionId, timestampOrigin = "Unix", onJumpToSample }: AnomalyScanPanelProps) {
  const [sensitivity, setSensitivity] = useState<AnomalySensitivity>("Balanced");
  const [anomalyType, setAnomalyType] = useState<AnomalyType | "">("");
  const [result, setResult] = useState<AnomalyScanResult | null>(null);
  const [resultFiltered, setResultFiltered] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const requestController = useRef<AbortController | null>(null);

  useEffect(() => () => {
    requestController.current?.abort();
    requestController.current = null;
  }, []);

  const handleSensitivityChange = (event: SelectChangeEvent<AnomalySensitivity>) => {
    const selected = sensitivities.find((value) => value === event.target.value);
    if (selected) setSensitivity(selected);
  };

  const handleScan = async (selectedType = anomalyType) => {
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    setLoading(true);
    setError(null);
    try {
      const scan = await replayApi.scanAnomalies(sessionId, sensitivity, maximumSuggestions, controller.signal, selectedType || undefined);
      if (!controller.signal.aborted && requestController.current === controller) {
        setResult(scan);
        setResultFiltered(selectedType !== "");
      }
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
  };

  const handleCancel = () => requestController.current?.abort();

  return (
    <Stack spacing={1} sx={{ p: 1, minWidth: 0 }}>
      <Typography variant="subtitle2">Statistical anomaly scan</Typography>
      <Typography variant="caption" color="text.secondary">
        Scans on demand and shows up to {maximumSuggestions} ranked findings. Replay position and saved data are unchanged.
      </Typography>
      <FormControl size="small" fullWidth>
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
      <FormControl size="small" fullWidth>
        <InputLabel id="anomaly-type-label">Anomaly type</InputLabel>
        <Select<AnomalyType | "">
          labelId="anomaly-type-label"
          label="Anomaly type"
          value={anomalyType}
          onChange={(event) => {
            const selected = anomalyTypes.find((value) => value === event.target.value);
            if (selected || event.target.value === "") setAnomalyType(selected ?? "");
          }}
          disabled={loading}
        >
          <MenuItem value="">All types</MenuItem>
          {anomalyTypes.map((value) => <MenuItem key={value} value={value}>{value}</MenuItem>)}
        </Select>
      </FormControl>
      <Stack direction="row" spacing={1}>
        <Button size="small" variant="contained" onClick={() => void handleScan()} disabled={loading}>
          {loading ? <CircularProgress size={18} color="inherit" aria-label="Scanning recording" /> : "Scan recording"}
        </Button>
        {loading && <Button size="small" onClick={handleCancel}>Cancel</Button>}
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
      {result && (
        <>
          <ScanSummary result={result} filtered={resultFiltered} onViewType={(type) => {
            setAnomalyType(type);
            void handleScan(type);
          }} />
          {result.suggestions.length > 0 && (
            <Box component="ol" aria-label="Anomaly scan results" sx={{ display: "flex", flexDirection: "column", gap: 1, p: 0, m: 0 }}>
              {result.suggestions.map((suggestion) => (
                <SuggestionCard
                  key={suggestion.id}
                  suggestion={suggestion}
                  timestampOrigin={timestampOrigin}
                  onJumpToSample={onJumpToSample}
                />
              ))}
            </Box>
          )}
        </>
      )}
    </Stack>
  );
}
