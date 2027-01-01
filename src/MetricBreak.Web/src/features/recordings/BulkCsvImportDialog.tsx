import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  LinearProgress,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Select,
  Stack,
  Typography,
} from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import FolderOpenIcon from "@mui/icons-material/FolderOpen";
import { csvMappingApi, type CsvMappingProfile } from "./csvMappingApi";
import { recordingCatalogApi } from "./recordingCatalogApi";
import { isCsvFile, recordingApi } from "./recordingApi";

interface BulkCsvImportDialogProps {
  open: boolean;
  projectId: string;
  onClose: () => void;
  onImported: () => Promise<void> | void;
}

interface ImportResult {
  fileName: string;
  status: "Imported" | "Skipped" | "Failed";
  detail: string;
}

export function BulkCsvImportDialog({ open, projectId, onClose, onImported }: BulkCsvImportDialogProps) {
  const [profiles, setProfiles] = useState<CsvMappingProfile[]>([]);
  const [profileId, setProfileId] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [loadingProfiles, setLoadingProfiles] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [results, setResults] = useState<ImportResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const directoryInput = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoadingProfiles(true);
    setError(null);
    setResults([]);
    csvMappingApi.list()
      .then(items => {
        setProfiles(items);
        setProfileId(items[0]?.id ?? "");
      })
      .catch(failure => setError(failure instanceof Error ? failure.message : "Unable to load CSV mappings."))
      .finally(() => setLoadingProfiles(false));
  }, [open]);

  useEffect(() => {
    if (directoryInput.current) {
      Object.defineProperty(directoryInput.current, "webkitdirectory", { value: "", configurable: true });
    }
  }, [open]);

  const selectedProfile = profiles.find(profile => profile.id === profileId);

  const selectFiles = (selected: FileList | null) => {
    const csvFiles = selected
      ? Array.from(selected).filter(isCsvFile).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      : [];
    setFiles(csvFiles);
    setResults([]);
    setError(csvFiles.length === 0 && selected?.length ? "No CSV files were selected." : null);
  };

  const importFiles = async () => {
    if (!selectedProfile || running || files.length === 0) return;
    setRunning(true);
    setError(null);
    setResults([]);
    setProgress({ current: 0, total: files.length });
    const nextResults: ImportResult[] = [];

    for (let index = 0; index < files.length; index++) {
      const file = files[index];
      setProgress({ current: index, total: files.length });
      let sessionId: string | null = null;
      try {
        const preview = await recordingApi.previewTimestamp(file, {
          columnIndex: selectedProfile.timestampColumnIndex,
          format: selectedProfile.timestampFormat,
          ...(selectedProfile.timestampTimeColumnIndex != null ? { timeColumnIndex: selectedProfile.timestampTimeColumnIndex } : {}),
        });
        if (preview.savedMapping?.id !== selectedProfile.id) {
          nextResults.push({
            fileName: file.name,
            status: "Skipped",
            detail: "The CSV header or units do not match this mapping.",
          });
        } else {
          const imported = await recordingApi.importCsv(
            file,
            { columnIndex: selectedProfile.timestampColumnIndex, format: selectedProfile.timestampFormat,
              ...(selectedProfile.timestampTimeColumnIndex != null ? { timeColumnIndex: selectedProfile.timestampTimeColumnIndex } : {}) },
            [],
            selectedProfile.channelMappings ?? [],
          );
          sessionId = imported.sessionId;
          await recordingCatalogApi.attach(projectId, imported.recordingId);
          nextResults.push({ fileName: file.name, status: "Imported", detail: `${imported.sampleCount.toLocaleString()} samples` });
        }
      } catch (failure) {
        nextResults.push({
          fileName: file.name,
          status: "Failed",
          detail: failure instanceof Error ? failure.message : "Import failed.",
        });
      } finally {
        if (sessionId) {
          await recordingApi.closeSession(sessionId).catch(() => undefined);
        }
        setResults([...nextResults]);
      }
    }

    setProgress({ current: files.length, total: files.length });
    setRunning(false);
    await onImported();
  };

  const close = () => {
    if (running) return;
    setFiles([]);
    setResults([]);
    setError(null);
    onClose();
  };

  const importedCount = results.filter(result => result.status === "Imported").length;

  return (
    <ModalDialog open={open} onClose={close} fullWidth maxWidth="sm">
      <DialogTitle>Bulk import treatments</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}

          {loadingProfiles ? (
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <CircularProgress size={20} />
              <Typography>Loading CSV mappings...</Typography>
            </Box>
          ) : profiles.length === 0 ? (
            <Alert severity="info">Save a CSV mapping first, then use it for bulk import.</Alert>
          ) : (
            <FormControl fullWidth>
              <InputLabel id="bulk-mapping-label">CSV mapping</InputLabel>
              <Select
                labelId="bulk-mapping-label"
                label="CSV mapping"
                value={profileId}
                onChange={event => setProfileId(event.target.value)}
                disabled={running}
              >
                {profiles.map(profile => (
                  <MenuItem key={profile.id} value={profile.id}>{profile.name}</MenuItem>
                ))}
              </Select>
            </FormControl>
          )}

          <Button
            component="label"
            variant="outlined"
            startIcon={<FolderOpenIcon />}
            disabled={running || profiles.length === 0}
          >
            Select folder or CSV files
            <input
              ref={directoryInput}
              hidden
              type="file"
              accept=".csv,text/csv"
              multiple
              onChange={event => selectFiles(event.target.files)}
            />
          </Button>

          {files.length > 0 && (
            <Typography variant="body2" color="text.secondary">
              {files.length} CSV {files.length === 1 ? "file" : "files"} selected
            </Typography>
          )}

          {running && (
            <Stack spacing={1}>
              <LinearProgress variant="determinate" value={progress.total ? progress.current / progress.total * 100 : 0} />
              <Typography variant="caption">Processing {progress.current + 1} of {progress.total}</Typography>
            </Stack>
          )}

          {results.length > 0 && (
            <>
              <Alert severity={importedCount === results.length ? "success" : "warning"}>
                {importedCount} imported; {results.filter(result => result.status === "Skipped").length} skipped; {results.filter(result => result.status === "Failed").length} failed
              </Alert>
              <List dense disablePadding sx={{ maxHeight: 240, overflowY: "auto" }}>
                {results.map(result => (
                  <ListItem key={result.fileName} disableGutters>
                    <ListItemText
                      primary={result.fileName}
                      secondary={`${result.status}: ${result.detail}`}
                    />
                  </ListItem>
                ))}
              </List>
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={running}>Close</Button>
        <Button
          variant="contained"
          onClick={() => void importFiles()}
          disabled={running || files.length === 0 || !selectedProfile}
        >
          Import {files.length || ""} treatments
        </Button>
      </DialogActions>
    </ModalDialog>
  );
}
