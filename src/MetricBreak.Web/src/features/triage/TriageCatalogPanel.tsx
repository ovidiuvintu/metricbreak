import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { loadStageForensicsFiles } from "../recordings/stageForensics";
import { useSessionHandoff } from "../recordings/useSessionHandoff";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  IconButton,
  MenuItem,
  Popover,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import RuleIcon from "@mui/icons-material/Rule";
import HelpOutlineIcon from "@mui/icons-material/HelpOutlined";
import UploadFileIcon from "@mui/icons-material/UploadFile";

import { ApiError } from "../../shared/api/httpClient";
import { triageApi, type TriageFile, type TriageRuleRequest, type TriageScan } from "./triageApi";
import { TriageMiniChart } from "./TriageMiniChart";
import { storeSessionUploads, uploadsFromSession } from "./triageSessionUploads";
import { triageVerdict, type TriageVerdict } from "./triageVerdict";
import { TriageRulesEditor } from "./TriageRulesEditor";
import { loadRulesPinned, saveRulesPinned } from "./triagePreferences";
import { loadTriageReviews, saveTriageReviews } from "./triageReviewStorage";
import {
  loadTriageSessionState,
  saveTriageSessionState,
  type TriageScanReference,
} from "./triageSessionStorage";
import {
  createDefaultTriageRules,
  createRuleDraft,
  isRuleEnabled,
  rulesFromDrafts,
  withDefaultTriageRules,
  type TriageRuleDraft,
} from "./triageRules";
import { recordingApi } from "../recordings/recordingApi";
import type { CreateSessionResponse } from "../recordings/recordingTypes";
import {
  defaultTriageFilters,
  fileKey,
  type TriageFilters,
  type TriageSort,
} from "./triageReview";
import { fitUpload, uploadLimitWarning } from "./triageUploadLimit";

const MAX_TRIAGE_FILES = 100;
const TRIAGE_PAGE_SIZE = 8;
const verdictRank: Record<TriageVerdict, number> = { matched: 0, "not-evaluated": 1, "no-match": 2 };

interface TriageCatalogPanelProps {
  showStageForensics?: boolean;
  projectId?: string | null;
  onOpened: (response: CreateSessionResponse, initialSequence: number | null) => void;
}

export function TriageCatalogPanel({ onOpened, showStageForensics = false, projectId }: TriageCatalogPanelProps) {
  const domainText = useDomainText();
  const beginHandoff = useSessionHandoff();
  const restoredSession = loadTriageSessionState(projectId);
  const [folderPath] = useState(restoredSession?.folderPath ?? "");
  const [scan, setScan] = useState<TriageScan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [exportingReport, setExportingReport] = useState(false);

  async function exportAuditReport(manifestId: string) {
    if (exportingReport) return;
    setExportingReport(true);
    setError(null);
    try {
      await triageApi.downloadBatchAuditReport(manifestId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to export the QA/QC report.");
    } finally {
      setExportingReport(false);
    }
  }
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [rules, setRules] = useState<TriageRuleDraft[]>(
    withDefaultTriageRules(restoredSession?.rules ?? createDefaultTriageRules()),
  );
  const [committedRules, setCommittedRules] = useState(rules);
  const rulesCommit = useRef(0);
  const [rulesChangedSinceScan, setRulesChangedSinceScan] = useState(restoredSession?.rulesChangedSinceScan ?? false);
  function commitRules(next: TriageRuleDraft[]) {
    rulesCommit.current += 1;
    const parsed = rulesFromDrafts(next);
    if ("rules" in parsed && JSON.stringify(parsed.rules) === appliedRulesKey.current) {
      setRulesChangedSinceScan(false);
    } else if (JSON.stringify(next) !== JSON.stringify(committedRules)) {
      setRulesChangedSinceScan(true);
    }
    setCommittedRules(next);
  }
  const [rulesOpen, setRulesOpenState] = useState(loadRulesPinned);
  function setRulesOpen(next: boolean | ((current: boolean) => boolean)) {
    setRulesOpenState((current) => {
      const resolved = typeof next === "function" ? next(current) : next;
      saveRulesPinned(resolved);
      return resolved;
    });
  }
  const [helpAnchor, setHelpAnchor] = useState<HTMLElement | null>(null);
  const [filters] = useState<TriageFilters>(restoredSession?.filters ?? defaultTriageFilters);
  const [sort] = useState<TriageSort>(restoredSession?.sort ?? "priority");
  const [verdictFilter, setVerdictFilter] = useState<"all" | TriageVerdict>(restoredSession?.verdictFilter ?? "all");
  const [pageIndex, setPageIndex] = useState(restoredSession?.pageIndex ?? 0);
  const resultsScrollRef = useRef<HTMLDivElement>(null);
  const [lastScan, setLastScan] = useState<TriageScanReference | null>(restoredSession?.lastScan ?? null);
  const [uploadedFiles, setUploadedFilesState] = useState<Record<string, File>>(() => uploadsFromSession(projectId ?? null));
  const setUploadedFiles = (
    next: Record<string, File> | ((current: Record<string, File>) => Record<string, File>),
  ) => {
    setUploadedFilesState((current) => {
      const resolved = typeof next === "function" ? next(current) : next;
      storeSessionUploads(resolved, projectId ?? null);
      return resolved;
    });
  };
  const [staleByPath, setStaleByPath] = useState<Record<string, { isStale: boolean; reason: string | null }>>({});
  const [restoredFromLastScan, setRestoredFromLastScan] = useState(false);
  const [removedFilePaths, setRemovedFilePaths] = useState<string[]>(restoredSession?.removedFilePaths ?? []);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const reopenInputRef = useRef<HTMLInputElement>(null);
  const pendingOpenRef = useRef<TriageFile | null>(null);
  const appliedRulesKey = useRef<string | null>(null);

  useEffect(() => {
    const manifestId = restoredSession?.lastScan?.manifestId;
    if (!manifestId) {
      return;
    }

    let cancelled = false;
    void triageApi
      .getManifestScan(manifestId)
      .then((savedScan) => {
        if (cancelled) return;
        rememberScan(savedScan, { restored: true });
      })
      .catch((err) => {
        if (cancelled) return;
        setLastScan(null);
        setRestoredFromLastScan(false);
        setNotice(err instanceof Error
          ? `Last scan could not be restored: ${err.message}`
          : "Last scan could not be restored. Run a new scan.");
      });

    return () => {
      cancelled = true;
    };
  // Restore once on mount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    saveTriageSessionState({
      folderPath,
      rules,
      filters,
      sort,
      verdictFilter,
      pageIndex,
      lastScan,
      removedFilePaths,
      rulesChangedSinceScan,
    }, projectId);
  }, [folderPath, rules, filters, sort, verdictFilter, pageIndex, lastScan, removedFilePaths, rulesChangedSinceScan, projectId]);

  async function scanSampleRecordings() {
    setBusy(true);
    setError(null);
    try {
      const files = await loadStageForensicsFiles();
      const existing = new Set((scan?.files ?? []).map(file => file.filePath));
      const newFiles = files.filter(file => !existing.has(file.name));
      if (!newFiles.length) {
        setNotice(domainText("The Stage Forensics file names are already in this triage batch."));
        return;
      }
      await addChosenFiles(newFiles, 0);
    } catch (error) {
      setError(error instanceof Error ? error.message : domainText("Unable to load the Stage Forensics recordings."));
    } finally {
      setBusy(false);
    }
  }

  async function scanSelected(list: FileList | null) {
    const selected = list ? Array.from(list) : [];
    if (fileInputRef.current) fileInputRef.current.value = "";

    const csv = selected.filter((file) => file.name.toLowerCase().endsWith(".csv"));
    const skipped = selected.length - csv.length;
    if (csv.length === 0) {
      setWarning(null);
      setError("Choose at least one CSV file.");
      return;
    }

    await addChosenFiles(csv, skipped);
  }

  async function addChosenFiles(csv: File[], skipped: number) {
    const incoming = new Map<string, File>();
    for (const file of csv) {
      incoming.set(normalizeDisplayPath(file.webkitRelativePath || file.name), file);
    }

    const existingFiles = scan?.files ?? [];
    const existingPaths = new Set(existingFiles.map((file) => file.filePath));
    let addedCount = 0;
    for (const path of incoming.keys()) {
      if (!existingPaths.has(path)) addedCount += 1;
    }
    if (existingFiles.length + addedCount > MAX_TRIAGE_FILES) {
      const room = MAX_TRIAGE_FILES - existingFiles.length;
      setWarning(null);
      setError(room <= 0
        ? `${domainText("Triage already has ")}${MAX_TRIAGE_FILES} CSV files.`
        : `${domainText("Triage holds ")}${MAX_TRIAGE_FILES} CSV files. ${room} more can be added.`);
      return;
    }

    const parsed = rulesFromDrafts(rules);
    const ruleRequests = "error" in parsed ? [] : parsed.rules;
    const keepingFolder = Boolean(scan?.folderPath);
    const filesToScan = keepingFolder
      ? [...incoming.values()]
      : Object.values({ ...uploadedFiles, ...Object.fromEntries(incoming) });
    const { included, omitted } = fitUpload(filesToScan);
    const limitWarning = omitted.length > 0 ? uploadLimitWarning(omitted) : null;
    if (included.length === 0) {
      setWarning(limitWarning);
      setError(null);
      return;
    }

    setWarning(limitWarning);
    setNotice(skipped > 0
      ? `Skipped ${skipped} file${skipped === 1 ? "" : "s"} that ${skipped === 1 ? "is" : "are"} not CSV.`
      : null);

    if (keepingFolder && scan) {
      await scanUploaded(included, ruleRequests, (added) => {
        setScan({
          ...scan,
          files: mergeFiles(scan.files, added.files),
        });
        setPageIndex(0);
        setUploadedFiles((current) => ({
          ...current,
          ...Object.fromEntries(included.map((file) => [
            normalizeDisplayPath(file.webkitRelativePath || file.name),
            file,
          ])),
        }));
      });
      return;
    }

    await scanUploaded(included, ruleRequests, (added) => {
      rememberScan(added);
      const byDisplayPath: Record<string, File> = {};
      for (const file of included) {
        byDisplayPath[normalizeDisplayPath(file.webkitRelativePath || file.name)] = file;
      }
      setUploadedFiles(byDisplayPath);
    });
  }

  async function scanUploaded(
    files: File[],
    ruleRequests: TriageRuleRequest[],
    accept: (scanResult: TriageScan) => void,
  ) {
    const key = JSON.stringify(ruleRequests);
    appliedRulesKey.current = key;
    const body = new FormData();
    for (const file of files) {
      body.append("files", file, file.webkitRelativePath || file.name);
    }
    if (ruleRequests.length > 0) {
      body.append("rules", JSON.stringify(ruleRequests));
    }

    setBusy(true);
    setError(null);
    try {
      accept(await triageApi.scanFiles(body));
    } catch (err) {
      if (appliedRulesKey.current === key) appliedRulesKey.current = null;
      if (err instanceof ApiError && err.code === "UploadTooLarge") {
        setWarning(err.message);
        return;
      }
      setError(err instanceof Error ? err.message : "Unable to scan those files.");
    } finally {
      setBusy(false);
    }
  }

  function rememberScan(next: TriageScan, options?: { restored?: boolean }) {
    const restored = options?.restored === true;
    const hidden = restored ? new Set(removedFilePaths) : new Set<string>();
    const files = restored
      ? next.files.filter((file) => !hidden.has(file.filePath))
      : next.files;
    if (!restored) {
      setRemovedFilePaths([]);
      setPageIndex(0);
      setRulesChangedSinceScan(false);
    }
    if (restored && files.length === 0) {
      setScan(null);
      setRestoredFromLastScan(false);
      setLastScan(null);
      setRemovedFilePaths([]);
      setStaleByPath({});
      return;
    }

    setScan({ ...next, files });
    setRestoredFromLastScan(restored);
    setLastScan({
      manifestId: next.manifestId,
      scannedAtUtc: next.scannedAtUtc,
      rulesVersion: next.rulesVersion,
      parserVersion: next.parserVersion,
      folderPath: next.folderPath,
    });
    setStaleByPath({});
    const reviews = loadTriageReviews(next);
    saveTriageReviews(next, reviews);

    if (next.manifestId) {
      void refreshStale(next.manifestId);
    }
  }

  useEffect(() => {
    if (rulesCommit.current === 0 || scan?.folderPath) return;
    const files = Object.values(uploadedFiles);
    if (files.length === 0) return;
    const parsed = rulesFromDrafts(committedRules);
    if ("error" in parsed) return;
    const key = JSON.stringify(parsed.rules);
    if (key === appliedRulesKey.current) return;

    void scanUploaded(files, parsed.rules, (added) => {
      rememberScan(added);
      const byDisplayPath: Record<string, File> = {};
      for (const file of files) {
        byDisplayPath[normalizeDisplayPath(file.webkitRelativePath || file.name)] = file;
      }
      setUploadedFiles(byDisplayPath);
    });
  // A typed threshold is committed when the field is left, so this does not run between keystrokes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [committedRules, uploadedFiles, scan?.folderPath]);

  async function refreshStale(manifestId: string) {
    try {
      const report = await triageApi.checkStale(manifestId);
      const next: Record<string, { isStale: boolean; reason: string | null }> = {};
      for (const file of report.files) {
        next[file.filePath] = {
          isStale: file.isStale,
          reason: file.reason,
        };
      }
      setStaleByPath(next);
    } catch (err) {
      setNotice(err instanceof Error
        ? `Stale check unavailable: ${err.message}`
        : "Stale check unavailable.");
    }
  }

  async function openArchivedUpload(file: TriageFile, manifestId: string) {
    const handoff = beginHandoff();
    setOpeningKey(file.filePath);
    setError(null);
    try {
      const opened = await triageApi.openUpload(
        manifestId,
        file.filePath,
        file.firstRuleSampleSequence ?? 0,
      );
      handoff(opened, result => onOpened(result, file.firstRuleSampleSequence ?? 0));
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.code === "UploadNotFound") return false;
      setError(err instanceof Error ? err.message : domainText("Unable to open recording."));
      return true;
    } finally {
      setOpeningKey(null);
    }
  }

  function requestLocalFile(file: TriageFile) {
    pendingOpenRef.current = file;
    setError(null);
    if (reopenInputRef.current) reopenInputRef.current.value = "";
    reopenInputRef.current?.click();
  }

  async function openChosenFile(list: FileList | null) {
    const pending = pendingOpenRef.current;
    pendingOpenRef.current = null;
    const chosen = list?.[0];
    if (reopenInputRef.current) reopenInputRef.current.value = "";
    if (!pending || !chosen) return;

    if (!sameChosenFile(chosen.name, pending)) {
      setError(`Choose ${pending.fileName} to open this chart.`);
      return;
    }

    const handoff = beginHandoff();
    setOpeningKey(pending.filePath);
    setError(null);
    try {
      const opened = await recordingApi.importCsv(chosen);
      handoff(opened, result => {
        setUploadedFiles((current) => ({ ...current, [pending.filePath]: chosen }));
        onOpened(result, pending.firstRuleSampleSequence ?? 0);
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : domainText("Unable to open recording."));
    } finally {
      setOpeningKey(null);
    }
  }

  async function openFile(file: TriageFile) {
    setError(null);
    const uploaded = uploadedFiles[file.filePath];
    if (!uploaded) {
      if (scan?.manifestId && await openArchivedUpload(file, scan.manifestId)) return;
      requestLocalFile(file);
      return;
    }

    const handoff = beginHandoff();
    setOpeningKey(file.filePath);
    try {
      const opened = await recordingApi.importCsv(uploaded);
      handoff(opened, result => onOpened(result, file.firstRuleSampleSequence ?? 0));
    } catch (err) {
      setError(err instanceof Error ? err.message : domainText("Unable to open recording."));
    } finally {
      setOpeningKey(null);
    }
  }

  function removeFile(filePath: string) {
    if (!scan) return;
    const files = scan.files.filter((file) => file.filePath !== filePath);
    setUploadedFiles((current) => {
      if (!(filePath in current)) return current;
      const next = { ...current };
      delete next[filePath];
      return next;
    });
    if (files.length === 0) {
      setPageIndex(0);
      setScan(null);
      setRestoredFromLastScan(false);
      setLastScan(null);
      setRemovedFilePaths([]);
      setStaleByPath({});
      return;
    }

    if (scan.manifestId) {
      setRemovedFilePaths((current) => current.includes(filePath) ? current : [...current, filePath]);
    }
    const remainingVisible = files.filter(file => verdictFilter === "all" || triageVerdict(file).verdict === verdictFilter);
    setPageIndex(current => Math.min(current, Math.max(0, Math.ceil(remainingVisible.length / TRIAGE_PAGE_SIZE) - 1)));
    setScan({ ...scan, files });
  }

  const filesWithStale: TriageFile[] = useMemo(() =>
    scan?.files.map((file) => ({
      ...file,
      isStale: staleByPath[file.filePath]?.isStale,
      staleReason: staleByPath[file.filePath]?.reason ?? null,
    })) ?? [], [scan, staleByPath]);

  const shown = useMemo(() => filesWithStale
    .map(file => ({ file, verdict: triageVerdict(file).verdict }))
    .filter(({ verdict }) => verdictFilter === "all" || verdict === verdictFilter)
    .sort((left, right) => verdictRank[left.verdict] - verdictRank[right.verdict]
      || (right.file.matchedRuleCount ?? 0) - (left.file.matchedRuleCount ?? 0)
      || left.file.fileName.localeCompare(right.file.fileName, undefined, { numeric: true }))
    .map(({ file }) => file), [filesWithStale, verdictFilter]);
  const pageCount = Math.max(1, Math.ceil(shown.length / TRIAGE_PAGE_SIZE));
  const currentPage = Math.min(pageIndex, pageCount - 1);
  const pageStart = currentPage * TRIAGE_PAGE_SIZE;
  const pageFiles = shown.slice(pageStart, pageStart + TRIAGE_PAGE_SIZE);

  useEffect(() => {
    if (resultsScrollRef.current) resultsScrollRef.current.scrollTop = 0;
  }, [currentPage, verdictFilter]);

  const channelNames = useMemo(() => channelNamesFromScan(scan), [scan]);
  const hasFiles = filesWithStale.length > 0;
  const rulesDisabled = busy || !hasFiles;
  const enabledCount = rules.filter(isRuleEnabled).length;
  const rulesLabel = enabledCount === rules.length
    ? `Rules: ${rules.length}`
    : `Rules: ${enabledCount}/${rules.length} enabled`;
  const needsLocalFiles = Boolean(scan?.folderPath) || Object.keys(uploadedFiles).length === 0;
  const counts = { matched: 0, "no-match": 0, "not-evaluated": 0 };
  for (const file of filesWithStale) counts[triageVerdict(file).verdict] += 1;
  const dataQuality = useMemo(() => {
    const missingRows = filesWithStale.reduce((total, file) => total + (file.timestampQuality?.gapCount ?? 0), 0);
    const duplicateRows = filesWithStale.reduce((total, file) => total + (file.timestampQuality?.duplicateGroupCount ?? 0), 0);
    const missingValues = filesWithStale.reduce((total, file) => total + (file.missingData?.missingValueCount ?? 0), 0);
    const invalidFiles = filesWithStale.filter((file) => file.importIssues.length > 0).length;
    const missingChannels = new Set<string>();
    for (const file of filesWithStale) {
      for (const channel of file.channels) {
        if (channel.missingCount > 0) missingChannels.add(channel.name);
      }
    }
    return { missingRows, duplicateRows, missingValues, invalidFiles, missingChannels: [...missingChannels].sort() };
  }, [filesWithStale]);

  const rulesPanelContent = (
    <>
      <ToolWindowHeader title={domainText("Triage rules")}>
        <Tooltip title="Collapse rules">
          <IconButton size="small" aria-label="Collapse rules" onClick={() => setRulesOpen(false)}>
            <ChevronRightIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </ToolWindowHeader>
      <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", p: 1.5 }}>
        <TriageRulesEditor
          rules={rules}
          channelNames={channelNames}
          disabled={rulesDisabled}
          onChange={setRules}
          onCommit={commitRules}
        />
      </Box>
    </>
  );

  return (
    <Stack spacing={0} sx={{ minWidth: 0, flex: 1, minHeight: 0, overflow: "hidden" }}>
      <Stack
        direction="row"
        useFlexGap
        spacing={0.5}
        sx={{
          alignItems: "center",
          flexWrap: "wrap",
          px: 1,
          py: 0.5,
          borderBottom: 1,
          borderColor: "divider",
          bgcolor: "action.hover",
        }}
      >
        <Typography variant="h6" sx={{ mr: 1 }}>{domainText("Triage")}</Typography>
        <Button
          size="small"
          startIcon={<UploadFileIcon />}
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
        >
          Choose CSV files
        </Button>
        {showStageForensics && (
          <Button size="small" disabled={busy} onClick={() => void scanSampleRecordings()}>{domainText("Add Stage Forensics recordings")}</Button>
        )}
        {hasFiles && (
          <>
            <Tooltip title={rulesOpen ? "Collapse the rules drawer" : "Expand the rules drawer"}>
              <Button
                size="small"
                variant={rulesOpen ? "contained" : "outlined"}
                startIcon={<RuleIcon />}
                aria-pressed={rulesOpen}
                aria-label={rulesLabel}
                onClick={() => setRulesOpen(current => !current)}
              >
                {rulesLabel}
              </Button>
            </Tooltip>
            <Button
              size="small"
              startIcon={<AddIcon />}
              disabled={rulesDisabled}
              onClick={() => {
                const next = [...rules, createRuleDraft()];
                setRules(next);
                commitRules(next);
                setRulesOpen(true);
              }}
            >
              Add rule
            </Button>
          </>
        )}
        <Box sx={{ flex: 1 }} />
        {hasFiles && (
          <>
            <CountPill label="Matched" color="error.main" count={counts.matched} />
            <CountPill label="No match" color="success.main" count={counts["no-match"]} />
            <CountPill label="Not evaluated" color="text.disabled" count={counts["not-evaluated"]} />
          </>
        )}
        <IconButton size="small" aria-label={domainText("Triage help")} onClick={(event) => setHelpAnchor(event.currentTarget)}>
          <HelpOutlineIcon fontSize="small" />
        </IconButton>
        {busy && <CircularProgress size={18} />}
      </Stack>
      <Popover
        open={Boolean(helpAnchor)}
        anchorEl={helpAnchor}
        onClose={() => setHelpAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
      >
        <Typography variant="body2" sx={{ p: 2, maxWidth: 360 }}>
          Choose up to {MAX_TRIAGE_FILES} CSV files, then add rules. Further selections add files within the batch limit.
          All loaded files are scanned; charts are displayed eight per page. Filter by result to focus on matching files.
          Red outlines indicate a match, green means no rules matched, and gray means the file or a rule was not evaluated.
          Select a chart to open it in replay.
        </Typography>
      </Popover>

      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        multiple
        hidden
        onChange={(event) => void scanSelected(event.target.files)}
      />
      <input
        ref={reopenInputRef}
        type="file"
        accept=".csv,text/csv"
        hidden
        aria-label="Choose the CSV for this chart"
        onChange={(event) => void openChosenFile(event.target.files)}
      />

      <Stack spacing={1} sx={{ px: 1, "&:not(:empty)": { pt: 1 } }}>
        {error && <Alert severity="error">{error}</Alert>}
        {warning && <Alert severity="warning">{warning}</Alert>}
        {notice && <Alert severity="info">{notice}</Alert>}
        {hasFiles && (
          <Alert severity={dataQuality.invalidFiles > 0 || dataQuality.missingValues > 0 ? "warning" : "info"}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>Data quality summary</Typography>
            <Typography variant="body2">
              {`${dataQuality.missingRows.toLocaleString()} missing-row gaps · ${dataQuality.duplicateRows.toLocaleString()} duplicate timestamp groups · ${dataQuality.missingValues.toLocaleString()} missing channel values · ${dataQuality.invalidFiles.toLocaleString()} file${dataQuality.invalidFiles === 1 ? "" : "s"} with import issues`}
            </Typography>
            {dataQuality.missingChannels.length > 0 && (
              <Typography variant="caption" sx={{ display: "block" }}>
                {`Channels with missing values: ${dataQuality.missingChannels.join(", ")}`}
              </Typography>
            )}
          </Alert>
        )}
        {hasFiles && rulesChangedSinceScan && (
          <Alert severity="warning">
            {needsLocalFiles
              ? "Rules have changed. Displayed results may use the previous rules; choose the CSV files again to apply edits."
              : "Rules have changed. Displayed results may use the previous rules until the updated scan completes."}
          </Alert>
        )}
        {restoredFromLastScan && (
          <Alert severity="info">
            Restored from last scan snapshot.
          </Alert>
        )}
        {!scan && lastScan && (
          <Typography variant="caption" color="text.secondary">
            {`Last scan ${new Date(lastScan.scannedAtUtc).toLocaleString()} · manifest ${shortToken(lastScan.manifestId)} · rules ${shortToken(lastScan.rulesVersion)} · parser ${lastScan.parserVersion ?? "unknown"}${lastScan.folderPath ? ` · ${lastScan.folderPath}` : ""}`}
          </Typography>
        )}
      </Stack>

      <Box
        sx={{
          display: "flex",
          flexDirection: { xs: "column", md: "row" },
          alignItems: "stretch",
          gap: 1,
          p: 1,
          minWidth: 0,
          flex: 1,
          minHeight: 0,
        }}
      >
      <ToolWindow title={domainText("Triage results")} grow>
      {scan ? (
        <Stack spacing={1.5} sx={{ flex: 1, minWidth: 0, minHeight: 0, overflow: "hidden", p: 1.5 }}>
          {removedFilePaths.length > 0 && <Typography variant="caption" color="text.secondary">
            The QA/QC report includes the full saved scan, even cards removed from this view.
          </Typography>}
          {scan.truncated && (
            <Alert severity="warning">
              {scan.omittedFileCount.toLocaleString()} more CSV file{scan.omittedFileCount === 1 ? "" : "s"} were left out of this scan.
            </Alert>
          )}
          {scan.files.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              No CSV files were found.
            </Typography>
          ) : (
            <>
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center", flexShrink: 0 }}>
                <TextField
                  select
                  size="small"
                  label="Result"
                  value={verdictFilter}
                  onChange={event => {
                    setVerdictFilter(event.target.value as "all" | TriageVerdict);
                    setPageIndex(0);
                  }}
                  sx={{ minWidth: 170 }}
                >
                  <MenuItem value="all">All files</MenuItem>
                  <MenuItem value="matched">Matched</MenuItem>
                  <MenuItem value="not-evaluated">Not evaluated</MenuItem>
                  <MenuItem value="no-match">No match</MenuItem>
                </TextField>
                <Typography variant="caption" color="text.secondary" role="status" sx={{ flex: 1 }}>
                  {shown.length > 0
                    ? `Showing ${pageStart + 1}–${pageStart + pageFiles.length} of ${shown.length} ${verdictFilter === "all" ? "files" : "filtered files"}`
                    : "0 filtered files"}
                </Typography>
                <Button variant="outlined" size="small"
                  disabled={busy || exportingReport || !scan.manifestId || rulesChangedSinceScan}
                  title="Export the full saved scan, including filtered, paginated or removed cards."
                  onClick={() => { if (scan.manifestId) void exportAuditReport(scan.manifestId); }}>
                  {exportingReport ? "Exporting…" : "Export QA/QC report"}
                </Button>
                <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
                  <Button size="small" disabled={currentPage === 0} onClick={() => setPageIndex(currentPage - 1)}>
                    Previous
                  </Button>
                  <Typography variant="body2">Page {currentPage + 1} of {pageCount}</Typography>
                  <Button size="small" disabled={currentPage + 1 >= pageCount} onClick={() => setPageIndex(currentPage + 1)}>
                    Next
                  </Button>
                </Stack>
              </Stack>
              <Box ref={resultsScrollRef} sx={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
                {shown.length === 0 && (
                  <Typography variant="body2" color="text.secondary">No files match this filter.</Typography>
                )}
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                    gap: 1.5,
                  }}
                >
                  {pageFiles.map((file) => (
                    <TriageMiniChart
                      key={fileKey(file)}
                      file={file}
                      busy={busy || openingKey === file.filePath}
                      onOpen={() => void openFile(file)}
                      onRemove={() => removeFile(file.filePath)}
                    />
                  ))}
                </Box>
              </Box>
            </>
          )}
        </Stack>
      ) : (
        <Box sx={{ flex: 1, p: 1.5 }}>
          <Typography variant="body2" color="text.secondary">
            Choose CSV files to see them here.
          </Typography>
        </Box>
      )}
      </ToolWindow>
      {hasFiles && (rulesOpen ? (
        <ToolWindow
          title={domainText("Triage rules")}
          ariaLabel="Triage rules"
          role="complementary"
          width={{ xs: "100%", md: 420 }}
        >
          {rulesPanelContent}
        </ToolWindow>
      ) : (
        <Stack
          role="complementary"
          aria-label={domainText("Triage rules (collapsed)")}
          sx={{
            alignItems: "center",
            flex: "0 0 auto",
            width: { xs: "100%", md: 40 },
            border: 1,
            borderColor: "divider",
            bgcolor: "action.hover",
          }}
        >
          <Tooltip title="Expand rules" placement="left">
            <IconButton aria-label="Expand rules" onClick={() => setRulesOpen(true)} sx={{ my: 0.5 }}>
              <ChevronLeftIcon />
            </IconButton>
          </Tooltip>
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: { xs: "none", md: "block" }, writingMode: "vertical-rl", py: 1, userSelect: "none" }}
          >
            {rulesLabel}
          </Typography>
        </Stack>
      ))}
      </Box>

      <Stack
        direction="row"
        spacing={2}
        sx={{ px: 1.5, py: 0.25, borderTop: 1, borderColor: "divider", bgcolor: "primary.main", color: "primary.contrastText" }}
      >
        <Typography variant="caption" sx={{ flex: 1 }}>{busy ? "Working…" : "Ready"}</Typography>
        {scan && hasFiles && (
          <Typography variant="caption" aria-label="File status summary">
            {`Matched ${counts.matched} · No match ${counts["no-match"]} · Not evaluated ${counts["not-evaluated"]}`}
          </Typography>
        )}
        <Typography variant="caption">{`${filesWithStale.length} ${filesWithStale.length === 1 ? "file" : "files"}`}</Typography>
      </Stack>
    </Stack>
  );
}

interface ToolWindowHeaderProps {
  title: string;
  children?: ReactNode;
}

function ToolWindowHeader({ title, children }: ToolWindowHeaderProps) {
  return (
    <Stack
      direction="row"
      sx={{
        alignItems: "center",
        px: 1.5,
        py: 0.25,
        borderBottom: 1,
        borderColor: "divider",
        bgcolor: "action.hover",
        flexShrink: 0,
      }}
    >
      <Typography variant="subtitle2" sx={{ flex: 1 }}>{title}</Typography>
      {children}
    </Stack>
  );
}

interface ToolWindowProps {
  title: string;
  children: ReactNode;
  grow?: boolean;
  ariaLabel?: string;
  role?: string;
  width?: { xs: string; md: number };
}

function ToolWindow({ title, children, grow, ariaLabel, role, width }: ToolWindowProps) {
  return (
    <Box
      role={role}
      aria-label={ariaLabel}
      sx={{
        display: "flex",
        flexDirection: "column",
        flex: grow ? 1 : "0 0 auto",
        width: grow ? undefined : width,
        minWidth: 0,
        minHeight: 0,
        maxHeight: { xs: grow ? "none" : "70vh", md: "none" },
        border: 1,
        borderColor: "divider",
        overflow: "hidden",
      }}
    >
      {grow && <ToolWindowHeader title={title} />}
      {children}
    </Box>
  );
}

interface CountPillProps {
  label: string;
  color: string;
  count: number;
}

function CountPill({ label, color, count }: CountPillProps) {
  return (
    <Tooltip title={label}>
      <Stack
        direction="row"
        spacing={0.75}
        sx={{ alignItems: "center", px: 0.75, py: 0.25, border: 1, borderColor: "divider", borderRadius: 0.5 }}
      >
        <Box sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: color }} />
        <Typography variant="caption">{count}</Typography>
      </Stack>
    </Tooltip>
  );
}


function mergeFiles(current: TriageFile[], added: TriageFile[]): TriageFile[] {
  const next = [...current];
  for (const file of added) {
    const index = next.findIndex((item) => item.filePath === file.filePath);
    if (index >= 0) next[index] = file;
    else next.push(file);
  }
  return next;
}

function channelNamesFromScan(scan: TriageScan | null): string[] {
  const names = new Set<string>();
  for (const file of scan?.files ?? []) {
    for (const channel of file.channels) {
      const name = channel.name.trim();
      if (name) names.add(name);
    }
  }
  return [...names].sort((left, right) => left.localeCompare(right));
}

function normalizeDisplayPath(path: string): string {
  const normalized = path.replaceAll("\\", "/").trim().replace(/^\/+/, "");
  return normalized.length === 0 ? "recording.csv" : normalized;
}

function sameChosenFile(chosenName: string, file: TriageFile): boolean {
  const chosen = normalizeDisplayPath(chosenName).toLowerCase();
  const displayName = normalizeDisplayPath(file.fileName).split("/").pop()?.toLowerCase() ?? "";
  const pathName = normalizeDisplayPath(file.filePath).split("/").pop()?.toLowerCase() ?? "";
  return chosen === displayName || chosen === pathName;
}

function shortToken(value: string | null): string {
  if (!value) return "n/a";
  return value.length <= 12 ? value : `${value.slice(0, 12)}…`;
}

