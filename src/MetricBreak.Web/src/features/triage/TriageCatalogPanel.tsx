import { useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import FolderOpenIcon from "@mui/icons-material/FolderOpen";
import UploadFileIcon from "@mui/icons-material/UploadFile";

import { triageApi, type TriageFile, type TriageRuleResult, type TriageScan } from "./triageApi";
import { TriageRulesEditor } from "./TriageRulesEditor";
import { rulesFromDrafts, type TriageRuleDraft } from "./triageRules";

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function formatNanoseconds(nanoseconds: number | null): string {
  if (nanoseconds === null) return "unknown";
  const abs = Math.abs(nanoseconds);
  if (abs % 1_000_000_000 === 0) return `${nanoseconds / 1_000_000_000} s`;
  if (abs >= 1_000_000_000) return `${(nanoseconds / 1_000_000_000).toFixed(3)} s`;
  if (abs >= 1_000_000) return `${(nanoseconds / 1_000_000).toFixed(3)} ms`;
  return `${nanoseconds} ns`;
}

function channelText(file: TriageFile): string {
  if (file.channels.length === 0) return "No channels";
  return file.channels
    .map((channel) => {
      const missing = channel.missingCount > 0 ? `, ${channel.missingCount} missing` : "";
      const unit = channel.unit ? `, ${channel.unit}` : "";
      return `${channel.name} (${channel.valueType}${unit}${missing})`;
    })
    .join(" · ");
}

function qualityText(file: TriageFile): string {
  const quality = file.timestampQuality;
  if (!quality) return "Timestamp quality unavailable";
  const cadence = quality.cadenceSource
    ? `${quality.cadenceSource} cadence ${formatNanoseconds(quality.cadenceNanoseconds)}`
    : "No confirmed cadence";
  const gaps = `${quality.gapCount} gap${quality.gapCount === 1 ? "" : "s"}`;
  const duplicates = `${quality.duplicateGroupCount} duplicate timestamp group${quality.duplicateGroupCount === 1 ? "" : "s"}`;
  const missingTimes = quality.missingTimestampCount === null
    ? ""
    : ` · ${quality.missingTimestampCount} missing timestamps`;
  return `${cadence} · ${gaps} · ${duplicates}${missingTimes}`;
}

function ruleStatusText(result: TriageRuleResult): string {
  if (result.status === "Matched") {
    if (result.firstTimestamp) {
      const matches = `${result.matchCount.toLocaleString()} match${result.matchCount === 1 ? "" : "es"}`;
      return `${matches}, first at ${result.firstTimestamp}`;
    }
    return "matched";
  }
  if (result.status === "NotApplicable") {
    return result.detail ?? "does not apply";
  }
  return result.detail ? `no match · ${result.detail}` : "no match";
}

function rangeText(file: TriageFile): string {
  if (!file.timestampStart || !file.timestampEnd) return "No timestamp range";
  if (file.timestampStart === file.timestampEnd) return file.timestampStart;
  return `${file.timestampStart} – ${file.timestampEnd}`;
}

export function TriageCatalogPanel() {
  const [folderPath, setFolderPath] = useState("");
  const [scan, setScan] = useState<TriageScan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rules, setRules] = useState<TriageRuleDraft[]>([]);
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
      setScan(await triageApi.scanFolder(folderPath.trim(), parsed.rules));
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
      setScan(await triageApi.scanFiles(body));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to scan those files.");
    } finally {
      setBusy(false);
    }
  }

  const scannedCount = scan?.files.filter((file) => file.status === "Scanned").length ?? 0;
  const failedCount = scan?.files.filter((file) => file.status === "Failed").length ?? 0;

  return (
    <Stack spacing={2} sx={{ maxWidth: 880, p: 2 }}>
      <Typography variant="h6">Triage</Typography>
      <Typography variant="body2" color="text.secondary">
        Catalog CSV files and scan their metadata. Replay still opens one recording at a time.
        A folder path is read on the API host. Choosing files uploads them from this computer.
        Subfolders of an API-host folder are not included. Rules use the same comparisons as breakpoints.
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
            {`${scan.files.length.toLocaleString()} ${scan.files.length === 1 ? "file" : "files"} · ${scannedCount.toLocaleString()} scanned · ${failedCount.toLocaleString()} failed${scan.folderPath ? ` · ${scan.folderPath}` : ""}`}
          </Typography>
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
            scan.files.map((file) => (
              <Box
                key={`${file.filePath}:${file.fileName}`}
                sx={{
                  border: 1,
                  borderColor: "divider",
                  borderRadius: 1,
                  p: 1.5,
                }}
              >
                <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 0.5 }}>
                  <Typography variant="subtitle2" sx={{ flex: 1, minWidth: 0, wordBreak: "break-all" }}>
                    {file.fileName}
                  </Typography>
                  <Chip
                    size="small"
                    label={file.status}
                    color={file.status === "Failed" ? "error" : "default"}
                  />
                </Stack>
                <Typography variant="caption" color="text.secondary" sx={{ display: "block", wordBreak: "break-all" }}>
                  {file.filePath}
                </Typography>
                <Typography variant="body2" sx={{ mt: 1 }}>
                  {[
                    formatBytes(file.sizeInBytes),
                    file.sampleCount !== null ? `${file.sampleCount.toLocaleString()} samples` : null,
                    file.lastWriteTimeUtc ? `modified ${new Date(file.lastWriteTimeUtc).toLocaleString()}` : null,
                  ].filter((part) => part !== null).join(" · ")}
                </Typography>
                {file.matchedRuleCount !== null && (
                  <Typography variant="body2" sx={{ mt: 0.5 }}>
                    {`${file.matchedRuleCount.toLocaleString()} of ${(file.ruleResults ?? []).length.toLocaleString()} ${(file.ruleResults ?? []).length === 1 ? "rule" : "rules"} matched${file.firstRuleTimestamp ? ` · first at ${file.firstRuleTimestamp}` : ""}`}
                  </Typography>
                )}
                {(file.ruleResults ?? []).map((result) => (
                  <Typography
                    key={`${file.filePath}:${result.ruleIndex}`}
                    variant="body2"
                    color={result.status === "Matched" ? "text.primary" : "text.secondary"}
                  >
                    {`${result.summary} · ${ruleStatusText(result)}`}
                  </Typography>
                ))}
                {file.status === "Failed" ? (
                  <Typography variant="body2" color="error" sx={{ mt: 0.5 }}>
                    {file.error}
                  </Typography>
                ) : (
                  <Stack spacing={0.5} sx={{ mt: 0.5 }}>
                    <Typography variant="body2">{rangeText(file)}</Typography>
                    <Typography variant="body2">{channelText(file)}</Typography>
                    <Typography variant="body2" color="text.secondary">{qualityText(file)}</Typography>
                    {file.missingData && file.missingData.missingValueCount > 0 && (
                      <Typography variant="body2" color="text.secondary">
                        {file.missingData.missingValueCount.toLocaleString()} missing value{file.missingData.missingValueCount === 1 ? "" : "s"} across {file.missingData.channelsWithMissingValues.toLocaleString()} channel{file.missingData.channelsWithMissingValues === 1 ? "" : "s"}
                      </Typography>
                    )}
                    {file.importIssues.length > 0 && (
                      <Typography variant="body2" color="text.secondary">
                        {file.importIssues[0]}
                        {file.importIssues.length > 1 ? ` (+${file.importIssues.length - 1} more)` : ""}
                      </Typography>
                    )}
                  </Stack>
                )}
              </Box>
            ))
          )}
        </Stack>
      )}
    </Stack>
  );
}
