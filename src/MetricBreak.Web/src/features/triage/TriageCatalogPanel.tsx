import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Drawer,
  IconButton,
  Popover,
  Stack,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import PushPinIcon from "@mui/icons-material/PushPin";
import PushPinOutlinedIcon from "@mui/icons-material/PushPinOutlined";
import HelpOutlineIcon from "@mui/icons-material/HelpOutlined";
import UploadFileIcon from "@mui/icons-material/UploadFile";

import { ApiError } from "../../shared/api/httpClient";
import { triageApi, type TriageFile, type TriageRuleRequest, type TriageScan } from "./triageApi";
import { TriageMiniChart, triageVerdict } from "./TriageMiniChart";
import { TriageRulesEditor } from "./TriageRulesEditor";
import { loadTriageReviews, saveTriageReviews } from "./triageReviewStorage";
import {
  loadTriageSessionState,
  saveTriageSessionState,
  type TriageScanReference,
} from "./triageSessionStorage";
import { createRuleDraft, rulesFromDrafts, type TriageRuleDraft } from "./triageRules";
import { recordingApi } from "../recordings/recordingApi";
import type { CreateSessionResponse } from "../recordings/recordingTypes";
import {
  defaultTriageFilters,
  fileKey,
  type TriageFilters,
  type TriageSort,
} from "./triageReview";
import { fitUpload, uploadLimitWarning } from "./triageUploadLimit";

const MAX_TRIAGE_CHARTS = 8;

interface TriageCatalogPanelProps {
  onOpened: (response: CreateSessionResponse, initialSequence: number | null) => void;
}

export function TriageCatalogPanel({ onOpened }: TriageCatalogPanelProps) {
  const restoredSession = loadTriageSessionState();
  const [folderPath] = useState(restoredSession?.folderPath ?? "");
  const [scan, setScan] = useState<TriageScan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [rules, setRules] = useState<TriageRuleDraft[]>(restoredSession?.rules ?? []);
  const [committedRules, setCommittedRules] = useState(rules);
  const rulesCommit = useRef(0);
  function commitRules(next: TriageRuleDraft[]) {
    rulesCommit.current += 1;
    setCommittedRules(next);
  }
  const [rulesOpen, setRulesOpen] = useState(false);
  const [rulesPinned, setRulesPinned] = useState(loadRulesPinned);
  function togglePinned() {
    const next = !rulesPinned;
    setRulesPinned(next);
    setRulesOpen(false);
    saveRulesPinned(next);
  }
  const [helpAnchor, setHelpAnchor] = useState<HTMLElement | null>(null);
  const [filters] = useState<TriageFilters>(restoredSession?.filters ?? defaultTriageFilters);
  const [sort] = useState<TriageSort>(restoredSession?.sort ?? "priority");
  const [lastScan, setLastScan] = useState<TriageScanReference | null>(restoredSession?.lastScan ?? null);
  const [uploadedFiles, setUploadedFilesState] = useState<Record<string, File>>(uploadsFromSession);
  const setUploadedFiles = (
    next: Record<string, File> | ((current: Record<string, File>) => Record<string, File>),
  ) => {
    setUploadedFilesState((current) => {
      const resolved = typeof next === "function" ? next(current) : next;
      storeSessionUploads(resolved);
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
      lastScan,
      removedFilePaths,
    });
  }, [folderPath, rules, filters, sort, lastScan, removedFilePaths]);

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
    if (existingFiles.length + addedCount > MAX_TRIAGE_CHARTS) {
      const room = MAX_TRIAGE_CHARTS - existingFiles.length;
      setWarning(null);
      setError(room <= 0
        ? `Triage already has ${MAX_TRIAGE_CHARTS} CSV files.`
        : `Triage holds ${MAX_TRIAGE_CHARTS} CSV files. ${room} more can be added.`);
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
    lock = true,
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

    if (lock) setBusy(true);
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
      if (lock) setBusy(false);
    }
  }

  function rememberScan(next: TriageScan, options?: { restored?: boolean }) {
    const restored = options?.restored === true;
    const hidden = restored ? new Set(removedFilePaths) : new Set<string>();
    const files = restored
      ? next.files.filter((file) => !hidden.has(file.filePath))
      : next.files;
    if (!restored) setRemovedFilePaths([]);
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
    }, false);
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
    setOpeningKey(file.filePath);
    setError(null);
    try {
      const opened = await triageApi.openUpload(
        manifestId,
        file.filePath,
        file.firstRuleSampleSequence,
      );
      onOpened(opened, file.firstRuleSampleSequence);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.code === "UploadNotFound") return false;
      setError(err instanceof Error ? err.message : "Unable to open recording.");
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

    setOpeningKey(pending.filePath);
    setError(null);
    try {
      const opened = await recordingApi.importCsv(chosen);
      setUploadedFiles((current) => ({ ...current, [pending.filePath]: chosen }));
      onOpened(opened, pending.firstRuleSampleSequence);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to open recording.");
    } finally {
      setOpeningKey(null);
    }
  }

  async function openFile(
    file: TriageFile,
    options?: { allowStale?: boolean },
  ) {
    setError(null);
    const uploaded = uploadedFiles[file.filePath];
    if (!uploaded && !scan?.folderPath) {
      if (scan?.manifestId && await openArchivedUpload(file, scan.manifestId)) return;
      requestLocalFile(file);
      return;
    }

    setOpeningKey(file.filePath);
    try {
      if (uploaded) {
        const opened = await recordingApi.importCsv(uploaded);
        onOpened(opened, file.firstRuleSampleSequence);
        return;
      }

      if (scan?.folderPath) {
        const stale = staleByPath[file.filePath];
        const isStale = stale?.isStale === true;
        const fileChanged = stale?.reason === "SizeChanged" || stale?.reason === "LastWriteChanged";
        if (isStale && !fileChanged && !options?.allowStale) {
          setError("This file is marked stale. Rescan before opening it at the previous match.");
          return;
        }

        const openChangedFile = options?.allowStale === true || fileChanged;
        const initialSequence = openChangedFile ? null : file.firstRuleSampleSequence;
        const opened = await triageApi.openFile(
          file.filePath,
          initialSequence,
          openChangedFile ? null : file.sizeInBytes,
          openChangedFile ? null : file.lastWriteTimeUtc,
        );
        onOpened(opened, initialSequence);
      }
    } catch (err) {
      if (err instanceof ApiError && (err.code === "FileNotFound" || err.code === "FileChanged")) {
        setError(`${err.message}`);
        return;
      }
      setError(err instanceof Error ? err.message : "Unable to open recording.");
    } finally {
      setOpeningKey(null);
    }
  }

  function removeRestoredFile(filePath: string) {
    if (!scan) return;
    const files = scan.files.filter((file) => file.filePath !== filePath);
    setUploadedFiles((current) => {
      if (!(filePath in current)) return current;
      const next = { ...current };
      delete next[filePath];
      return next;
    });
    if (files.length === 0) {
      setScan(null);
      setRestoredFromLastScan(false);
      setLastScan(null);
      setRemovedFilePaths([]);
      setStaleByPath({});
      return;
    }

    setRemovedFilePaths((current) => current.includes(filePath) ? current : [...current, filePath]);
    setScan({ ...scan, files });
  }

  const filesWithStale: TriageFile[] =
    scan?.files.map((file) => ({
      ...file,
      isStale: staleByPath[file.filePath]?.isStale,
      staleReason: staleByPath[file.filePath]?.reason ?? null,
    })) ?? [];

  const shown = filesWithStale;
  const channelNames = useMemo(() => channelNamesFromScan(scan), [scan]);
  const rulesDisabled = busy || !scan || scan.files.length === 0;
  const counts = { matched: 0, "no-match": 0, "not-evaluated": 0 };
  for (const file of shown) counts[triageVerdict(file).verdict] += 1;

  const rulesPanelContent = (
    <>
      <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", mb: 1 }}>
        <Typography variant="h6">Triage rules</Typography>
        <Stack direction="row">
          <IconButton
            aria-label={rulesPinned ? "Unpin rules" : "Pin rules"}
            aria-pressed={rulesPinned}
            onClick={togglePinned}
          >
            {rulesPinned ? <PushPinIcon /> : <PushPinOutlinedIcon />}
          </IconButton>
          {!rulesPinned && (
            <IconButton aria-label="Close rules" onClick={() => setRulesOpen(false)}><CloseIcon /></IconButton>
          )}
        </Stack>
      </Stack>
      <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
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
    <Stack spacing={1.5} sx={{ p: 2, minWidth: 0, flex: 1, minHeight: 0, overflow: "hidden" }}>
      <Stack direction="row" useFlexGap spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
        <Typography variant="h6" sx={{ mr: 1 }}>Triage</Typography>
        <Button
          variant="outlined"
          startIcon={<UploadFileIcon />}
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
        >
          Choose CSV files
        </Button>
        <Typography variant="body2" color="text.secondary">
          {`${shown.length} ${shown.length === 1 ? "file" : "files"}`}
        </Typography>
        <Button variant="outlined" onClick={() => setRulesOpen(true)}>
          {`Rules: ${rules.length}`}
        </Button>
        <Button
          startIcon={<AddIcon />}
          disabled={rulesDisabled}
          onClick={() => {
            setRules(current => {
              const next = [...current, createRuleDraft()];
              commitRules(next);
              return next;
            });
            setRulesOpen(true);
          }}
        >
          Add rule
        </Button>
        <IconButton aria-label="Triage help" onClick={(event) => setHelpAnchor(event.currentTarget)}>
          <HelpOutlineIcon />
        </IconButton>
        {busy && <CircularProgress size={22} />}
      </Stack>
      <Popover
        open={Boolean(helpAnchor)}
        anchorEl={helpAnchor}
        onClose={() => setHelpAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
      >
        <Typography variant="body2" sx={{ p: 2, maxWidth: 360 }}>
          Choose up to eight CSV files, then add rules. Further selections add files. Red outlines indicate a match,
          green means no rules matched, and gray means the file or a rule was not evaluated. Select a chart to open it in replay.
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

      {error && <Alert severity="error">{error}</Alert>}
      {warning && <Alert severity="warning">{warning}</Alert>}
      {notice && <Alert severity="info">{notice}</Alert>}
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

      <Drawer
        anchor="right"
        open={rulesOpen && !rulesPinned}
        onClose={() => setRulesOpen(false)}
        slotProps={{ paper: { "aria-label": "Triage rules", sx: { width: { xs: "100%", sm: 520 }, maxWidth: "100%", p: 2, overflow: "hidden" } } }}
      >
        {rulesPanelContent}
      </Drawer>

      {scan && shown.length > 0 && (
        <Typography variant="body2" color="text.secondary" aria-label="File status summary">
          {`Matched ${counts.matched} · No match ${counts["no-match"]} · Not evaluated ${counts["not-evaluated"]}`}
        </Typography>
      )}

      <Box
        sx={{
          display: "flex",
          flexDirection: { xs: "column", md: "row" },
          alignItems: "stretch",
          gap: 2,
          minWidth: 0,
          flex: 1,
          minHeight: 0,
        }}
      >
      {scan ? (
        <Stack spacing={1.5} sx={{ flex: 1, minWidth: 0, minHeight: 0, overflow: "hidden" }}>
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
            <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
              {shown.length > MAX_TRIAGE_CHARTS && (
                <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1 }}>
                  Showing the first {MAX_TRIAGE_CHARTS} of {shown.length.toLocaleString()} files.
                </Typography>
              )}
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                  gap: 1.5,
                }}
              >
                {shown.slice(0, MAX_TRIAGE_CHARTS).map((file) => (
                  <TriageMiniChart
                    key={fileKey(file)}
                    file={file}
                    busy={openingKey === file.filePath}
                    onOpen={() => void openFile(file)}
                    onRemove={restoredFromLastScan ? () => removeRestoredFile(file.filePath) : undefined}
                  />
                ))}
              </Box>
            </Box>
          )}
        </Stack>
      ) : (
        <Box sx={{ flex: 1 }} />
      )}
      {rulesPinned && (
        <Box
          role="complementary"
          aria-label="Pinned triage rules"
          sx={{
            width: { xs: "100%", md: 420 },
            flexShrink: 0,
            p: 2,
            border: 1,
            borderColor: "divider",
            borderRadius: 1,
            display: "flex",
            flexDirection: "column",
            maxHeight: { xs: "70vh", md: "none" },
            minHeight: 0,
            overflow: "hidden",
          }}
        >
          {rulesPanelContent}
        </Box>
      )}
      </Box>
    </Stack>
  );
}

const RULES_PINNED_KEY = "metricbreak-triage-rules-pinned";

function loadRulesPinned(): boolean {
  try {
    return localStorage.getItem(RULES_PINNED_KEY) === "true";
  } catch {
    return false;
  }
}

function saveRulesPinned(value: boolean) {
  try {
    localStorage.setItem(RULES_PINNED_KEY, String(value));
  } catch {
    // Storage may be unavailable.
  }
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

const sessionUploads = new Map<string, File>();

export function clearTriageSessionUploads() {
  sessionUploads.clear();
}

function uploadsFromSession(): Record<string, File> {
  return Object.fromEntries(sessionUploads);
}

function storeSessionUploads(files: Record<string, File>) {
  sessionUploads.clear();
  for (const [path, file] of Object.entries(files)) {
    sessionUploads.set(path, file);
  }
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

