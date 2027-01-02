import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert, Box, Button, Checkbox, DialogActions, DialogContent, DialogTitle,
  FormControl, FormControlLabel, InputLabel, LinearProgress, MenuItem, Select,
  Stack, Tab, Tabs, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import { BulkNewWellDialog } from "./BulkNewWellDialog";
import { groupNewWells, type WellIdentity } from "./bulkWellCreation";
import { SeparateTimeColumnSelect } from "./SeparateTimeColumnSelect";
import { ChannelMappingEditor } from "./ChannelMappingEditor";
import { effectiveChannelMappings, mappingValidationError, type CsvChannelMapping } from "./channelMappings";
import { csvMappingApi } from "./csvMappingApi";
import { recordingApi, TIMESTAMP_FORMATS, makeTimestampMapping, type TimestampPreview } from "./recordingApi";
import { recordingCatalogApi, type WellAssignmentDestination } from "./recordingCatalogApi";
import type { WellMatchResult } from "./recordingTypes";
import { summarizeBulkImport, importedWellLabel, type BulkImportResult, type BulkImportSummary } from "./bulkImportCompletion";
import { releaseReplaySession } from "./sessionLifecycle";
import { createTreatmentMetadata } from "./treatmentMetadata";
import {
  bulkIntakeLimitError, collectCsvFiles, headerSignature,
} from "./bulkTreatmentIntake";

type Phase = "pick" | "reading" | "confirm" | "importing" | "done";
type ReviewTab = "destinations" | "timestamp" | "channels";

// The destination table can own scrolling only when there is room for the
// fixed summary and labels. Small viewports (or extra notices) use one
// scrollable review pane instead, never a second nested scroll container.
const roomyReview = "@media (min-height: 700px) and (min-width: 900px)";

export type { BulkImportResult } from "./bulkImportCompletion";

interface ReviewRow {
  name: string;
  included: boolean;
  readable: boolean;
  headerMatches: boolean;
  readError?: string;
  detectedName: string;
  detectedApi: string;
  match: WellMatchResult | null;
  destinations: WellAssignmentDestination[];
  destination: string; // Empty means no existing well.
  newWellKey?: string; // Explicitly confirmed, deferred creation.
  treatmentName: string;
  stageNumber: string;
}

function sourceValues(preview: TimestampPreview | undefined, field: string, fallback?: string | null): string {
  const values = [...new Set((preview?.metadata ?? [])
    .filter(value => value.source.toLowerCase() === "csvheader" && value.field.toLowerCase() === field.toLowerCase())
    .map(value => value.value.trim()).filter(Boolean))];
  return values.length ? values.join(" · ") : fallback || "—";
}

function eligibleDestinations(match: WellMatchResult | null, wells: WellAssignmentDestination[]) {
  const unique = wells.filter(well => wells.filter(other => other.projectId === well.projectId).length === 1);
  if (match?.status === "Unassigned") return unique;
  const suggested = match?.suggestedWell;
  return match?.status === "Matched" && suggested
    ? unique.filter(well => well.projectId === suggested.projectId && well.rootPath === suggested.rootPath)
    : [];
}

function matchLabel(row: ReviewRow): string {
  if (!row.readable) return "Unreadable";
  if (!row.headerMatches) return "Different header";
  switch (row.match?.status) {
    case "Matched": return "Matched";
    case "Unassigned": return "No CSV identity";
    case "NoMatch": return "No existing well";
    case "Ambiguous": return "Ambiguous";
    case "ReviewRequired": return "Review required";
    default: return "Identity unavailable";
  }
}

// No valid choice should look like a broken dropdown. Explain why the
// recording will stay unassigned without weakening identity validation.
function unavailableDestinationReason(row: ReviewRow, catalogUnavailable: boolean): string {
  if (catalogUnavailable) return "Well catalog unavailable. Retry after checking well storage.";
  switch (row.match?.status) {
    case "Matched": return "Matching well could not be verified. Check for missing or duplicate wells, then reopen import.";
    case "Unassigned": return "No unique existing wells available. Create a well first or import unassigned.";
    case "NoMatch": return "No matching well. Import unassigned, then use Assign to well to create a well from the detected identity.";
    case "Ambiguous": return "Resolve duplicate well identities before assigning.";
    case "ReviewRequired": return "Review the CSV well name and API/UWI against the well identity before assigning.";
    default: return "Well identity could not be verified. Review the CSV and well storage before assigning.";
  }
}

function destinationLabel(well: WellIdentity): string {
  return well.apiUwi ? `${well.wellName} · ${well.apiUwi}` : well.wellName;
}

interface Props {
  open: boolean;
  projectId: string | null;
  wellName?: string;
  onClose: () => void;
  onImported: (summary: BulkImportSummary) => void;
  onReviewWell?: () => void;
  onOpenWell?: (well: WellAssignmentDestination) => Promise<boolean>;
  onViewWells?: () => void;
}

export function BulkTreatmentImportDialog({ open, projectId, wellName = "", onClose, onImported, onReviewWell, onOpenWell, onViewWells }: Props) {
  const domainText = useDomainText();
  const [phase, setPhase] = useState<Phase>("pick");
  const [reviewTab, setReviewTab] = useState<ReviewTab>("destinations");
  const contentRef = useRef<HTMLDivElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [representative, setRepresentative] = useState<File | null>(null);
  const [matchCount, setMatchCount] = useState(0);
  const [skippedPick, setSkippedPick] = useState<string[]>([]);
  const [preview, setPreview] = useState<TimestampPreview | null>(null);
  const [columnIndex, setColumnIndex] = useState<number | "">("");
  const [timeColumnIndex, setTimeColumnIndex] = useState<number | "">("");
  const [format, setFormat] = useState("");
  const [channelMappings, setChannelMappings] = useState<CsvChannelMapping[]>([]);
  const [saveMapping, setSaveMapping] = useState(false);
  const [mappingName, setMappingName] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState({ current: 0, total: 0, name: "" });
  const [results, setResults] = useState<BulkImportResult[]>([]);
  const [reviewRows, setReviewRows] = useState<ReviewRow[]>([]);
  const [catalogWarning, setCatalogWarning] = useState("");
  const [catalogWells, setCatalogWells] = useState<WellAssignmentDestination[]>([]);
  const [newWellPlans, setNewWellPlans] = useState<Record<string, WellIdentity>>({});
  const [reviewNewWellKey, setReviewNewWellKey] = useState<string | null>(null);
  const [createdWellCount, setCreatedWellCount] = useState(0);
  const [openingWellId, setOpeningWellId] = useState<string | null>(null);
  const [openWellError, setOpenWellError] = useState("");
  const requestRef = useRef(0);
  const updateRow = (index: number, values: Partial<ReviewRow>) =>
    setReviewRows(rows => rows.map((row, rowIndex) => rowIndex === index ? { ...row, ...values } : row));
  const cancelRef = useRef(false);
  const folderInput = useRef<HTMLInputElement | null>(null);

  // Invalidate the latest asynchronous request when the dialog closes.
  // These refs hold request state, not a DOM node to capture at effect setup.
  const invalidatePendingRequests = useCallback(() => {
    ++requestRef.current;
    cancelRef.current = true;
  }, []);

  useEffect(() => {
    if (!open) return;
    ++requestRef.current;
    cancelRef.current = false;
    setPhase("pick");
    setReviewTab("destinations");
    setFiles([]);
    setRepresentative(null);
    setMatchCount(0);
    setSkippedPick([]);
    setPreview(null);
    setColumnIndex("");
    setTimeColumnIndex("");
    setFormat("");
    setChannelMappings([]);
    setSaveMapping(false);
    setMappingName("");
    setError("");
    setProgress({ current: 0, total: 0, name: "" });
    setResults([]);
    setReviewRows([]);
    setCatalogWarning("");
    setCatalogWells([]);
    setNewWellPlans({});
    setReviewNewWellKey(null);
    setCreatedWellCount(0);
    setOpeningWellId(null);
    setOpenWellError("");
    return invalidatePendingRequests;
  }, [open, invalidatePendingRequests]);

  const importable = reviewRows.filter(row => row.included && row.readable && row.headerMatches);
  const newWellGroups = catalogWarning ? [] : groupNewWells(reviewRows.map(row =>
    row.readable && row.headerMatches ? row.match : null));
  const newWellByRow = new Map(newWellGroups.flatMap(group =>
    group.rowIndexes.map(index => [index, group] as const)));
  const reviewNewWell = newWellGroups.find(group => group.key === reviewNewWellKey && !group.conflicting);
  const selectedNewWellKeys = new Set(importable.flatMap(row => row.newWellKey ? [row.newWellKey] : []));
  const invalidLabels = importable.some(row =>
    (!!row.destination && (!row.treatmentName.trim() || !row.destinations.some(well => well.projectId === row.destination))) ||
    (!!row.newWellKey && (!row.treatmentName.trim() || !newWellPlans[row.newWellKey] || !!row.destination)));

  function confirmNewWell(key: string, identity: WellIdentity) {
    const group = newWellGroups.find(item => item.key === key && !item.conflicting);
    if (!group) return;
    setNewWellPlans(plans => ({ ...plans, [key]: identity }));
    setReviewRows(rows => rows.map((row, index) =>
      row.included && group.rowIndexes.includes(index) ? { ...row, newWellKey: key } : row));
    setReviewNewWellKey(null);
  }

  function undoNewWell(key: string) {
    setNewWellPlans(plans => {
      const next = { ...plans };
      delete next[key];
      return next;
    });
    setReviewRows(rows => rows.map(row => row.newWellKey === key ? { ...row, newWellKey: undefined } : row));
  }

  const mappingError = preview && columnIndex !== ""
    ? mappingValidationError(preview.columns, columnIndex, channelMappings, timeColumnIndex) : "";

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
    setReviewTab("destinations");
    setFiles(collected.csvFiles);
    setReviewRows([]);
    setCatalogWarning("");
    setCatalogWells([]);
    setNewWellPlans({});
    setReviewNewWellKey(null);
    const request = ++requestRef.current;
    const current = () => request === requestRef.current;
    setPhase("reading");
    try {
      const readable: { file: File; index: number; preview: TimestampPreview; signature: string }[] = [];
      const readErrors = new Map<number, string>();
      for (let index = 0; index < collected.csvFiles.length; index++) {
        if (!current()) return;
        const file = collected.csvFiles[index];
        setProgress({ current: index + 1, total: collected.csvFiles.length, name: file.webkitRelativePath || file.name });
        try {
          const next = await recordingApi.previewTimestamp(file);
          if (!current()) return;
          readable.push({ file, index, preview: next, signature: headerSignature(next.columns) });
        } catch (failure) {
          if (!current()) return;
          readErrors.set(index, failure instanceof Error ? failure.message : "Unable to read CSV.");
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
      let wells: WellAssignmentDestination[] = [];
      try {
        wells = await recordingCatalogApi.listWellDestinations();
      } catch {
        if (!current()) return;
        setCatalogWarning("The local well catalog is unavailable. Matching files can still be imported without a well.");
      }
      if (!current()) return;
      setCatalogWells(wells);
      const byIndex = new Map(readable.map(item => [item.index, item]));
      setReviewRows(collected.csvFiles.map((file, index) => {
        const item = byIndex.get(index);
        const name = file.webkitRelativePath || file.name;
        const match = item?.preview.wellMatch ?? null;
        const headerMatches = item?.signature === chosen.signature;
        const destinations = headerMatches ? eligibleDestinations(match, wells) : [];
        // The filename may supply a treatment/stage label, never well identity.
        const labels = createTreatmentMetadata(file.name, "");
        return {
          name, included: true, readable: !!item, headerMatches,
          readError: readErrors.get(index),
          detectedName: sourceValues(item?.preview, "wellName", match?.detectedWellName),
          detectedApi: sourceValues(item?.preview, "apiUwi", match?.normalizedApiUwi),
          match, destinations,
          destination: match?.status === "Matched" && destinations.length === 1 ? destinations[0].projectId : "",
          treatmentName: labels.treatmentName || file.name, stageNumber: labels.stageNumber,
        };
      }));
      setRepresentative(chosen.file);
      setMatchCount(majority.length);
      setPreview(chosen.preview);
      const saved = chosen.preview.savedMapping && !chosen.preview.savedMappingRejected ? chosen.preview.savedMapping : null;
      setColumnIndex(saved?.timestampColumnIndex ?? chosen.preview.appliedColumnIndex);
      setTimeColumnIndex(saved?.timestampTimeColumnIndex ?? chosen.preview.appliedTimeColumnIndex ?? "");
      setFormat(saved?.timestampFormat ?? chosen.preview.appliedFormat);
      if (!saved && !chosen.preview.appliedFormat) setReviewTab("timestamp");
      setChannelMappings(saved?.channelMappings ? [...saved.channelMappings] : []);
      setMappingName(saved?.name ?? "");
      setPhase("confirm");
    } catch (failure) {
      if (!current()) return;
      setError(failure instanceof Error ? failure.message : "Unable to read the selected CSV files.");
      setPhase("pick");
    }
  }

  async function refreshPreview(nextColumn: number, nextFormat: string, nextTime: number | "") {
    if (!representative) return;
    const request = ++requestRef.current;
    setError("");
    setPhase("reading");
    try {
      const next = await recordingApi.previewTimestamp(representative, makeTimestampMapping(nextColumn, nextFormat, nextTime));
      if (request !== requestRef.current) return;
      setPreview(next);
      setColumnIndex(next.appliedColumnIndex);
      setTimeColumnIndex(next.appliedTimeColumnIndex ?? "");
      setFormat(next.appliedFormat);
      setPhase("confirm");
    } catch (failure) {
      if (request !== requestRef.current) return;
      setError(failure instanceof Error ? failure.message : "Unable to preview timestamps.");
      setPreview(previous => previous ? { ...previous, preview: [] } : previous);
      setPhase("confirm");
    }
  }

  async function importAll() {
    if (!preview || columnIndex === "" || !format || mappingError || invalidLabels || !importable.length) return;
    const request = ++requestRef.current;
    cancelRef.current = false;
    setPhase("importing");
    setError("");
    const confirmed = makeTimestampMapping(columnIndex, format, timeColumnIndex);
    const mappings = effectiveChannelMappings(channelMappings);
    const nextResults: BulkImportResult[] = [];
    // Cache the outcome of the first creation attempt per confirmed identity.
    // A lost response could mean creation committed: never automatically retry.
    const newWellOutcomes = new Map<string, { well: WellAssignmentDestination } | { error: string }>();
    setCreatedWellCount(0);
    let importedAny = false;
    for (let index = 0; index < files.length; index++) {
      if (request !== requestRef.current) return;
      const file = files[index];
      const row = reviewRows[index];
      const name = row.name;
      if (cancelRef.current) {
        nextResults.push({ name, status: "skipped", detail: "Cancelled before import." });
        continue;
      }
      setProgress({ current: index + 1, total: files.length, name });
      if (!row.included || !row.headerMatches || !row.readable) {
        nextResults.push({
          name, status: !row.included || row.readable ? "skipped" : "failed",
          detail: !row.included ? "Excluded from this import by review." :
            row.readable ? "Header does not match the confirmed mapping." : row.readError ?? "Unable to read CSV.",
        });
        continue;
      }
      try {
        if (file !== representative)
          await recordingApi.previewTimestamp(file, confirmed);
        if (request !== requestRef.current) return;
        if (cancelRef.current) {
          nextResults.push({ name, status: "skipped", detail: "Cancelled before import." });
          continue;
        }
        const created = mappings.length
          ? await recordingApi.importCsv(file, confirmed, undefined, mappings)
          : await recordingApi.importCsv(file, confirmed);
        importedAny = true; // Global recording is already durable, even if assignment fails.
        try {
          let destination = row.destinations.find(well => well.projectId === row.destination);
          if (row.newWellKey && request === requestRef.current) {
            const key = row.newWellKey;
            let outcome = newWellOutcomes.get(key);
            if (!outcome) {
              try {
                // This API validates the actual archived source, checks for
                // duplicate identities and creates a closed well. The review
                // alone never creates a well or changes the active well.
                const well = await recordingCatalogApi.createWellFromRecording(created.recordingId, {
                  ...newWellPlans[key], confirmed: true,
                });
                outcome = { well };
                if (request === requestRef.current) setCreatedWellCount(count => count + 1);
              } catch (failure) {
                outcome = { error: failure instanceof Error ? failure.message : "Unable to confirm new well." };
              }
              newWellOutcomes.set(key, outcome);
            }
            if ("error" in outcome) {
              nextResults.push({ name, status: "imported", destination: "unconfirmed",
                detail: `Recording saved; well creation not confirmed. Check Wells and Unassigned recordings before retrying. ${outcome.error}` });
              continue;
            }
            destination = outcome.well;
          }
          if (destination && request === requestRef.current) {
            // Server recomputes the match from saved source metadata and checks
            // membership, then archives the verified source to the chosen well.
            await recordingCatalogApi.assignUnassigned(created.recordingId, destination.projectId, {
              treatmentName: row.treatmentName.trim(),
              stageNumber: row.stageNumber.trim() || null,
              expectedWellName: destination.wellName,
              expectedApiUwi: destination.apiUwi,
            });
            nextResults.push({ name, status: "imported", destination: "well", well: destination,
              detail: `${created.sampleCount.toLocaleString()} samples · ${destinationLabel(destination)}` });
          } else {
            nextResults.push({ name, status: "imported", destination: "unassigned",
              detail: `${created.sampleCount.toLocaleString()} samples · Unassigned` });
          }
        } catch (failure) {
          nextResults.push({
            name, status: "imported", destination: "unconfirmed",
            detail: `Recording saved; assignment not confirmed. Check the catalogs before retrying. ${failure instanceof Error ? failure.message : ""}`.trim(),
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
    if (request !== requestRef.current) return;
    if (saveMapping && importedAny && preview) {
      try {
        await csvMappingApi.save({
          name: mappingName.trim() || "Bulk CSV mapping",
          columns: preview.columns.map(column => ({ name: column.name, unit: column.unit ?? null })),
          timestampColumnIndex: confirmed.columnIndex,
          timestampFormat: confirmed.format,
          ...(confirmed.timeColumnIndex !== undefined ? { timestampTimeColumnIndex: confirmed.timeColumnIndex } : {}),
          channelMappings: mappings.length ? mappings : null,
        });
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "Treatments imported, but the CSV mapping could not be saved.");
      }
    }
    if (request !== requestRef.current) return;
    setResults(nextResults);
    setPhase("done");
    if (importedAny) onImported(summarizeBulkImport(nextResults));
  }

  const mappedCount = effectiveChannelMappings(channelMappings).length;
  const completion = summarizeBulkImport(results);
  const { imported: importedCount, skipped: skippedCount, failed: failedCount,
    assigned: assignedCount, unassigned: unassignedCount, unconfirmed: unconfirmedCount, wells: importedWells } = completion;
  const importedIntoActiveWell = !!projectId && importedWells.some(group => group.well.projectId === projectId);
  const close = () => { ++requestRef.current; onClose(); };
  async function viewImportedWell(well: WellAssignmentDestination) {
    if (!onOpenWell || openingWellId) return;
    setOpeningWellId(well.projectId);
    setOpenWellError("");
    try {
      if (await onOpenWell(well)) close();
      else setOpenWellError("The well was not opened. Your imported treatments remain saved; you can open it later from Wells.");
    } catch (failure) {
      setOpenWellError(`Treatments remain imported, but the well could not be opened. ${failure instanceof Error ? failure.message : "Open the well from Wells and try again."}`);
    } finally {
      setOpeningWellId(null);
    }
  }
  const pinDestinationSummary = phase === "confirm" && reviewTab === "destinations" &&
    !error && !catalogWarning && skippedPick.length === 0 && matchCount === files.length &&
    !preview?.savedMapping && !preview?.mappingWarning && !preview?.note;

  return (
    <ModalDialog open={open} onClose={phase === "importing" || openingWellId ? undefined : close} fullWidth maxWidth="lg"
      aria-labelledby="bulk-import-title"
      slotProps={{ paper: { sx: { height: phase === "confirm" ? 760 : undefined, overflow: "hidden" } } }}>
      <DialogTitle id="bulk-import-title">{domainText("Import treatments")}</DialogTitle>
      {phase === "confirm" && preview && (
        <Box sx={{ flexShrink: 0, borderBottom: 1, borderColor: "divider", px: 2 }}>
          <Tabs
            value={reviewTab}
            onChange={(_, next: ReviewTab) => {
              setReviewTab(next);
              if (contentRef.current) contentRef.current.scrollTop = 0;
            }}
            aria-label="Import review sections"
            variant="scrollable"
            scrollButtons="auto"
            allowScrollButtonsMobile
          >
            <Tab id="bulk-destinations-tab" aria-controls="bulk-destinations-panel" value="destinations" label="Well destinations" />
            <Tab id="bulk-timestamp-tab" aria-controls="bulk-timestamp-panel" value="timestamp" label="Timestamp" />
            <Tab id="bulk-channels-tab" aria-controls="bulk-channels-panel" value="channels"
              label={`Channel mapping (optional)${mappedCount ? ` · ${mappedCount} mapped` : ""}`} />
          </Tabs>
        </Box>
      )}
      {phase === "confirm" && mappingError && reviewTab !== "channels" && (
        <Alert severity="warning" sx={{ flexShrink: 0, mx: 3, mt: 1 }} action={
          <Button color="inherit" size="small" onClick={() => {
            setReviewTab("channels");
            if (contentRef.current) contentRef.current.scrollTop = 0;
          }}>Review mapping</Button>
        }>{mappingError}</Alert>
      )}
      {phase === "confirm" && invalidLabels && reviewTab !== "destinations" && (
        <Alert severity="warning" sx={{ flexShrink: 0, mx: 3, mt: 1 }}>
          Review treatment names and well destinations before importing.
        </Alert>
      )}
      <DialogContent sx={{ minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <Stack ref={contentRef} role="region" aria-label="Import details" tabIndex={0}
          spacing={2} useFlexGap sx={{
            mt: 1, flex: "1 1 auto", minHeight: 0, overflow: "auto",
            "& > :not(#bulk-destinations-panel)": { flexShrink: 0 },
            ...(pinDestinationSummary && { [roomyReview]: { overflow: "hidden" } }),
          }}>
          {phase !== "done" && <Typography variant="body2" color="text.secondary">
            Select up to 100 CSV files, review each well destination, and confirm one timestamp and channel mapping.
            Files with different headers are skipped. No wells are created automatically. Calculated channels use single-file import.
            {projectId && wellName ? ` Active well: ${wellName}.` : ""}
          </Typography>}
          {error && <Alert severity="error">{error}</Alert>}
          {catalogWarning && phase === "confirm" && <Alert severity="warning">{catalogWarning}</Alert>}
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
              {preview.note && <Alert severity="warning">{preview.note}</Alert>}
              <Stack role="tabpanel" id="bulk-destinations-panel" aria-labelledby="bulk-destinations-tab"
                hidden={reviewTab !== "destinations"} spacing={2} useFlexGap
                sx={{
                  display: reviewTab === "destinations" ? "flex" : "none", flexShrink: 0,
                  "& > :not(.MuiTableContainer-root)": { flexShrink: 0 },
                  ...(pinDestinationSummary && { [roomyReview]: { flex: "1 1 0", minHeight: 0 } }),
                }}>
                <Typography variant="subtitle2">Review well destinations</Typography>
                <TableContainer role="region" aria-label="Treatment destinations" tabIndex={0}
                  sx={{
                    border: 1, borderColor: "divider", borderRadius: 1, overflow: "visible",
                    ...(pinDestinationSummary && { [roomyReview]: { flex: "1 1 0", minHeight: 0, overflow: "auto" } }),
                  }}>
                  <Table size="small" stickyHeader aria-label="CSV import review">
                    <TableHead><TableRow>
                      <TableCell padding="checkbox">Import</TableCell>
                      <TableCell>CSV file</TableCell>
                      <TableCell>Detected well</TableCell>
                      <TableCell>Detected API / UWI</TableCell>
                      <TableCell>Identity status</TableCell>
                      <TableCell>Destination</TableCell>
                    </TableRow></TableHead>
                    <TableBody>{reviewRows.map((row, index) => {
                      const group = newWellByRow.get(index);
                      const plan = group && newWellPlans[group.key];
                      const firstIncluded = group?.rowIndexes.find(rowIndex => reviewRows[rowIndex].included) === index;
                      return (
                      <TableRow key={index}>
                        <TableCell padding="checkbox">
                          <Checkbox checked={row.included} slotProps={{ input: { "aria-label": `Include ${row.name}` } }}
                            onChange={(_, included) => updateRow(index, { included })} />
                        </TableCell>
                        <TableCell sx={{ minWidth: 175, overflowWrap: "anywhere" }}>
                          <Typography variant="body2">{row.name}</Typography>
                          {row.included && (row.destination || row.newWellKey) && row.headerMatches && <>
                            <TextField size="small" fullWidth label="Treatment name" value={row.treatmentName}
                              onChange={event => updateRow(index, { treatmentName: event.target.value })} sx={{ mt: 1 }} />
                            <TextField size="small" fullWidth label="Stage number" value={row.stageNumber}
                              onChange={event => updateRow(index, { stageNumber: event.target.value })} sx={{ mt: 1 }} />
                          </>}
                        </TableCell>
                        <TableCell sx={{ overflowWrap: "anywhere" }}>{row.detectedName}</TableCell>
                        <TableCell sx={{ overflowWrap: "anywhere" }}>{row.detectedApi}</TableCell>
                        <TableCell sx={{ minWidth: 150 }}>
                          <Typography variant="body2" color={row.match?.status === "Matched" && row.headerMatches ? "success.main" : "text.primary"}>{matchLabel(row)}</Typography>
                          <Typography variant="caption" color="text.secondary">
                            {row.readError || row.match?.issues.map(issue => issue.message).join(" ")}
                          </Typography>
                        </TableCell>
                        <TableCell sx={{ minWidth: 220 }}>
                          {!row.included || !row.readable || !row.headerMatches ? "Not imported" :
                            group && !group.conflicting ? (
                              <Stack spacing={0.5}>
                                {plan ? <>
                                  <TextField select size="small" fullWidth label="Destination"
                                    value={row.newWellKey ?? ""}
                                    slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
                                    onChange={event => updateRow(index, { newWellKey: event.target.value || undefined })}>
                                    <MenuItem value="">Unassigned (no well)</MenuItem>
                                    <MenuItem value={group.key}>New well: {destinationLabel(plan)}</MenuItem>
                                  </TextField>
                                  {firstIncluded && <Button size="small" sx={{ alignSelf: "flex-start" }}
                                    onClick={() => undoNewWell(group.key)}>Undo well creation</Button>}
                                </> : <>
                                  <Typography variant="body2">Unassigned (no well)</Typography>
                                  <Button size="small" variant="outlined" sx={{ alignSelf: "flex-start" }}
                                    aria-label={`Create well for ${row.name}`}
                                    onClick={() => setReviewNewWellKey(group.key)}>Create well</Button>
                                </>}
                              </Stack>
                            ) :
                            !row.destinations.length ? (
                              <Stack spacing={0.25}>
                                <Typography variant="body2">Unassigned (no well)</Typography>
                                {row.match?.suggestedWell && <Typography variant="caption" color="text.secondary">
                                  Catalog well: {destinationLabel(row.match.suggestedWell)}
                                </Typography>}
                                <Typography variant="caption" color="text.secondary">
                                  {group?.conflicting
                                    ? "Conflicting identities share a well name or API/UWI. Review them separately."
                                    : unavailableDestinationReason(row, !!catalogWarning)}
                                </Typography>
                              </Stack>
                            ) :
                            <TextField select fullWidth size="small" value={row.destination}
                              label="Destination" slotProps={{ inputLabel: { shrink: true }, select: {
                                displayEmpty: true,
                                renderValue: value => {
                                  const well = row.destinations.find(item => item.projectId === value);
                                  return well ? destinationLabel(well) : "Unassigned (no well)";
                                },
                              } }}
                              onChange={event => updateRow(index, { destination: event.target.value })}>
                              <MenuItem value="">Unassigned (no well)</MenuItem>
                              {row.destinations.map(well => <MenuItem key={well.projectId} value={well.projectId}>
                                <Stack><Typography variant="body2">{destinationLabel(well)}</Typography>
                                  <Typography variant="caption" color="text.secondary">{well.rootPath}</Typography></Stack>
                              </MenuItem>)}
                            </TextField>}
                        </TableCell>
                      </TableRow>
                      );
                    })}</TableBody>
                  </Table>
                </TableContainer>
                <Typography variant="body2" color="text.secondary">
                  {importable.filter(row => row.destination).length} to existing wells · {selectedNewWellKeys.size > 0 &&
                    `${importable.filter(row => row.newWellKey).length} to ${selectedNewWellKeys.size} new ${selectedNewWellKeys.size === 1 ? "well" : "wells"} · `}
                  {importable.filter(row => !row.destination && !row.newWellKey).length} unassigned.
                  Missing identity may be assigned manually; conflicting identities must remain unassigned for review.
                </Typography>
              </Stack>
              <Stack role="tabpanel" id="bulk-timestamp-panel" aria-labelledby="bulk-timestamp-tab"
                hidden={reviewTab !== "timestamp"} spacing={2}
                sx={{ display: reviewTab === "timestamp" ? "flex" : "none" }}>
                {preview.preview.length > 0 && (
                  <Stack spacing={0.25}>
                    <Typography variant="caption" color="text.secondary">Normalized timestamp preview</Typography>
                    {preview.preview.slice(0, 3).map(row => (
                      <Typography key={row.sampleIndex} variant="caption">{row.raw} → {row.normalized}</Typography>
                    ))}
                  </Stack>
                )}
                <FormControl size="small" fullWidth>
                  <InputLabel id="bulk-timestamp-column-label">{timeColumnIndex === "" ? "Timestamp column" : "Date column"}</InputLabel>
                  <Select
                    labelId="bulk-timestamp-column-label"
                    label={timeColumnIndex === "" ? "Timestamp column" : "Date column"}
                    value={columnIndex}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      setColumnIndex(next);
                      setChannelMappings([]);
                      if (format) void refreshPreview(next, format, timeColumnIndex);
                    }}
                  >
                    {preview.columns.filter(column => column.index !== timeColumnIndex).map(column => <MenuItem key={column.index} value={column.index}>{column.name}</MenuItem>)}
                  </Select>
                </FormControl>
                <SeparateTimeColumnSelect id="bulk-time-column-label" columns={preview.columns}
                  dateColumn={columnIndex} timeColumn={timeColumnIndex}
                  onChange={next => {
                    setTimeColumnIndex(next);
                    setChannelMappings([]);
                    setError("");
                    if (columnIndex !== "" && format && (next === "" || format.startsWith("Calendar")))
                      void refreshPreview(columnIndex, format, next);
                    else {
                      setFormat("");
                      setPreview(previous => previous ? { ...previous, preview: [] } : previous);
                    }
                  }} />
                <FormControl size="small" fullWidth>
                  <InputLabel id="bulk-timestamp-format-label">Timestamp format</InputLabel>
                  <Select
                    labelId="bulk-timestamp-format-label"
                    label="Timestamp format"
                    value={format}
                    onChange={(event) => {
                      setFormat(event.target.value);
                      if (columnIndex !== "") void refreshPreview(columnIndex, event.target.value, timeColumnIndex);
                    }}
                  >
                    {TIMESTAMP_FORMATS.filter(item => timeColumnIndex === "" || item.value.startsWith("Calendar")).map(item => <MenuItem key={item.value} value={item.value}>{item.label}</MenuItem>)}
                  </Select>
                </FormControl>
                {(format.startsWith("Calendar") || format.startsWith("ExcelSerial")) && (
                  <Typography variant="caption" color="text.secondary">
                    Timestamps without an offset are interpreted as UTC. All files must use the selected date order or Excel date system.
                  </Typography>
                )}
              </Stack>
              <Stack role="tabpanel" id="bulk-channels-panel" aria-labelledby="bulk-channels-tab"
                hidden={reviewTab !== "channels"} spacing={2}
                sx={{ display: reviewTab === "channels" ? "flex" : "none" }}>
                <ChannelMappingEditor defaultExpanded
                  columns={preview.columns.filter(column => column.index !== columnIndex && column.index !== timeColumnIndex)}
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
              </Stack>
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
              <Alert severity={failedCount || unconfirmedCount ? "warning" : "success"}>
                {importedCount} imported · {skippedCount} skipped · {failedCount} failed
              </Alert>
              <Typography variant="body2">{assignedCount} assigned · {unassignedCount} unassigned · {unconfirmedCount} assignment unconfirmed</Typography>
              {createdWellCount > 0 && <Typography variant="body2">
                {createdWellCount} new {createdWellCount === 1 ? "well" : "wells"} created.
              </Typography>}
              {openWellError && <Alert severity="warning">{openWellError}</Alert>}
              {importedWells.length > 0 && (
                <Stack spacing={1}>
                  <Typography variant="subtitle2">Imported to</Typography>
                  {importedWells.map(({ well, count }) => (
                    <Stack key={well.projectId} direction="row" spacing={1}
                      sx={{ flexWrap: "wrap", justifyContent: "space-between", alignItems: "center" }}>
                      <Box>
                        <Typography variant="body2">{importedWellLabel(well)}</Typography>
                        <Typography variant="caption" color="text.secondary">{count} {count === 1 ? "treatment" : "treatments"} assigned</Typography>
                      </Box>
                      {importedWells.length > 1 && onOpenWell && <Button size="small" variant="outlined"
                        disabled={openingWellId !== null} onClick={() => void viewImportedWell(well)}
                        aria-label={`View treatments in ${importedWellLabel(well)}`}>
                        {openingWellId === well.projectId ? "Opening…" : "View treatments"}
                      </Button>}
                    </Stack>
                  ))}
                </Stack>
              )}
              {projectId && (unassignedCount > 0 || unconfirmedCount > 0) && (
                <Alert severity="info">Close the active well to see the Unassigned recordings catalog.</Alert>
              )}
              <Stack spacing={0.5}>
                {results.map((result, index) => (
                  <Typography key={index} variant="caption">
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
          <Button disabled={openingWellId !== null} onClick={close}>
            {phase === "done" ? importedWells.length > 0 && onOpenWell ? "Stay here" : "Close" : "Cancel"}
          </Button>
        )}
        {phase === "confirm" && (
          <Button variant="contained" disabled={columnIndex === "" || !format || !!mappingError
            || !!error || !preview?.preview.length || invalidLabels || !importable.length}
            onClick={() => void importAll()}>
            Import {importable.length} {importable.length === 1 ? "file" : "files"}
          </Button>
        )}
        {phase === "done" && importedIntoActiveWell && onReviewWell && (
          <Button variant="outlined" disabled={openingWellId !== null} onClick={onReviewWell}>{domainText("Review in Well QA/QC")}</Button>
        )}
        {phase === "done" && importedWells.length === 1 && onOpenWell && (
          <Button variant="contained" disabled={openingWellId !== null}
            onClick={() => void viewImportedWell(importedWells[0].well)}>
            {openingWellId ? "Opening well…" : `View treatments in ${importedWells[0].well.wellName}`}
          </Button>
        )}
        {phase === "done" && importedWells.length > 1 && onViewWells && (
          <Button variant="contained" disabled={openingWellId !== null} onClick={onViewWells}>View wells</Button>
        )}
      </DialogActions>
      {phase === "confirm" && reviewNewWell && (
        <BulkNewWellDialog key={reviewNewWell.key} group={reviewNewWell}
          selectedCount={reviewNewWell.rowIndexes.filter(index => reviewRows[index].included).length}
          wells={catalogWells} groups={newWellGroups} plans={newWellPlans}
          onClose={() => setReviewNewWellKey(null)}
          onConfirm={identity => confirmNewWell(reviewNewWell.key, identity)} />
      )}
    </ModalDialog>
  );
}
