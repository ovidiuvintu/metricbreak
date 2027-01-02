import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Alert, Autocomplete, Box, Button, Card, CardContent, Chip, DialogActions,
  DialogContent, DialogTitle, LinearProgress, Stack, TextField, Typography,
} from "@mui/material";
import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";
import PreviewOutlinedIcon from "@mui/icons-material/PreviewOutlined";
import RefreshIcon from "@mui/icons-material/Refresh";
import { useDomainPresentation } from "../../presentation/DomainPresentationProvider";
import { ModalDialog } from "../../shared/ModalDialog";
import { ApiError } from "../../shared/api/httpClient";
import { downloadReportFile, type ReportFile } from "../../shared/reportFile";
import { investigationApi } from "../investigations/investigationApi";
import type { InvestigationSummary } from "../investigations/investigationTypes";
import { recordingCatalogApi, type RecordingCatalogItem } from "../recordings/recordingCatalogApi";
import { triageApi, type TriageScan } from "../triage/triageApi";
import { catalogKey, ordered, scanKey, type WellTriageCache } from "../triage/wellTriageSnapshot";
import { loadChannelMappings } from "../triage/wellRuleChannelMapping";
import { loadTriageSessionState } from "../triage/triageSessionStorage";
import { triageVerdict } from "../triage/triageVerdict";

interface Props {
  projectId: string | null;
  projectName: string | null;
  activeInvestigationId: string | null;
  wellScan: WellTriageCache | null;
  onSelectWell: () => void;
  onOpenTriage: (manual: boolean) => void;
  onOpenInvestigations: () => void;
  onOpenInvestigation: (investigationId: string, projectId: string) => void | Promise<void>;
}

type ReportKind = "well" | "investigation" | "manual";
type ReportTask = (kind: ReportKind, title: string, getFile: () => Promise<ReportFile>, preview?: boolean) => void;
type LoadState<T> = { status: "loading" } | { status: "ready"; value: T } | { status: "error"; message: string };
type Preview = { title: string; file: ReportFile; html: string };

function errorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError && [0, 502, 503, 504].includes(error.status))
    return "MetricBreak is not connected to its data service. Check that it is running, then try again.";
  return error instanceof Error ? error.message : fallback;
}

function useLoad<T>(load: () => Promise<T>, key: string | number): LoadState<T> {
  const [state, setState] = useState<LoadState<T>>({ status: "loading" });
  useEffect(() => {
    let current = true;
    setState({ status: "loading" });
    void load().then(value => {
      if (current) setState({ status: "ready", value });
    }).catch(error => {
      if (current) setState({ status: "error", message: errorText(error, "Unable to load report sources.") });
    });
    return () => { current = false; };
    // The caller supplies a stable scope/revision key for this source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown time" : date.toLocaleString();
}

function ReportCard({ kind, title, format, children }: {
  kind: ReportKind; title: string; format: string; children: ReactNode;
}) {
  const id = `report-${kind}-heading`;
  return <Card component="section" aria-labelledby={id} variant="outlined" sx={{ minWidth: 0, flexShrink: 0 }}>
    <CardContent>
      <Stack spacing={1.5}>
        <Stack direction="row" spacing={1} useFlexGap sx={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
          <Typography id={id} component="h2" variant="h6">{title}</Typography>
          <Chip size="small" variant="outlined" label={format} />
        </Stack>
        {children}
      </Stack>
    </CardContent>
  </Card>;
}

function HtmlActions({ disabled, preview, download, children }: {
  disabled: boolean; preview: () => void; download: () => void; children?: ReactNode;
}) {
  return <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
    <Button variant="outlined" startIcon={<PreviewOutlinedIcon />} disabled={disabled} onClick={preview}>Preview HTML</Button>
    <Button variant="contained" startIcon={<DownloadOutlinedIcon />} disabled={disabled} onClick={download}>Download HTML</Button>
    {children}
  </Stack>;
}

function WellReport({ projectId, wellScan, revision, busy, run, onSelectWell, onOpenTriage }: {
  projectId: string | null;
  wellScan: WellTriageCache | null;
  revision: number;
  busy: boolean;
  run: ReportTask;
  onSelectWell: () => void;
  onOpenTriage: () => void;
}) {
  // Only current catalog membership/hash may be supplied with the saved receipts.
  const catalog = useLoad(
    async () => projectId ? ordered((await recordingCatalogApi.list(projectId)).recordings) : [],
    revision,
  );
  const scan = wellScan?.projectId === projectId ? wellScan : null;
  const recordings: RecordingCatalogItem[] = catalog.status === "ready" ? catalog.value : [];
  const currentCatalog = catalog.status === "ready" && scan?.catalogKey === catalogKey(recordings);
  const rulesChanged = scan && scanKey(scan.draftRules ?? scan.rules,
    scan.draftChannelMappings ?? loadChannelMappings(scan.projectId)) !== scanKey(scan.rules, scan.channelMappings ?? []);
  const receipts = scan?.rows.filter(row => Boolean(row.file?.auditReceiptId)) ?? [];
  const receiptIds = receipts.flatMap(row => row.file?.auditReceiptId ? [row.file.auditReceiptId] : []);
  const review = receipts.filter(row => row.file && triageVerdict(row.file).verdict === "matched").length;
  const noFindings = receipts.filter(row => row.file && triageVerdict(row.file).verdict === "no-match").length;
  const ready = Boolean(projectId && scan?.auditBatchId && currentCatalog && !rulesChanged && receiptIds.length);
  const title = "Well QA/QC Exception Report";
  const generate = (preview: boolean) => {
    if (!ready || !projectId || !scan?.auditBatchId) return;
    const batchId = scan.auditBatchId;
    run("well", title, () => triageApi.getWellAuditReport(projectId, batchId, receiptIds, recordings.map(r => r.recordingId)), preview);
  };
  let notice: ReactNode;
  if (!projectId) notice = <Alert severity="info" action={<Button color="inherit" onClick={onSelectWell}>Select well</Button>}>Open a well to generate its QA/QC report.</Alert>;
  else if (catalog.status === "loading") notice = <LinearProgress aria-label="Checking the treatment catalog" />;
  else if (catalog.status === "error") notice = <Alert severity="error">{catalog.message}</Alert>;
  else if (!recordings.length) notice = <Alert severity="info">Import treatments into this well, then run a QA/QC scan.</Alert>;
  else if (!scan) notice = <Alert severity="info">Scan the well in Well Triage first. The current workspace has no completed scan snapshot.</Alert>;
  else if (!currentCatalog) notice = <Alert severity="warning">The treatment catalog changed after this scan. Scan the well again before reporting.</Alert>;
  else if (rulesChanged) notice = <Alert severity="warning">Rules or channel mappings have changed. Scan the well again before reporting.</Alert>;
  else if (!ready) notice = <Alert severity="warning">No saved audit receipts are available. Run a new scan to generate report evidence.</Alert>;
  else notice = <>
    <Typography variant="body2" color="text.secondary">Scan: {dateLabel(scan.scannedAt)} · {receiptIds.length} of {recordings.length} treatments have saved evidence</Typography>
    <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
      <Chip size="small" label={`${recordings.length} treatments`} />
      <Chip size="small" color="warning" label={`${review} review`} />
      <Chip size="small" color="success" label={`${noFindings} no findings`} />
      <Chip size="small" label={`${recordings.length - review - noFindings} incomplete or not evaluated`} />
    </Stack>
    {receiptIds.length < recordings.length && <Alert severity="warning">Treatments without saved receipts will be included as not evaluated.</Alert>}
  </>;

  return <ReportCard kind="well" title={title} format="HTML / PDF">
    <Typography color="text.secondary" variant="body2">All archived treatments in this well, with exception-only evidence from the saved scan.</Typography>
    {notice}
    <HtmlActions disabled={!ready || busy} preview={() => generate(true)} download={() => generate(false)}>
      <Button disabled={!projectId || busy} onClick={onOpenTriage}>Go to Well Triage</Button>
    </HtmlActions>
  </ReportCard>;
}

function investigationLabel(item: InvestigationSummary): string {
  const name = item.investigationName?.trim();
  return name && name !== item.recordingName ? `${item.recordingName} — ${name}` : item.recordingName;
}

function InvestigationReports({ projectId, activeInvestigationId, revision, busy, run, onOpenInvestigations, onOpenInvestigation }: {
  projectId: string | null;
  activeInvestigationId: string | null;
  revision: number;
  busy: boolean;
  run: ReportTask;
  onOpenInvestigations: () => void;
  onOpenInvestigation: Props["onOpenInvestigation"];
}) {
  const { domain } = useDomainPresentation();
  const list = useLoad(async () => {
    const response = projectId ? await investigationApi.listProjectInvestigations(projectId) : await investigationApi.listWorkspaceInvestigations();
    return [...response.investigations].sort((a, b) => b.exportedAtUtc.localeCompare(a.exportedAtUtc) || a.investigationId.localeCompare(b.investigationId));
  }, revision);
  const items = list.status === "ready" ? list.value : [];
  const [selectedId, setSelectedId] = useState<string | null>(activeInvestigationId ?? null);
  const selected = items.find(item => item.investigationId === selectedId) ?? items[0] ?? null;
  const detail = useLoad(async () => {
    if (!selected) return null;
    const id = selected.investigationId;
    const [document, bookmarks] = await Promise.all([
      investigationApi.getInvestigation(id, projectId), investigationApi.listBookmarks(id, projectId),
    ]);
    return { id, bookmarkCount: bookmarks.bookmarks.length, hit: Boolean(document.session.breakpointHit) };
  }, `${revision}:${selected?.investigationId ?? ""}`);
  const evidence = detail.status === "ready" && detail.value?.id === selected?.investigationId ? detail.value : null;
  const ready = Boolean(selected && list.status === "ready" && evidence);
  const canExportWorkbook = ready && Boolean(evidence && (evidence.bookmarkCount || evidence.hit));
  const title = domain === "frac" ? "Treatment QA/QC & investigation reports" : "Recording investigation reports";
  const sourceLabel = domain === "frac" ? "Treatment / investigation" : "Recording / investigation";
  const generate = (kind: "html" | "excel", preview = false) => {
    if (!selected || !ready || (kind === "excel" && !canExportWorkbook)) return;
    const id = selected.investigationId;
    run("investigation", kind === "html" ? "Investigation report" : "Investigation audit workbook",
      () => kind === "html" ? investigationApi.getHtmlReport(id, projectId) : investigationApi.getBookmarkWorkbook(id, projectId), preview);
  };
  return <ReportCard kind="investigation" title={title} format="HTML / PDF · Excel">
    <Typography color="text.secondary" variant="body2">Generate an executive HTML report or an Excel audit workbook from a saved investigation. Unsaved edits are not included.</Typography>
    {list.status === "loading" ? <LinearProgress aria-label="Loading saved investigations" />
      : list.status === "error" ? <Alert severity="error">{list.message}</Alert>
      : items.length === 0 ? <Alert severity="info">No saved investigations in this scope. Open a recording, investigate the evidence and save an investigation first.</Alert>
      : <>
        <Autocomplete
          options={items} value={selected} getOptionLabel={investigationLabel}
          getOptionKey={item => item.investigationId}
          isOptionEqualToValue={(a, b) => a.investigationId === b.investigationId}
          disableClearable disabled={busy} onChange={(_, item) => setSelectedId(item.investigationId)}
          renderInput={params => <TextField {...params} label={sourceLabel} size="small" />}
          renderOption={(props, item) => {
            const { key, ...rest } = props;
            return <li key={key} {...rest}><Box sx={{ minWidth: 0 }}>
              <Typography variant="body2">{investigationLabel(item)}</Typography>
              <Typography variant="caption" color="text.secondary">Saved {dateLabel(item.exportedAtUtc)}</Typography>
            </Box></li>;
          }}
          sx={{ maxWidth: 800 }}
        />
        {selected && <Typography variant="body2" color="text.secondary">Saved {dateLabel(selected.exportedAtUtc)}</Typography>}
        {detail.status === "error" ? <Alert severity="error">{detail.message}</Alert>
          : !evidence ? <LinearProgress aria-label="Checking saved investigation evidence" /> : <>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
              <Chip size="small" label={`${evidence.bookmarkCount} bookmarks`} />
              <Chip size="small" label={evidence.hit ? "Saved breakpoint hit" : "No saved breakpoint hit"} />
            </Stack>
            {!canExportWorkbook && <Alert severity="info">Excel audit export requires a saved bookmark or breakpoint hit. The HTML report remains available.</Alert>}
          </>}
      </>}
    <HtmlActions disabled={!ready || busy} preview={() => generate("html", true)} download={() => generate("html")}>
      <Button variant="outlined" startIcon={<DownloadOutlinedIcon />} disabled={!canExportWorkbook || busy} onClick={() => generate("excel")}>Download Excel</Button>
      {selected && <Button disabled={busy} onClick={() => void onOpenInvestigation(selected.investigationId, projectId ?? "")}>Open investigation</Button>}
      <Button disabled={busy} onClick={onOpenInvestigations}>Go to investigations</Button>
    </HtmlActions>
  </ReportCard>;
}

function ManualReport({ projectId, revision, busy, run, onOpenTriage }: {
  projectId: string | null; revision: number; busy: boolean; run: ReportTask; onOpenTriage: () => void;
}) {
  const session = loadTriageSessionState(projectId);
  const manifestId = session?.lastScan?.manifestId;
  const result = useLoad<TriageScan | null>(() => manifestId ? triageApi.getManifestScan(manifestId) : Promise.resolve(null), `${revision}:${manifestId ?? ""}`);
  const scan = result.status === "ready" ? result.value : null;
  const ready = Boolean(scan && manifestId && scan.manifestId === manifestId && !session?.rulesChangedSinceScan);
  const title = "Manual batch QA/QC Exception Report";
  const generate = (preview: boolean) => {
    if (!ready || !manifestId) return;
    run("manual", title, () => triageApi.getBatchAuditReport(manifestId), preview);
  };
  return <ReportCard kind="manual" title={title} format="HTML / PDF">
    <Typography color="text.secondary" variant="body2">All files in the last saved manual scan. Well assignment is not verified; result filters do not limit the report.</Typography>
    {result.status === "loading" ? <LinearProgress aria-label="Checking the manual scan" />
      : result.status === "error" ? <Alert severity="error">{result.message} Run a new manual scan if the saved scan is unavailable.</Alert>
      : manifestId && session?.rulesChangedSinceScan ? <Alert severity="warning">Manual triage rules have changed. Run a new scan before exporting.</Alert>
      : !ready || !scan ? <Alert severity="info">Run a manual file scan to create a batch report.</Alert>
      : <Typography variant="body2" color="text.secondary">Scan: {dateLabel(scan.scannedAtUtc)} · {scan.files.length} files{scan.omittedFileCount > 0 ? ` · ${scan.omittedFileCount} omitted` : ""}</Typography>}
    <HtmlActions disabled={!ready || busy} preview={() => generate(true)} download={() => generate(false)}>
      <Button disabled={busy} onClick={onOpenTriage}>Go to manual triage</Button>
    </HtmlActions>
  </ReportCard>;
}

export function ReportsWorkspace(props: Props) {
  const { domain } = useDomainPresentation();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState<ReportKind | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const run: ReportTask = (kind, title, getFile, showPreview = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(kind); setError(null); setNotice(null);
    void (async () => {
      try {
        const file = await getFile();
        if (!mounted.current) return;
        if (showPreview) {
          const html = await file.blob.text();
          if (mounted.current) setPreview({ title, file, html });
        } else {
          downloadReportFile(file);
          setNotice("Report downloaded.");
        }
      } catch (failure) {
        if (mounted.current) setError(errorText(failure, "Unable to generate the report."));
      } finally {
        inFlight.current = false;
        if (mounted.current) setBusy(null);
      }
    })();
  };
  const scope = props.projectName ?? (domain === "frac" ? "No well selected · standalone investigations" : "Standalone investigations");
  const scopeKey = `${domain}-${props.projectId ?? "standalone"}-${revision}`;
  return <Stack spacing={2} sx={{ minWidth: 0, minHeight: 0, flex: 1, p: 2, overflow: "hidden" }}>
    <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap", flexShrink: 0 }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography component="h1" variant="h6">Reports</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>{scope}</Typography>
      </Box>
      <Button startIcon={<RefreshIcon />} disabled={busy !== null} onClick={() => { setRevision(value => value + 1); setError(null); setNotice(null); }}>Refresh</Button>
      <Button onClick={props.onSelectWell} disabled={busy !== null}>{domain === "frac" ? "Change well" : "Projects"}</Button>
    </Stack>
    {busy && <LinearProgress aria-label="Generating report" />}
    {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
    {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}
    <Stack spacing={2} sx={{ flex: 1, minHeight: 0, minWidth: 0, overflowY: "auto", overflowX: "hidden", pb: 1, "& > *": { flexShrink: 0 } }}>
      {domain === "frac" && <WellReport key={scopeKey} projectId={props.projectId} wellScan={props.wellScan} revision={revision}
        busy={busy !== null} run={run} onSelectWell={props.onSelectWell} onOpenTriage={() => props.onOpenTriage(false)} />}
      <InvestigationReports key={`investigations-${scopeKey}`} projectId={props.projectId} activeInvestigationId={props.activeInvestigationId} revision={revision}
        busy={busy !== null} run={run} onOpenInvestigations={props.onOpenInvestigations} onOpenInvestigation={props.onOpenInvestigation} />
      <ManualReport key={`manual-${scopeKey}`} projectId={domain === "frac" ? props.projectId : null} revision={revision}
        busy={busy !== null} run={run} onOpenTriage={() => props.onOpenTriage(true)} />
      <Typography variant="caption" color="text.secondary">Open downloaded HTML in a browser and use Print / Save as PDF. Reports describe saved evidence and applied rules, not certified diagnoses.</Typography>
    </Stack>
    <ModalDialog open={preview !== null} onClose={() => setPreview(null)} fullWidth maxWidth="xl"
      aria-labelledby="reports-preview-heading" slotProps={{ paper: { sx: { height: "calc(100% - 64px)" } } }}>
      <DialogTitle id="reports-preview-heading">{preview?.title ?? "Report preview"}</DialogTitle>
      <DialogContent sx={{ minHeight: 0, p: 0, display: "flex", overflow: "hidden" }}>
        {preview && <Box component="iframe" srcDoc={preview.html} sandbox="" referrerPolicy="no-referrer"
          title="HTML report preview" sx={{ width: "100%", height: "100%", border: 0, bgcolor: "#fff" }} />}
      </DialogContent>
      <DialogActions>
        <Button onClick={() => setPreview(null)}>Close</Button>
        <Button variant="contained" startIcon={<DownloadOutlinedIcon />} disabled={!preview}
          onClick={() => { if (preview) downloadReportFile(preview.file); }}>Download HTML</Button>
      </DialogActions>
    </ModalDialog>
  </Stack>;
}
