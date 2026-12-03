import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  CircularProgress,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import FolderOpenIcon from "@mui/icons-material/FolderOpen";
import UploadFileIcon from "@mui/icons-material/UploadFile";

import { ApiError } from "../../shared/api/httpClient";
import { triageApi, type TriageFile, type TriageScan } from "./triageApi";
import { rankBestNext } from "./triageBestNext";
import { TriageFileCard } from "./TriageFileCard";
import { TriageResultToolbar } from "./TriageResultToolbar";
import { TriageRulesEditor } from "./TriageRulesEditor";
import { loadTriageReviews, saveTriageReviews } from "./triageReviewStorage";
import {
  loadTriageSessionState,
  saveTriageSessionState,
  type TriageScanReference,
} from "./triageSessionStorage";
import { rulesFromDrafts, type TriageRuleDraft } from "./triageRules";
import { recordingApi } from "../recordings/recordingApi";
import type { CreateSessionResponse } from "../recordings/recordingTypes";
import {
  defaultTriageFilters,
  emptyReview,
  fileKey,
  visibleFiles,
  type TriageFilters,
  type TriageReview,
  type TriageSort,
} from "./triageReview";

interface TriageCatalogPanelProps {
  onOpened: (response: CreateSessionResponse, initialSequence: number | null) => void;
}

function logTriageEvent(event: string, details?: Record<string, unknown>) {
  if (details) {
    console.info("[triage]", event, details);
    return;
  }
  console.info("[triage]", event);
}

export function TriageCatalogPanel({ onOpened }: TriageCatalogPanelProps) {
  const restoredSession = loadTriageSessionState();
  const [folderPath, setFolderPath] = useState(restoredSession?.folderPath ?? "");
  const [scan, setScan] = useState<TriageScan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [rules, setRules] = useState<TriageRuleDraft[]>(restoredSession?.rules ?? []);
  const [reviews, setReviews] = useState<Record<string, TriageReview>>({});
  const [filters, setFilters] = useState<TriageFilters>(restoredSession?.filters ?? defaultTriageFilters);
  const [sort, setSort] = useState<TriageSort>(restoredSession?.sort ?? "priority");
  const [lastScan, setLastScan] = useState<TriageScanReference | null>(restoredSession?.lastScan ?? null);
  const [uploadedFiles, setUploadedFiles] = useState<Record<string, File>>({});
  const [staleByPath, setStaleByPath] = useState<Record<string, { isStale: boolean; reason: string | null }>>({});
  const [staleCheckBusy, setStaleCheckBusy] = useState(false);
  const [restoredFromLastScan, setRestoredFromLastScan] = useState(false);
  const [autoAdvanceEnabled, setAutoAdvanceEnabled] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const directoryInputRef = useRef<HTMLInputElement>(null);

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
    });
  }, [folderPath, rules, filters, sort, lastScan]);

  async function scanFolder() {
    if (!folderPath.trim()) {
      setError("Enter a folder on the machine running the API.");
      return;
    }

    const parsed = rulesFromDrafts(rules);
    if ("error" in parsed) {
      setError(parsed.error);
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    logTriageEvent("scan_folder_started", { folderPath: folderPath.trim() });
    try {
      rememberScan(await triageApi.scanFolder(folderPath.trim(), parsed.rules));
      setUploadedFiles({});
      logTriageEvent("scan_folder_succeeded", { folderPath: folderPath.trim() });
    } catch (err) {
      logTriageEvent("scan_folder_failed", {
        folderPath: folderPath.trim(),
        message: err instanceof Error ? err.message : "Unable to scan that folder.",
      });
      setError(err instanceof Error ? err.message : "Unable to scan that folder.");
    } finally {
      setBusy(false);
    }
  }

  async function scanSelected(list: FileList | null, fromDirectory: boolean) {
    const selected = list ? Array.from(list) : [];
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (directoryInputRef.current) directoryInputRef.current.value = "";

    const csv = selected.filter((file) => file.name.toLowerCase().endsWith(".csv"));
    const skipped = selected.length - csv.length;
    if (csv.length === 0) {
      setError(fromDirectory
        ? "That folder has no CSV files."
        : "Choose at least one CSV file.");
      return;
    }

    const parsed = rulesFromDrafts(rules);
    if ("error" in parsed) {
      setError(parsed.error);
      return;
    }

    const body = new FormData();
    for (const file of csv) {
      const relative = file.webkitRelativePath || file.name;
      body.append("files", file, relative);
    }
    if (parsed.rules.length > 0) {
      body.append("rules", JSON.stringify(parsed.rules));
    }

    setBusy(true);
    setError(null);
    setNotice(skipped > 0
      ? `Skipped ${skipped} file${skipped === 1 ? "" : "s"} that ${skipped === 1 ? "is" : "are"} not CSV.`
      : null);
    logTriageEvent("scan_files_started", { selectedCount: selected.length, csvCount: csv.length, skippedCount: skipped });
    try {
      rememberScan(await triageApi.scanFiles(body));
      const byDisplayPath: Record<string, File> = {};
      for (const file of csv) {
        const key = normalizeDisplayPath(file.webkitRelativePath || file.name);
        byDisplayPath[key] = file;
      }
      setUploadedFiles(byDisplayPath);
      logTriageEvent("scan_files_succeeded", { csvCount: csv.length, skippedCount: skipped });
    } catch (err) {
      logTriageEvent("scan_files_failed", {
        csvCount: csv.length,
        message: err instanceof Error ? err.message : "Unable to scan those files.",
      });
      setError(err instanceof Error ? err.message : "Unable to scan those files.");
    } finally {
      setBusy(false);
    }
  }

  function rememberScan(next: TriageScan, options?: { restored?: boolean }) {
    setScan(next);
    setRestoredFromLastScan(options?.restored === true);
    setLastScan({
      manifestId: next.manifestId,
      scannedAtUtc: next.scannedAtUtc,
      rulesVersion: next.rulesVersion,
      parserVersion: next.parserVersion,
      folderPath: next.folderPath,
    });
    setStaleByPath({});
    const restored = loadTriageReviews(next);
    saveTriageReviews(next, restored);
    setReviews(restored);

    if (next.manifestId) {
      void refreshStale(next.manifestId);
    }
  }

  async function refreshStale(manifestId: string) {
    setStaleCheckBusy(true);
    logTriageEvent("stale_check_started", { manifestId });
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
      const staleCount = report.files.filter((file) => file.isStale).length;
      logTriageEvent("stale_check_succeeded", { manifestId, fileCount: report.files.length, staleCount });
    } catch (err) {
      logTriageEvent("stale_check_failed", {
        manifestId,
        message: err instanceof Error ? err.message : "Stale check unavailable.",
      });
      setNotice(err instanceof Error
        ? `Stale check unavailable: ${err.message}`
        : "Stale check unavailable.");
    } finally {
      setStaleCheckBusy(false);
    }
  }

  function updateReview(key: string, review: TriageReview) {
    setReviews((current) => {
      const next = { ...current, [key]: review };
      if (scan) {
        saveTriageReviews(scan, next);
      }
      return next;
    });
  }

  async function openFile(
    file: { filePath: string; firstRuleSampleSequence: number | null; sizeInBytes: number; lastWriteTimeUtc: string | null; },
    options?: { allowStale?: boolean },
  ): Promise<boolean> {
    setOpeningKey(file.filePath);
    setError(null);
    logTriageEvent("open_attempted", {
      filePath: file.filePath,
      fromFolderScan: Boolean(scan?.folderPath),
      allowStale: options?.allowStale === true,
    });
    try {
      if (scan?.folderPath) {
        const isStale = staleByPath[file.filePath]?.isStale === true;
        if (isStale && !options?.allowStale) {
          logTriageEvent("open_blocked_stale", { filePath: file.filePath });
          setError("This file is marked stale. Use 'Open anyway' or rescan first.");
          return false;
        }

        const opened = await triageApi.openFile(
          file.filePath,
          file.firstRuleSampleSequence,
          file.sizeInBytes,
          file.lastWriteTimeUtc,
        );
        logTriageEvent("open_succeeded", { filePath: file.filePath, firstRuleSampleSequence: file.firstRuleSampleSequence });
        onOpened(opened, file.firstRuleSampleSequence);
        return true;
      }

      const uploaded = uploadedFiles[file.filePath];
      if (!uploaded) {
        logTriageEvent("open_failed_missing_upload", { filePath: file.filePath });
        setError("This scanned file is no longer available locally. Scan again before opening.");
        return false;
      }

      const opened = await recordingApi.importCsv(uploaded);
      logTriageEvent("open_succeeded", { filePath: file.filePath, firstRuleSampleSequence: file.firstRuleSampleSequence });
      onOpened(opened, file.firstRuleSampleSequence);
      return true;
    } catch (err) {
      logTriageEvent("open_failed", {
        filePath: file.filePath,
        message: err instanceof Error ? err.message : "Unable to open recording.",
      });
      if (err instanceof ApiError && (err.code === "FileNotFound" || err.code === "FileChanged")) {
        setError(`${err.message}`);
        return false;
      }
      setError(err instanceof Error ? err.message : "Unable to open recording.");
      return false;
    } finally {
      setOpeningKey(null);
    }
  }

  const filesWithStale: TriageFile[] =
    scan?.files.map((file) => ({
      ...file,
      isStale: staleByPath[file.filePath]?.isStale,
      staleReason: staleByPath[file.filePath]?.reason ?? null,
    })) ?? [];

  const scannedCount = scan?.files.filter((file) => file.status === "Scanned").length ?? 0;
  const failedCount = scan?.files.filter((file) => file.status === "Failed").length ?? 0;
  const shown = scan ? visibleFiles(filesWithStale, reviews, filters, sort) : [];

  const openBestNext = useCallback(async () => {
    const ranked = rankBestNext(shown, reviews);
    if (ranked.length === 0) {
      logTriageEvent("open_best_next_skipped", { reason: "no_visible_files" });
      return;
    }

    logTriageEvent("open_best_next_started", {
      filePath: ranked[0].filePath,
      visibleCount: shown.length,
      autoAdvanceEnabled,
    });
    const opened = await openFile(ranked[0]);
    if (!opened || !autoAdvanceEnabled || ranked.length < 2) {
      return;
    }

    logTriageEvent("auto_advance_started", {
      currentFilePath: ranked[0].filePath,
      nextFilePath: ranked[1].filePath,
    });
    await openFile(ranked[1]);
  }, [autoAdvanceEnabled, shown, reviews]);

  useEffect(() => {
    function isTextEntryActive(element: Element | null): boolean {
      if (!element) return false;
      if (element instanceof HTMLTextAreaElement) return true;
      if (element instanceof HTMLSelectElement) return true;
      if (element instanceof HTMLInputElement) {
        const type = element.type.toLowerCase();
        return type === "text"
          || type === "search"
          || type === "email"
          || type === "password"
          || type === "url"
          || type === "tel"
          || type === "number";
      }
      if (element.getAttribute("role") === "textbox") return true;
      return element instanceof HTMLElement && element.isContentEditable;
    }

    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey && event.key === "Enter")) {
        return;
      }

      if (isTextEntryActive(document.activeElement)) {
        return;
      }

      event.preventDefault();
      logTriageEvent("shortcut_open_best_next", { key: "Ctrl+Enter" });
      void openBestNext();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openBestNext]);

  return (
    <Stack spacing={2} sx={{ maxWidth: 880, p: 2 }}>
      <Typography variant="h6">Triage</Typography>
      <Typography variant="body2" color="text.secondary">
        Catalog CSV files and scan their metadata. Replay still opens one recording at a time.
        A folder path is read on the API host. Choosing files uploads them from this computer.
        Subfolders of an API-host folder are not included. Rules use the same comparisons as breakpoints.
        Status, priority, and notes apply to the files in this session and are not saved yet.
      </Typography>

      <TriageRulesEditor rules={rules} disabled={busy} onChange={setRules} />

      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { sm: "flex-start" } }}>
        <TextField
          label="Folder on the API host"
          placeholder="C:\Telemetry\Recordings"
          value={folderPath}
          onChange={(event) => setFolderPath(event.target.value)}
          disabled={busy}
          fullWidth
          size="small"
        />
        <Button
          variant="contained"
          startIcon={<FolderOpenIcon />}
          onClick={() => void scanFolder()}
          disabled={busy}
          sx={{ flexShrink: 0 }}
        >
          Scan folder
        </Button>
      </Stack>

      <Stack direction="row" spacing={1}>
        <Button
          variant="outlined"
          startIcon={<UploadFileIcon />}
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
        >
          Choose CSV files
        </Button>
        <Button
          variant="outlined"
          startIcon={<FolderOpenIcon />}
          disabled={busy}
          onClick={() => directoryInputRef.current?.click()}
        >
          Choose folder
        </Button>
        {busy && <CircularProgress size={22} sx={{ alignSelf: "center" }} />}
      </Stack>

      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        multiple
        hidden
        onChange={(event) => void scanSelected(event.target.files, false)}
      />
      <input
        ref={directoryInputRef}
        type="file"
        multiple
        hidden
        {...{ webkitdirectory: "", directory: "" }}
        onChange={(event) => void scanSelected(event.target.files, true)}
      />

      {error && <Alert severity="error">{error}</Alert>}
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

      {scan && (
        <Stack spacing={1.5}>
          <Typography variant="body2" color="text.secondary">
            {`${scan.files.length.toLocaleString()} ${scan.files.length === 1 ? "file" : "files"} · ${scannedCount.toLocaleString()} scanned · ${failedCount.toLocaleString()} failed · ${shown.length.toLocaleString()} shown${scan.folderPath ? ` · ${scan.folderPath}` : ""}`}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {`Scan ${new Date(scan.scannedAtUtc).toLocaleString()} · manifest ${shortToken(scan.manifestId)} · rules ${shortToken(scan.rulesVersion)} · parser ${scan.parserVersion ?? "unknown"}${staleCheckBusy ? " · checking staleness…" : ""}`}
          </Typography>
          {scan.files.length > 0 && (
            <TriageResultToolbar
              files={shown}
              filters={filters}
              sort={sort}
              onFilters={setFilters}
              onSort={setSort}
              onOpenBestNext={() => void openBestNext()}
              openBestNextDisabled={openingKey !== null}
              autoAdvanceEnabled={autoAdvanceEnabled}
              onAutoAdvanceEnabledChange={setAutoAdvanceEnabled}
            />
          )}
          {scan.truncated && (
            <Alert severity="warning">
              {scan.omittedFileCount.toLocaleString()} more CSV file{scan.omittedFileCount === 1 ? "" : "s"} were left out of this scan.
            </Alert>
          )}
          {scan.files.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              No CSV files were found.
            </Typography>
          ) : shown.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              No files match these filters.
            </Typography>
          ) : (
            shown.map((file) => {
              const key = fileKey(file);
              return (
                <TriageFileCard
                  key={key}
                  file={file}
                  review={reviews[key] ?? emptyReview()}
                  onReview={(review) => updateReview(key, review)}
                  onOpen={() => void openFile(file)}
                  onOpenAnyway={() => void openFile(file, { allowStale: true })}
                  openBusy={openingKey === file.filePath}
                />
              );
            })
          )}
        </Stack>
      )}
    </Stack>
  );
}

function normalizeDisplayPath(path: string): string {
  const normalized = path.replaceAll("\\", "/").trim().replace(/^\/+/, "");
  return normalized.length === 0 ? "recording.csv" : normalized;
}

function shortToken(value: string | null): string {
  if (!value) return "n/a";
  return value.length <= 12 ? value : `${value.slice(0, 12)}…`;
}

