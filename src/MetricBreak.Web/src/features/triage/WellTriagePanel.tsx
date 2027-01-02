import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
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
import { maxEnabledTriageRules } from "./triageRuleLibrary";
import { TriageRulesEditor } from "./TriageRulesEditor";
import { ruleDisplayLabel, sortedResults, triageVerdict } from "./triageVerdict";
import { WellRuleChannelMappingDialog } from "./WellRuleChannelMappingDialog";
import { applyChannelMappings, buildChannelMappingRows, loadChannelMappings, mergeChannelMappings,
  ruleChannelRequirements, saveChannelMappings, type ConfirmedRuleChannel, type WellRecordingSchema } from "./wellRuleChannelMapping";

const DEFAULT_RULES_HEIGHT = 400;
const MIN_RULES_HEIGHT = 200;
const MAX_RULES_HEIGHT = 900;

function clampRulesHeight(height: number) {
  return Math.max(MIN_RULES_HEIGHT, Math.min(MAX_RULES_HEIGHT, height));
}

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
  channelMappings?: ConfirmedRuleChannel[];
  auditBatchId?: string;
}

function catalogKey(recordings: RecordingCatalogItem[]) {
  return JSON.stringify(recordings.map(r => [r.recordingId, r.sourceContentHash, r.sourceSizeInBytes]).sort());
}

function scanKey(rules: TriageRuleDraft[], channelMappings: ConfirmedRuleChannel[]) {
  return JSON.stringify({ rules, channelMappings });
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
  onOpened: (response: CreateSessionResponse, initialSequence: number | null, initialChannelName?: string) => void;
  onBulkImport?: () => void;
}

export function WellTriagePanel({ projectId, cache, onCache, onOpened, onBulkImport }: Props) {
  const retained = cache?.projectId === projectId ? cache : null;
  const [recordings, setRecordings] = useState<RecordingCatalogItem[]>([]);
  const [rules, setRules] = useState<TriageRuleDraft[]>(retained?.rules ?? createDefaultTriageRules());
  const [rows, setRows] = useState<WellRow[]>([]);
  const [scannedAt, setScannedAt] = useState<string | null>(null);
  const [scanRulesKey, setScanRulesKey] = useState<string | null>(null);
  const [scanCatalogKey, setScanCatalogKey] = useState<string | null>(null);
  const [auditBatchId, setAuditBatchId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [checkingChannels, setCheckingChannels] = useState(false);
  const [checkedCount, setCheckedCount] = useState(0);
  const [channelMappings, setChannelMappings] = useState(() => loadChannelMappings(projectId));
  const [schemaSnapshot, setSchemaSnapshot] = useState<{ catalogKey: string; schemas: WellRecordingSchema[] } | null>(null);
  const [mappingDialogOpen, setMappingDialogOpen] = useState(false);
  const [mappingStorageWarning, setMappingStorageWarning] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rulesPanelId = useId();
  const [rulesOpen, setRulesOpen] = useState(false);
  const [rulesHeight, setRulesHeight] = useState(DEFAULT_RULES_HEIGHT);
  const [resizingRules, setResizingRules] = useState(false);
  const rulesDrag = useRef<{ pointerId: number; startY: number; startHeight: number } | null>(null);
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
        setScanRulesKey(scanKey(retained.rules, retained.channelMappings ?? []));
        setScanCatalogKey(retained.catalogKey);
        setAuditBatchId(retained.auditBatchId ?? null);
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

  const parsed = useMemo(() => rulesFromDrafts(rules), [rules]);
  const enabledCount = rules.filter(isRuleEnabled).length;
  const rulesError = "error" in parsed ? parsed.error : enabledCount > maxEnabledTriageRules ? "At most 20 enabled rules can be applied." : null;
  const staleRules = scanRulesKey !== null && scanRulesKey !== scanKey(rules, channelMappings);
  const requirements = useMemo(() => "rules" in parsed ? ruleChannelRequirements(parsed.rules) : [], [parsed]);
  const currentCatalogKey = useMemo(() => catalogKey(recordings), [recordings]);
  const currentSchemas = schemaSnapshot?.catalogKey === currentCatalogKey ? schemaSnapshot.schemas : null;
  const mappingRows = useMemo(() => currentSchemas
    ? buildChannelMappingRows(requirements, currentSchemas, channelMappings) : [], [requirements, currentSchemas, channelMappings]);
  const unresolved = mappingRows.filter(row => !row.resolved).length;
  const observedChannels = currentSchemas
    ? currentSchemas.flatMap(schema => schema.channels)
    : rows.flatMap(row => row.file?.channels ?? []);

  function confirmMappings(selected: ConfirmedRuleChannel[]) {
    const next = mergeChannelMappings(channelMappings, selected);
    setChannelMappings(next);
    setMappingStorageWarning(!saveChannelMappings(projectId, next));
    setMappingDialogOpen(false);
  }

  const scan = async (reviewOnly = false) => {
    if (scanRef.current || (!reviewOnly && (rulesError || "error" in parsed))) return;
    const controller = new AbortController();
    scanRef.current = controller;
    setCheckingChannels(true);
    setCheckedCount(0);
    setError(null);
    const results: WellRow[] = [];
    try {
      const list = ordered((await recordingCatalogApi.list(projectId)).recordings);
      if (controller.signal.aborted || !mounted.current) return;
      setRecordings(list);
      const key = catalogKey(list);
      if (scanCatalogKey !== null && scanCatalogKey !== key) {
        // Old results cannot describe a changed archive catalog.
        setRows([]);
        setScannedAt(null);
        setScanRulesKey(null);
        setScanCatalogKey(null);
        setAuditBatchId(null);
        onCache(null);
      }
      if (!list.length) return;
      let effectiveRules = "rules" in parsed ? parsed.rules : [];
      if (requirements.length || reviewOnly) {
        // Reuse schema data only for the same archived catalog in this mounted
        // workspace. The scan independently verifies each archive's integrity.
        let schemas = schemaSnapshot?.catalogKey === key ? schemaSnapshot.schemas : null;
        if (!schemas) {
          schemas = [];
          const failures: string[] = [];
          for (const recording of list) {
            if (controller.signal.aborted || !mounted.current) return;
            try {
              const channels = await triageApi.getProjectRecordingChannels(projectId, recording.recordingId, controller.signal);
              schemas.push({ recordingId: recording.recordingId, channels });
            } catch (err) {
              if (controller.signal.aborted || !mounted.current) return;
              failures.push(`${recording.name}: ${message(err)}`);
            }
            if (controller.signal.aborted || !mounted.current) return;
            setCheckedCount(schemas.length + failures.length);
          }
          if (failures.length) {
            setSchemaSnapshot(null);
            setError(`Unable to verify channel compatibility for ${failures.length} of ${list.length} treatments. ${failures[0]} Repair the archive or disable channel-dependent rules before scanning.`);
            return;
          }
          setSchemaSnapshot({ catalogKey: key, schemas });
        }
        if (controller.signal.aborted || !mounted.current) return;
        const compatibility = buildChannelMappingRows(requirements, schemas, channelMappings);
        if (reviewOnly || compatibility.some(row => !row.resolved)) {
          if (compatibility.length) setMappingDialogOpen(true);
          else setRulesOpen(true);
          return;
        }
        effectiveRules = applyChannelMappings(effectiveRules, compatibility);
      }

      // Preflight must not discard previous scan results or mark them current.
      setCheckingChannels(false);
      setRunning(true);
      setRows([]);
      setScannedAt(null);
      setScanRulesKey(scanKey(rules, channelMappings));
      setScanCatalogKey(key);
      const batchId = crypto.randomUUID();
      setAuditBatchId(batchId);
      onCache(null);
      for (const recording of list) {
        if (controller.signal.aborted) break;
        let row: WellRow;
        try {
          const file = await triageApi.scanProjectRecording(projectId, recording.recordingId, effectiveRules, controller.signal, batchId);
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
        onCache({ projectId, catalogKey: key, rows: results, rules, channelMappings, scannedAt: finishedAt, auditBatchId: batchId });
      }
    } catch (err) {
      if (!controller.signal.aborted && mounted.current) setError(message(err));
    } finally {
      if (scanRef.current === controller) {
        scanRef.current = null;
        if (mounted.current) {
          setCheckingChannels(false);
          setRunning(false);
        }
      }
    }
  };

  // Result indexes address the enabled rules as submitted, not all drafts.
  // The scan's confirmed alias must be used rather than parsing display text.
  const findingChannelName = (ruleIndex: number): string | undefined => {
    if (!("rules" in parsed)) return undefined;
    const rule = parsed.rules[ruleIndex];
    if (!rule?.channelName) return undefined;
    const requested = rule.channelName;
    if (!["Condition", "MissingData", "FrozenChannel"].includes(rule.kind)) return requested;
    return channelMappings.find(mapping =>
      mapping.requested.trim().toLowerCase() === requested.trim().toLowerCase())?.channel.name ?? requested;
  };

  const open = async (recording: RecordingCatalogItem, sequence: number | null, channelName?: string) => {
    if (scanRef.current || opening) return;
    setOpening(recording.recordingId);
    setError(null);
    const accept = handoff();
    try {
      const response = await recordingCatalogApi.open(recording.recordingId, projectId);
      accept(response, result => channelName ? onOpened(result, sequence, channelName) : onOpened(result, sequence));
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
  const busy = running || checkingChannels || opening !== null || exporting;
  const receiptIds = rows.flatMap(row => row.file?.auditReceiptId ? [row.file.auditReceiptId] : []);
  const canExport = !!scannedAt && !!auditBatchId && receiptIds.length > 0 && !staleRules &&
    scanCatalogKey === currentCatalogKey && !busy && !loading;
  const exportReport = async () => {
    if (!canExport || !auditBatchId) return;
    setExporting(true);
    setError(null);
    try {
      await triageApi.downloadWellAuditReport(projectId, auditBatchId, receiptIds, recordings.map(recording => recording.recordingId));
    } catch (err) {
      if (mounted.current) setError(message(err));
    } finally {
      if (mounted.current) setExporting(false);
    }
  };

  function startRulesResize(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || rulesDrag.current) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    rulesDrag.current = { pointerId: event.pointerId, startY: event.clientY, startHeight: rulesHeight };
    event.currentTarget.setPointerCapture(event.pointerId);
    setResizingRules(true);
  }

  function moveRulesResize(event: PointerEvent<HTMLDivElement>) {
    const drag = rulesDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setRulesHeight(clampRulesHeight(drag.startHeight + event.clientY - drag.startY));
  }

  function stopRulesResize(event: PointerEvent<HTMLDivElement>) {
    if (rulesDrag.current?.pointerId !== event.pointerId) return;
    rulesDrag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    setResizingRules(false);
  }

  function rulesResizeKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 50 : 10;
    switch (event.key) {
      case "ArrowDown": setRulesHeight(height => clampRulesHeight(height + step)); break;
      case "ArrowUp": setRulesHeight(height => clampRulesHeight(height - step)); break;
      case "Home": setRulesHeight(MIN_RULES_HEIGHT); break;
      case "End": setRulesHeight(MAX_RULES_HEIGHT); break;
      default: return;
    }
    event.preventDefault();
  }

  return (
    <Stack spacing={1.25} sx={{ flex: 1, minHeight: 0, minWidth: 0, overflow: "auto", p: 2,
      // Short viewports scroll the workspace instead of squashing either pane.
      "& > *": { flexShrink: 0 },
    }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }} useFlexGap>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h6">Well Treatment Matrix</Typography>
          <Typography color="text.secondary" variant="body2">Scan archived treatments using their saved channel mappings and calculated channels.</Typography>
        </Box>
        {recordings.length > 0 && (requirements.length > 0 || !currentSchemas) && <Button variant="outlined" disabled={busy}
          onClick={() => void scan(true)}>{requirements.length > 0
            ? `Channel mappings${currentSchemas ? ` (${mappingRows.length - unresolved}/${mappingRows.length} ready)` : ""}`
            : "Load channels"}</Button>}
        {onBulkImport && <Button variant="outlined" disabled={busy} onClick={onBulkImport}>Import treatments</Button>}
        <Button variant="outlined" disabled={!canExport}
          title="Export all treatments in the saved scan, including incomplete and failed treatments. Filters do not limit the report."
          onClick={() => void exportReport()}>{exporting ? "Exporting…" : "Export QA/QC report"}</Button>
        <Button variant="contained" disabled={busy || loading || recordings.length === 0 || !!rulesError} onClick={() => void scan()}>Scan well</Button>
        {(running || checkingChannels) && <Button variant="outlined" onClick={() => scanRef.current?.abort()}>{checkingChannels ? "Cancel check" : "Cancel scan"}</Button>}
      </Stack>
      {recordings.length > 0 && <Box sx={{ flexShrink: 0, minWidth: 0 }}>
        <Box id={rulesPanelId} role="region" aria-label="QA/QC rules panel" sx={{
          height: rulesOpen ? rulesHeight : "auto", boxSizing: "border-box", display: "flex", flexDirection: "column",
          minWidth: 0, overflow: "hidden", p: rulesOpen ? 1 : 0.5, border: 1, borderColor: "divider", borderRadius: 1,
        }}>
          <TriageRulesEditor rules={rules} onChange={setRules} disabled={busy} includeFracProfiles
            collapsible={{ expanded: rulesOpen, onToggle: () => setRulesOpen(value => !value) }}
            channelNames={[...new Set(observedChannels.map(channel => channel.name))].sort()}
            observedChannels={observedChannels} />
        </Box>
        {rulesOpen && <Box role="separator" aria-label="Resize QA/QC rules and treatment matrix" aria-orientation="horizontal"
          aria-controls={rulesPanelId} aria-valuemin={MIN_RULES_HEIGHT} aria-valuemax={MAX_RULES_HEIGHT} aria-valuenow={rulesHeight}
          aria-valuetext={`${rulesHeight} pixels`} tabIndex={0}
          title="Drag to resize rules; double-click to restore the default height"
          onPointerDown={startRulesResize} onPointerMove={moveRulesResize}
          onPointerUp={stopRulesResize} onPointerCancel={stopRulesResize}
          onLostPointerCapture={() => { rulesDrag.current = null; setResizingRules(false); }}
          onKeyDown={rulesResizeKeyDown} onDoubleClick={() => setRulesHeight(DEFAULT_RULES_HEIGHT)}
          sx={{
            height: 12, cursor: "row-resize", touchAction: "none", userSelect: "none",
            display: "flex", alignItems: "center", justifyContent: "center",
            bgcolor: resizingRules ? "action.selected" : undefined,
            "&:hover, &:focus-visible": { bgcolor: "action.hover" },
            "&::after": { content: '""', width: 40, height: 4, borderRadius: 2, bgcolor: "text.disabled" },
          }} />}
      </Box>}
      {recordings.length > 0 && rulesError && <Alert severity="warning">{rulesError}</Alert>}
      {recordings.length > 0 && staleRules && <Alert severity="warning">Rules have changed. Displayed results use the previous rules or channel mappings; scan again to apply edits.</Alert>}
      {recordings.length > 0 && unresolved > 0 && <Alert severity="warning" action={<Button color="inherit" size="small"
        disabled={busy || !!rulesError} onClick={() => void scan(true)}>Review mappings</Button>}>
        {unresolved} {unresolved === 1 ? "rule channel needs" : "rule channels need"} a confirmed compatible mapping before scanning.
      </Alert>}
      {mappingStorageWarning && <Alert severity="warning">Mappings are applied for this workspace, but could not be saved in local browser storage.</Alert>}
      {mappingDialogOpen && <WellRuleChannelMappingDialog rows={mappingRows} recordingCount={recordings.length}
        onClose={() => setMappingDialogOpen(false)} onConfirm={confirmMappings} />}
      {checkingChannels && <Typography variant="caption" role="status">
        Checking treatment channel compatibility · {checkedCount}/{recordings.length}
      </Typography>}
      {error && <Alert severity="error">{error}</Alert>}
      {(running || checkingChannels || loading) && <LinearProgress variant={(running || (checkingChannels && requirements.length > 0)) && recordings.length ? "determinate" : "indeterminate"}
        value={recordings.length ? 100 * (checkingChannels ? checkedCount : rows.length) / recordings.length : 0} />}
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }} useFlexGap>
        <Chip label={`${recordings.length} treatments`} />
        <Chip label={`${rows.length}/${recordings.length} processed`} />
        <Chip color="warning" label={`${review} review`} />
        <Chip color="success" label={`${noFindings} no findings`} />
        <Chip label={`${incomplete} incomplete or failed`} />
        <Button size="small" variant={onlyReview ? "contained" : "outlined"} onClick={() => setOnlyReview(value => !value)}
          aria-pressed={onlyReview}>Hide no findings</Button>
      </Stack>
      {!running && scannedAt && !auditBatchId && <Alert severity="info">Scan this well again to capture audit report evidence.</Alert>}
      {!running && scannedAt && auditBatchId && receiptIds.length === 0 &&
        <Alert severity="warning">No audit receipts are available. Complete at least one treatment scan to export a report.</Alert>}
      {!running && scannedAt && auditBatchId && receiptIds.length > 0 && receiptIds.length < rows.filter(row => row.file?.status === "Scanned").length &&
        <Alert severity="warning">Some scan receipts could not be saved. Those treatments will be marked not fully evaluated in the export.</Alert>}
      {!running && scannedAt && <Typography variant="caption" color="text.secondary">
        {rows.length < recordings.length ? "Partial scan" : "Last scan"} · {new Date(scannedAt).toLocaleString()}. Results apply only to the enabled rules at the time of the scan.
      </Typography>}
      {!loading && recordings.length === 0 && <Alert severity="info" action={onBulkImport ? <Button color="inherit" size="small" onClick={onBulkImport}>Import treatments</Button> : undefined}>
        {onBulkImport ? "Import a folder of treatment CSVs, confirm the mapping once, then scan this well." : "Import treatments into this well first using the Treatments page."}
      </Alert>}
      {recordings.length > 0 && <TableContainer sx={{ flex: "1 0 180px", minHeight: 180, overflow: "auto", border: 1, borderColor: "divider", borderRadius: 1 }}>
        <Table stickyHeader size="small" aria-label="Well treatment QA/QC results">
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
                    onClick={() => void open(recording, finding.firstSampleSequence ?? 0, findingChannelName(finding.ruleIndex))}>
                    {finding.name || finding.summary} · {finding.matchCount.toLocaleString()} {finding.matchCount === 1 ? "match" : "matches"}
                  </Button>
                  {finding.name && finding.name !== finding.summary && <Typography sx={{ display: "block" }} variant="caption" color="text.secondary">{finding.summary}</Typography>}
                  {finding.firstSampleSequence !== null
                    ? <Typography sx={{ display: "block" }} variant="caption" color="text.secondary">First sample {finding.firstSampleSequence.toLocaleString()}</Typography>
                    : <Typography sx={{ display: "block" }} variant="caption" color="text.secondary">Recording-wide finding — opens at start</Typography>}
                </Box>)}
                {skipped.map(finding => <Typography key={finding.ruleIndex} sx={{ display: "block" }} variant="caption" color="text.secondary">
                  {ruleDisplayLabel(finding)}: {finding.detail || "Not evaluated"}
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
