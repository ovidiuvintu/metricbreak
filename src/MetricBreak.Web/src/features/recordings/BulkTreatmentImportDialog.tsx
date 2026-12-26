import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { useEffect, useRef, useState } from "react";
import {
  Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControl, FormControlLabel, InputLabel, LinearProgress, MenuItem, Select,
  Stack, TextField, Typography,
} from "@mui/material";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import { ChannelMappingEditor } from "./ChannelMappingEditor";
import { effectiveChannelMappings, mappingValidationError, type CsvChannelMapping } from "./channelMappings";
import { csvMappingApi } from "./csvMappingApi";
import { recordingApi, TIMESTAMP_FORMATS, type TimestampPreview } from "./recordingApi";
import { recordingCatalogApi } from "./recordingCatalogApi";
import { releaseReplaySession } from "./sessionLifecycle";
import { useWellIdentity } from "./useWellIdentity";
import { identityConflict, identityReady, createTreatmentMetadata, updateTreatmentMetadata, type TreatmentMetadataDraft } from "./treatmentMetadata";
import {
  bulkIntakeLimitError, collectCsvFiles, headerSignature,
} from "./bulkTreatmentIntake";

type Phase = "pick" | "reading" | "confirm" | "importing" | "done";

export interface BulkImportResult {
  name: string;
  status: "imported" | "skipped" | "failed";
  detail: string;
}

interface Props {
  open: boolean;
  projectId: string;
  wellName?: string;
  onClose: () => void;
  onImported: () => void;
  onReviewWell?: () => void;
}

export function BulkTreatmentImportDialog({ open, projectId, wellName = "", onClose, onImported, onReviewWell }: Props) {
  const domainText = useDomainText();
  const identity = useWellIdentity(open, projectId);
  const expectedApi = identity?.identity?.apiUwi ?? null;
  const [phase, setPhase] = useState<Phase>("pick");
  const [files, setFiles] = useState<File[]>([]);
  const [representative, setRepresentative] = useState<File | null>(null);
  const [matchCount, setMatchCount] = useState(0);
  const [skippedPick, setSkippedPick] = useState<string[]>([]);
  const [preview, setPreview] = useState<TimestampPreview | null>(null);
  const [columnIndex, setColumnIndex] = useState<number | "">("");
  const [format, setFormat] = useState("");
  const [channelMappings, setChannelMappings] = useState<CsvChannelMapping[]>([]);
  const [saveMapping, setSaveMapping] = useState(false);
  const [mappingName, setMappingName] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState({ current: 0, total: 0, name: "" });
  const [results, setResults] = useState<BulkImportResult[]>([]);
  const [metadataRows, setMetadataRows] = useState<TreatmentMetadataDraft[]>([]);
  const cancelRef = useRef(false);
  const folderInput = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    cancelRef.current = false;
    setPhase("pick");
    setFiles([]);
    setRepresentative(null);
    setMatchCount(0);
    setSkippedPick([]);
    setPreview(null);
    setColumnIndex("");
    setFormat("");
    setChannelMappings([]);
    setSaveMapping(false);
    setMappingName("");
    setError("");
    setProgress({ current: 0, total: 0, name: "" });
    setResults([]);
    setMetadataRows([]);
  }, [open]);

  const mappingError = preview && columnIndex !== ""
    ? mappingValidationError(preview.columns, columnIndex, channelMappings) : "";

  async function chooseFiles(list: FileList | null) {
    if (!list) return;
    const collected = collectCsvFiles(list);
    const limit = bulkIntakeLimitError(collected.csvFiles.length);
    setSkippedPick(collected.skipped);
    if (limit) {
      setError(limit);
      setFiles([]);
      return;
    }
    setError("");
    setFiles(collected.csvFiles);
    setMetadataRows(collected.csvFiles.map(file => createTreatmentMetadata(file.webkitRelativePath || file.name, wellName)));
    setPhase("reading");
    try {
      const readable: { file: File; preview: TimestampPreview; signature: string }[] = [];
      for (let index = 0; index < collected.csvFiles.length; index++) {
        const file = collected.csvFiles[index];
        setProgress({ current: index + 1, total: collected.csvFiles.length, name: file.webkitRelativePath || file.name });
        try {
          const next = await recordingApi.previewTimestamp(file);
          readable.push({ file, preview: next, signature: headerSignature(next.columns) });
        } catch {
          // Unreadable files are reported during import instead of aborting the batch.
        }
      }
      if (readable.length === 0) throw new Error("None of the selected CSV files could be read.");
      const groups = new Map<string, typeof readable>();
      for (const item of readable) {
        const group = groups.get(item.signature) ?? [];
        group.push(item);
        groups.set(item.signature, group);
      }
      const majority = [...groups.values()].sort((left, right) => right.length - left.length
        || (left[0].file.webkitRelativePath || left[0].file.name)
          .localeCompare(right[0].file.webkitRelativePath || right[0].file.name, undefined, { numeric: true, sensitivity: "base" }))[0];
      const chosen = majority[0];
      setRepresentative(chosen.file);
      setMatchCount(majority.length);
      setPreview(chosen.preview);
      const saved = chosen.preview.savedMapping && !chosen.preview.savedMappingRejected ? chosen.preview.savedMapping : null;
      setColumnIndex(saved?.timestampColumnIndex ?? chosen.preview.appliedColumnIndex);
      setFormat(saved?.timestampFormat ?? chosen.preview.appliedFormat);
      setChannelMappings(saved?.channelMappings ? [...saved.channelMappings] : []);
      setMappingName(saved?.name ?? "");
      setPhase("confirm");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to read the selected CSV files.");
      setPhase("pick");
    }
  }

  async function refreshPreview(nextColumn: number, nextFormat: string) {
    if (!representative) return;
    setPhase("reading");
    try {
      const next = await recordingApi.previewTimestamp(representative, { columnIndex: nextColumn, format: nextFormat });
      setPreview(next);
      setColumnIndex(next.appliedColumnIndex);
      setFormat(next.appliedFormat);
      setPhase("confirm");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to preview timestamps.");
      setPhase("confirm");
    }
  }

  async function importAll() {
    if (!preview || columnIndex === "" || !format || mappingError) return;
    if (metadataRows.some(row => row.included && !row.treatmentName.trim())) {
      setError("Treatment name is required for every included file.");
      return;
    }
    if (metadataRows.some(row => row.included && (!identity?.identity || !identityReady(row, wellName, expectedApi)))) {
      setError("Confirm any well identity mismatch before importing.");
      return;
    }
    cancelRef.current = false;
    setPhase("importing");
    setError("");
    const confirmed = { columnIndex, format };
    const mappings = effectiveChannelMappings(channelMappings);
    const signature = headerSignature(preview.columns);
    const nextResults: BulkImportResult[] = [];
    let importedAny = false;
    for (let index = 0; index < files.length; index++) {
      if (cancelRef.current) break;
      const file = files[index];
      const name = file.webkitRelativePath || file.name;
      const metadata = metadataRows.find(row => row.fileName === name);
      setProgress({ current: index + 1, total: files.length, name });
      if (metadata && !metadata.included) {
        nextResults.push({ name, status: "skipped", detail: "Excluded from this import by review." });
        continue;
      }
      try {
        const filePreview = file === representative ? preview : await recordingApi.previewTimestamp(file);
        if (headerSignature(filePreview.columns) !== signature) {
          nextResults.push({ name, status: "skipped", detail: "Header does not match the confirmed mapping." });
          continue;
        }
        if (file !== representative)
          await recordingApi.previewTimestamp(file, confirmed);
        const created = mappings.length
          ? await recordingApi.importCsv(file, confirmed, undefined, mappings)
          : await recordingApi.importCsv(file, confirmed);
        try {
          if (metadata) {
            await recordingCatalogApi.registerTreatment(projectId, created.recordingId, {
              treatmentName: metadata.treatmentName.trim(),
              stageNumber: metadata.stageNumber.trim() || null,
              wellName: metadata.wellName.trim() || null,
              apiUwi: metadata.apiUwi.trim() || null,
              detectionSource: metadata.detectionSource,
              wellConflictConfirmed: metadata.wellConflictConfirmed,
            detectedWellName: metadata.detectedWellName || null, detectedApiUwi: metadata.detectedApiUwi || null,
            overrideReason: metadata.overrideReason.trim() || null,
            });
          } else {
            throw new Error("Treatment metadata is required.");
          }
          importedAny = true;
          nextResults.push({ name, status: "imported", detail: `${created.sampleCount.toLocaleString()} samples` });
        } catch (failure) {
          nextResults.push({
            name, status: "failed",
            detail: failure instanceof Error ? failure.message : "Imported, but the well archive could not be updated.",
          });
        } finally {
          await releaseReplaySession(created.sessionId);
        }
      } catch (failure) {
        nextResults.push({
          name, status: "failed",
          detail: failure instanceof Error ? failure.message : "Import failed.",
        });
      }
    }
    if (saveMapping && importedAny && preview) {
      try {
        await csvMappingApi.save({
          name: mappingName.trim() || "Bulk CSV mapping",
          columns: preview.columns.map(column => ({ name: column.name, unit: column.unit ?? null })),
          timestampColumnIndex: confirmed.columnIndex,
          timestampFormat: confirmed.format,
          channelMappings: mappings.length ? mappings : null,
        });
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "Treatments imported, but the CSV mapping could not be saved.");
      }
    }
    setResults(nextResults);
    setPhase("done");
    if (importedAny) onImported();
  }

  const importedCount = results.filter(result => result.status === "imported").length;
  const skippedCount = results.filter(result => result.status === "skipped").length;
  const failedCount = results.filter(result => result.status === "failed").length;

  return (
    <Dialog open={open} onClose={phase === "importing" ? undefined : onClose} fullWidth maxWidth="md"
      aria-labelledby="bulk-import-title">
      <DialogTitle id="bulk-import-title">{domainText("Import treatments")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            Select a folder or several CSV files, confirm the timestamp and channel mapping once, then archive matching files into this {domainText("project")}.
            Files with a different header are skipped. Calculated channels still use single-file import. At most 100 CSV files per batch.
          </Typography>
          {error && <Alert severity="error">{error}</Alert>}
          {phase === "pick" && (
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
              <Button component="label" variant="contained" startIcon={<UploadFileIcon />}>
                Select folder
                <input
                  ref={folderInput}
                  hidden
                  type="file"
                  multiple
                  aria-label="Select folder"
                  // Folder selection is Chromium/WebKit; multi-file remains available everywhere.
                  {...{ webkitdirectory: "", directory: "" }}
                  onChange={(event) => {
                    void chooseFiles(event.target.files);
                    event.target.value = "";
                  }}
                />
              </Button>
              <Button component="label" variant="outlined">
                Select CSV files
                <input
                  hidden
                  type="file"
                  accept=".csv,text/csv"
                  multiple
                  aria-label="Select CSV files"
                  onChange={(event) => {
                    void chooseFiles(event.target.files);
                    event.target.value = "";
                  }}
                />
              </Button>
            </Stack>
          )}
          {skippedPick.length > 0 && phase !== "pick" && (
            <Alert severity="info">{skippedPick.length} non-CSV {skippedPick.length === 1 ? "file was" : "files were"} ignored.</Alert>
          )}
          {phase === "reading" && (
            <>
              {progress.total > 0 && <Typography variant="body2">Reading {progress.current} of {progress.total}: {progress.name}</Typography>}
              <LinearProgress variant={progress.total ? "determinate" : "indeterminate"} value={progress.total ? 100 * progress.current / progress.total : 0} />
            </>
          )}
          {phase === "confirm" && preview && (
            <>
              <Typography variant="body2">{files.length} CSV {files.length === 1 ? "file" : "files"} selected. Confirm the mapping from {representative?.name}.</Typography>
              {matchCount < files.length && (
                <Alert severity="warning">{files.length - matchCount} {files.length - matchCount === 1 ? "file does" : "files do"} not share this header and will be skipped or fail during import.</Alert>
              )}
              {preview.savedMapping && (
                <Alert severity={preview.savedMappingRejected ? "warning" : "info"}>
                  {preview.savedMappingRejected
                    ? `Saved CSV mapping "${preview.savedMapping.name}" is incompatible with this file. Review the detected timestamp settings.`
                    : `Matching CSV mapping: ${preview.savedMapping.name}. Review it before importing.`}
                </Alert>
              )}
              {preview.mappingWarning && <Alert severity="warning">{preview.mappingWarning}</Alert>}
              {metadataRows.length > 0 && (
                <Stack spacing={1} sx={{ maxHeight: 280, overflowY: "auto", pr: 0.5 }}>
                  <Typography variant="subtitle2">Treatment metadata review</Typography>
                  {metadataRows.map(row => (
                    <Stack key={row.fileName} spacing={1} sx={{ border: 1, borderColor: "divider", borderRadius: 1, p: 1 }}>
                      <FormControlLabel
                        control={<Checkbox checked={row.included} onChange={(_, included) =>
                          setMetadataRows(updateTreatmentMetadata(metadataRows, row.fileName, { included }))} />}
                        label={row.fileName}
                      />
                      {row.included && (
                        <>
                          <TextField size="small" label="Treatment name" value={row.treatmentName}
                            onChange={event => setMetadataRows(updateTreatmentMetadata(metadataRows, row.fileName, { treatmentName: event.target.value }))} />
                          <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                            <TextField size="small" label="Stage number" value={row.stageNumber}
                              onChange={event => setMetadataRows(updateTreatmentMetadata(metadataRows, row.fileName, { stageNumber: event.target.value }))} />
                            <TextField size="small" label="API / UWI" value={row.apiUwi}
                              onChange={event => setMetadataRows(updateTreatmentMetadata(metadataRows, row.fileName, { apiUwi: event.target.value }))} />
                          </Stack>
                          <TextField size="small" label="Well name" value={row.wellName}
                            onChange={event => setMetadataRows(updateTreatmentMetadata(metadataRows, row.fileName, {
                              wellName: event.target.value,
                              wellConflictConfirmed: event.target.value === wellName,
                            }))} />
                          {identityConflict(row, wellName, expectedApi) && (
                            <Stack>
                            <Typography>Expected API/UWI: {expectedApi ?? "not configured"}</Typography>
                            <TextField label="Override reason" value={row.overrideReason} onChange={e => setMetadataRows(updateTreatmentMetadata(metadataRows, row.fileName, { overrideReason: e.target.value }))} />
                            <FormControlLabel
                              control={<Checkbox checked={row.wellConflictConfirmed} onChange={(_, confirmed) =>
                                setMetadataRows(updateTreatmentMetadata(metadataRows, row.fileName, { wellConflictConfirmed: confirmed }))} />}
                              label={`Confirm well mismatch: ${row.wellName} will be assigned to ${wellName || "this well"}`}
                            />
                            </Stack>
                          )}
                          <Typography variant="caption" color="text.secondary">{identity?.error ?? (!identity?.identity ? "Loading well identity…" : "")}</Typography>
                          <Typography variant="caption" color="text.secondary">Detected source: {row.detectionSource}</Typography>
                        </>
                      )}
                    </Stack>
                  ))}
                </Stack>
              )}
              {preview.note && <Alert severity="warning">{preview.note}</Alert>}
              {preview.preview.length > 0 && (
                <Stack spacing={0.25}>
                  <Typography variant="caption" color="text.secondary">Normalized timestamp preview</Typography>
                  {preview.preview.slice(0, 3).map(row => (
                    <Typography key={row.sampleIndex} variant="caption">{row.raw} → {row.normalized}</Typography>
                  ))}
                </Stack>
              )}
              <FormControl size="small" fullWidth>
                <InputLabel id="bulk-timestamp-column-label">Timestamp column</InputLabel>
                <Select
                  labelId="bulk-timestamp-column-label"
                  label="Timestamp column"
                  value={columnIndex}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    setColumnIndex(next);
                    setChannelMappings([]);
                    void refreshPreview(next, format);
                  }}
                >
                  {preview.columns.map(column => <MenuItem key={column.index} value={column.index}>{column.name}</MenuItem>)}
                </Select>
              </FormControl>
              <FormControl size="small" fullWidth>
                <InputLabel id="bulk-timestamp-format-label">Timestamp format</InputLabel>
                <Select
                  labelId="bulk-timestamp-format-label"
                  label="Timestamp format"
                  value={format}
                  onChange={(event) => {
                    setFormat(event.target.value);
                    if (columnIndex !== "") void refreshPreview(columnIndex, event.target.value);
                  }}
                >
                  {TIMESTAMP_FORMATS.map(item => <MenuItem key={item.value} value={item.value}>{item.label}</MenuItem>)}
                </Select>
              </FormControl>
              <ChannelMappingEditor
                columns={preview.columns.filter(column => column.index !== columnIndex)}
                mappings={channelMappings}
                onChange={setChannelMappings}
                error={mappingError}
              />
              <FormControlLabel
                control={<Checkbox checked={saveMapping} onChange={(_, checked) => setSaveMapping(checked)} />}
                label="Save CSV mapping for matching files"
              />
              {saveMapping && (
                <TextField size="small" label="Mapping name" value={mappingName}
                  onChange={(event) => setMappingName(event.target.value)}
                  slotProps={{ htmlInput: { maxLength: 100 } }} />
              )}
            </>
          )}
          {phase === "importing" && (
            <>
              <Typography variant="body2">Importing {progress.current} of {progress.total}: {progress.name}</Typography>
              <LinearProgress variant="determinate" value={progress.total ? 100 * progress.current / progress.total : 0} />
            </>
          )}
          {phase === "done" && (
            <>
              <Alert severity={failedCount ? "warning" : "success"}>
                {importedCount} imported · {skippedCount} skipped · {failedCount} failed
              </Alert>
              <Stack spacing={0.5} sx={{ maxHeight: 240, overflow: "auto" }}>
                {results.map(result => (
                  <Typography key={result.name} variant="caption">
                    {result.name}: {result.status} — {result.detail}
                  </Typography>
                ))}
              </Stack>
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        {phase === "importing" ? (
          <Button onClick={() => { cancelRef.current = true; }}>Cancel remaining</Button>
        ) : (
          <Button onClick={onClose}>{phase === "done" ? "Close" : "Cancel"}</Button>
        )}
        {phase === "confirm" && (
          <Button variant="contained" disabled={columnIndex === "" || !format || !!mappingError
            || metadataRows.some(row => row.included && (!row.treatmentName.trim() || (!identity?.identity || !identityReady(row, wellName, expectedApi))))}
            onClick={() => void importAll()}>
            Import {files.length} {files.length === 1 ? "file" : "files"}
          </Button>
        )}
        {phase === "done" && importedCount > 0 && onReviewWell && (
          <Button variant="contained" onClick={onReviewWell}>{domainText("Review in Well QA/QC")}</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
