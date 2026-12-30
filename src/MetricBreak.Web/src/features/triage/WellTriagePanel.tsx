import { useEffect, useRef, useState } from "react";
import {
  Alert, Box, Button, Chip, LinearProgress, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, Typography,
} from "@mui/material";
import { recordingCatalogApi, type RecordingCatalogItem } from "../recordings/recordingCatalogApi";
import { TreatmentIdentityIndicator } from "../recordings/TreatmentIdentityIndicator";
import type { CreateSessionResponse } from "../recordings/recordingTypes";
import { useSessionHandoff } from "../recordings/useSessionHandoff";
import { triageApi, type TriageFile } from "./triageApi";
import { createDefaultTriageRules, isRuleEnabled, rulesFromDrafts, type TriageRuleDraft } from "./triageRules";
import { createFracQaQcProfile } from "./fracQaQcProfile";
import { TriageRulesEditor } from "./TriageRulesEditor";
import { sortedResults, triageVerdict } from "./triageVerdict";

interface WellRow {
  recordingId: string;
  file?: TriageFile;
  error?: string;
}

export interface WellTriageCache {
  projectId: string;
  catalogKey: string;
  rows: WellRow[];
  rules: TriageRuleDraft[];
  scannedAt: string;
}

function catalogKey(recordings: RecordingCatalogItem[]) {
  return JSON.stringify(recordings.map(r => [r.recordingId, r.sourceContentHash, r.sourceSizeInBytes]).sort());
}

function ordered(recordings: RecordingCatalogItem[]) {
  return [...recordings].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })
    || a.recordingId.localeCompare(b.recordingId));
}

function span(file?: TriageFile) {
  if (file?.startTimestampNanoseconds == null || file.endTimestampNanoseconds == null) return "—";
  const duration = (file.endTimestampNanoseconds - file.startTimestampNanoseconds) / 60_000_000_000;
  return Number.isFinite(duration) && duration >= 0 ? duration.toFixed(1) + " min" : "—";
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "Unable to complete the request.";
}

function verdict(row?: WellRow) {
  if (!row) return { label: "Not scanned", color: "default" as const };
  if (!row.file || row.file.status === "Failed") return { label: "Scan failed", color: "error" as const };
  const result = triageVerdict(row.file);
  if (result.verdict === "matched") return { label: "Review", color: "warning" as const };
  if (result.verdict === "no-match") return { label: "No findings", color: "success" as const };
  return { label: "Not fully evaluated", color: "default" as const };
}

interface Props {
  projectId: string;
  cache: WellTriageCache | null;
  onCache: (value: WellTriageCache | null) => void;
  onOpened: (response: CreateSessionResponse, initialSequence: number | null) => void;
  onBulkImport?: () => void;
}

export function WellTriagePanel({ projectId, cache, onCache, onOpened, onBulkImport }: Props) {
  const retained = cache?.projectId === projectId ? cache : null;
  const [recordings, setRecordings] = useState<RecordingCatalogItem[]>([]);
  const [rules, setRules] = useState<TriageRuleDraft[]>(retained?.rules ?? createDefaultTriageRules());
  const [rows, setRows] = useState<WellRow[]>([]);
  const [scannedAt, setScannedAt] = useState<string | null>(null);
  const [scanRulesKey, setScanRulesKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [onlyReview, setOnlyReview] = useState(false);
  const scanRef = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const handoff = useSessionHandoff();

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    void recordingCatalogApi.list(projectId).then(result => {
      if (cancelled) return;
      const list = ordered(result.recordings);
      setRecordings(list);
      if (retained && retained.catalogKey === catalogKey(list)) {
        setRows(retained.rows);
        setScannedAt(retained.scannedAt);
        setScanRulesKey(JSON.stringify(retained.rules));
      }
    }).catch(err => { if (!cancelled) setError(message(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => {
      cancelled = true;
      mounted.current = false;
      scanRef.current?.abort();
    };
    // Each mounted panel is keyed to its project. Cache is a snapshot for remounts only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const parsed = rulesFromDrafts(rules);
  const enabledCount = rules.filter(isRuleEnabled).length;
  const rulesError = "error" in parsed ? parsed.error : enabledCount > 20 ? "At most 20 enabled rules can be applied." : null;
  const staleRules = scanRulesKey !== null && scanRulesKey !== JSON.stringify(rules);

  const scan = async () => {
    if (scanRef.current || rulesError || "error" in parsed) return;
    const controller = new AbortController();
    scanRef.current = controller;
    setRunning(true);
    setError(null);
    setRows([]);
    setScannedAt(null);
    setScanRulesKey(JSON.stringify(rules));
    onCache(null);
    const results: WellRow[] = [];
    try {
      const list = ordered((await recordingCatalogApi.list(projectId)).recordings);
      if (controller.signal.aborted || !mounted.current) return;
      setRecordings(list);
      for (const recording of list) {
        if (controller.signal.aborted) break;
        let row: WellRow;
        try {
          const file = await triageApi.scanProjectRecording(projectId, recording.recordingId, parsed.rules, controller.signal);
          row = { recordingId: recording.recordingId, file };
        } catch (err) {
          if (controller.signal.aborted) break;
          row = { recordingId: recording.recordingId, error: message(err) };
        }
        if (controller.signal.aborted || !mounted.current) break;
        results.push(row);
        setRows([...results]);
      }
      if (mounted.current) {
        const finishedAt = new Date().toISOString();
        setScannedAt(finishedAt);
        onCache({ projectId, catalogKey: catalogKey(list), rows: results, rules, scannedAt: finishedAt });
      }
    } catch (err) {
      if (!controller.signal.aborted && mounted.current) setError(message(err));
    } finally {
      if (scanRef.current === controller) {
        scanRef.current = null;
        if (mounted.current) setRunning(false);
      }
    }
  };

  const open = async (recording: RecordingCatalogItem, sequence: number | null) => {
    if (running || opening) return;
    setOpening(recording.recordingId);
    setError(null);
    const accept = handoff();
    try {
      const response = await recordingCatalogApi.open(recording.recordingId, projectId);
      accept(response, result => onOpened(result, sequence));
    } catch (err) {
      if (mounted.current) setError(message(err));
    } finally {
      if (mounted.current) setOpening(null);
    }
  };

  const rowsById = new Map(rows.map(row => [row.recordingId, row]));
  const review = rows.filter(row => verdict(row).label === "Review").length;
  const noFindings = rows.filter(row => verdict(row).label === "No findings").length;
  const incomplete = rows.length - review - noFindings;
  const visible = recordings.filter(recording => !onlyReview || verdict(rowsById.get(recording.recordingId)).label !== "No findings");
  const busy = running || opening !== null;
  return (
    <Stack spacing={2} sx={{ flex: 1, minHeight: 0, overflow: "auto", p: 2 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }} useFlexGap>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h6">Well Treatment Matrix</Typography>
          <Typography color="text.secondary" variant="body2">Scan archived treatments using their saved channel mappings and calculated channels.</Typography>
        </Box>
        {recordings.length > 0 && <Button variant="outlined" onClick={() => setRulesOpen(value => !value)} aria-expanded={rulesOpen}>QA/QC rules ({enabledCount}/{rules.length} enabled)</Button>}
        {onBulkImport && <Button variant="outlined" disabled={busy} onClick={onBulkImport}>Import treatments</Button>}
        <Button variant="contained" disabled={busy || loading || recordings.length === 0 || !!rulesError} onClick={() => void scan()}>Scan well</Button>
        {running && <Button variant="outlined" onClick={() => scanRef.current?.abort()}>Cancel scan</Button>}
      </Stack>
      {recordings.length > 0 && rulesOpen && <Box sx={{ maxHeight: 420, overflow: "auto", p: 1, border: 1, borderColor: "divider", borderRadius: 1 }}>
        <Stack spacing={1} sx={{ mb: 2 }}>
          <Button variant="outlined" disabled={busy || enabledCount + ["frac-pressure-rise", "frac-pressure-flatline", "frac-rate-drop", "frac-pressure-missing", "frac-rate-missing"].filter(id => !rules.some(existing => existing.id === id)).length > 20}
            onClick={() => setRules(current => [...current, ...createFracQaQcProfile().filter(rule => !current.some(existing => existing.id === rule.id))])}>
            Add hydraulic fracturing QA/QC profile
          </Button>
          <Typography variant="caption" color="text.secondary">Optional screening candidates with illustrative thresholds. Review and edit before scanning. Planned shutdowns and pressure tests can match; findings are not diagnoses. Existing rules are retained.</Typography>
        </Stack>
        <TriageRulesEditor rules={rules} onChange={setRules} disabled={busy} channelNames={[...new Set(rows.flatMap(row => row.file?.channels.map(c => c.name) ?? []))].sort()} />
      </Box>}
      {recordings.length > 0 && rulesError && <Alert severity="warning">{rulesError}</Alert>}
      {recordings.length > 0 && staleRules && <Alert severity="warning">Rules have changed. Displayed results use the previous rules; scan again to apply edits.</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
      {(running || loading) && <LinearProgress variant={running && recordings.length ? "determinate" : "indeterminate"}
        value={recordings.length ? 100 * rows.length / recordings.length : 0} />}
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }} useFlexGap>
        <Chip label={`${recordings.length} treatments`} />
        <Chip label={`${rows.length}/${recordings.length} processed`} />
        <Chip color="warning" label={`${review} review`} />
        <Chip color="success" label={`${noFindings} no findings`} />
        <Chip label={`${incomplete} incomplete or failed`} />
        <Button size="small" variant={onlyReview ? "contained" : "outlined"} onClick={() => setOnlyReview(value => !value)}
          aria-pressed={onlyReview}>Hide no findings</Button>
      </Stack>
      {!running && scannedAt && <Typography variant="caption" color="text.secondary">
        {rows.length < recordings.length ? "Partial scan" : "Last scan"} · {new Date(scannedAt).toLocaleString()}. Results apply only to the enabled rules at the time of the scan.
      </Typography>}
      {!loading && recordings.length === 0 && <Alert severity="info" action={onBulkImport ? <Button color="inherit" size="small" onClick={onBulkImport}>Import treatments</Button> : undefined}>
        {onBulkImport ? "Import a folder of treatment CSVs, confirm the mapping once, then scan this well." : "Import treatments into this well first using the Treatments page."}
      </Alert>}
      {recordings.length > 0 && <TableContainer sx={{ overflow: "auto", border: 1, borderColor: "divider", borderRadius: 1 }}>
        <Table size="small" aria-label="Well treatment QA/QC results">
          <TableHead><TableRow>
            <TableCell>Treatment</TableCell><TableCell align="right">Samples</TableCell><TableCell align="right">Recorded span</TableCell>
            <TableCell align="right">Matched rules</TableCell><TableCell>Findings and evidence</TableCell><TableCell>Status</TableCell>
          </TableRow></TableHead>
          <TableBody>{visible.map(recording => {
            const row = rowsById.get(recording.recordingId);
            const result = row?.file;
            const findings = result ? sortedResults(result) : [];
            const matched = findings.filter(finding => finding.status === "Matched");
            const skipped = findings.filter(finding => finding.status !== "Matched" && finding.status !== "Unmatched");
            const status = verdict(row);
            return <TableRow key={recording.recordingId}>
              <TableCell><Button size="small" disabled={busy} onClick={() => void open(recording, 0)} sx={{ textTransform: "none" }}>{recording.name}</Button>
                <Typography variant="caption" sx={{ display: "block" }} color="text.secondary">{recording.sourceName}</Typography>
                {recording.treatmentMetadata && <TreatmentIdentityIndicator metadata={recording.treatmentMetadata} />}</TableCell>
              <TableCell align="right">{(result?.sampleCount ?? recording.sampleCount).toLocaleString()}</TableCell>
              <TableCell align="right">{span(result)}</TableCell>
              <TableCell align="right">{result?.matchedRuleCount ?? "—"}</TableCell>
              <TableCell>
                {row?.error || result?.error}
                {matched.map(finding => <Box key={finding.ruleIndex}>
                  <Button size="small" disabled={busy || staleRules} sx={{ textTransform: "none", textAlign: "left", justifyContent: "flex-start" }}
                    onClick={() => void open(recording, finding.firstSampleSequence ?? 0)}>
                    {finding.summary} · {finding.matchCount.toLocaleString()} {finding.matchCount === 1 ? "match" : "matches"}
                  </Button>
                  {finding.firstSampleSequence !== null && <Typography sx={{ display: "block" }} variant="caption" color="text.secondary">First sample {finding.firstSampleSequence.toLocaleString()}</Typography>}
                </Box>)}
                {skipped.map(finding => <Typography key={finding.ruleIndex} sx={{ display: "block" }} variant="caption" color="text.secondary">
                  {finding.summary}: {finding.detail || "Not evaluated"}
                </Typography>)}
                {row && !row.error && result && findings.length === 0 && result.status !== "Failed" && "Metadata only"}
              </TableCell>
              <TableCell><Chip size="small" color={status.color} label={status.label} /></TableCell>
            </TableRow>;
          })}</TableBody>
        </Table>
      </TableContainer>}
      <Typography color="text.secondary" variant="caption">A matched rule is evidence for review, not an equipment diagnosis. Match counts follow the existing triage rule semantics.</Typography>
    </Stack>
  );
}
