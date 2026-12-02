import { useRef, useState } from "react";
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

import { triageApi, type TriageScan } from "./triageApi";
import { TriageFileCard } from "./TriageFileCard";
import { TriageResultToolbar } from "./TriageResultToolbar";
import { TriageRulesEditor } from "./TriageRulesEditor";
import { rulesFromDrafts, type TriageRuleDraft } from "./triageRules";
import {
  defaultTriageFilters,
  emptyReview,
  fileKey,
  visibleFiles,
  type TriageFilters,
  type TriageReview,
  type TriageSort,
} from "./triageReview";

export function TriageCatalogPanel() {
  const [folderPath, setFolderPath] = useState("");
  const [scan, setScan] = useState<TriageScan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rules, setRules] = useState<TriageRuleDraft[]>([]);
  const [reviews, setReviews] = useState<Record<string, TriageReview>>({});
  const [filters, setFilters] = useState<TriageFilters>(defaultTriageFilters);
  const [sort, setSort] = useState<TriageSort>("priority");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const directoryInputRef = useRef<HTMLInputElement>(null);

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
    try {
      rememberScan(await triageApi.scanFolder(folderPath.trim(), parsed.rules));
    } catch (err) {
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
    try {
      rememberScan(await triageApi.scanFiles(body));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to scan those files.");
    } finally {
      setBusy(false);
    }
  }

  function rememberScan(next: TriageScan) {
    setScan(next);
    setReviews((current) => {
      const kept: Record<string, TriageReview> = {};
      for (const file of next.files) {
        const key = fileKey(file);
        if (current[key]) kept[key] = current[key];
      }
      return kept;
    });
  }

  function updateReview(key: string, review: TriageReview) {
    setReviews((current) => ({ ...current, [key]: review }));
  }

  const scannedCount = scan?.files.filter((file) => file.status === "Scanned").length ?? 0;
  const failedCount = scan?.files.filter((file) => file.status === "Failed").length ?? 0;
  const shown = scan ? visibleFiles(scan.files, reviews, filters, sort) : [];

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

      {scan && (
        <Stack spacing={1.5}>
          <Typography variant="body2" color="text.secondary">
            {`${scan.files.length.toLocaleString()} ${scan.files.length === 1 ? "file" : "files"} · ${scannedCount.toLocaleString()} scanned · ${failedCount.toLocaleString()} failed · ${shown.length.toLocaleString()} shown${scan.folderPath ? ` · ${scan.folderPath}` : ""}`}
          </Typography>
          {scan.files.length > 0 && (
            <TriageResultToolbar
              files={scan.files}
              filters={filters}
              sort={sort}
              onFilters={setFilters}
              onSort={setSort}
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
                />
              );
            })
          )}
        </Stack>
      )}
    </Stack>
  );
}
