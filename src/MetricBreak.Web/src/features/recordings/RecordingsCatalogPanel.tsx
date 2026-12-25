import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { useSessionHandoff } from "./useSessionHandoff";
import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  Typography,
} from "@mui/material";
import FolderOpenIcon from "@mui/icons-material/FolderOpen";
import UploadFileIcon from "@mui/icons-material/UploadFile";

import { recordingCatalogApi, type RecordingCatalogItem } from "./recordingCatalogApi";
import type { CreateSessionResponse } from "./recordingTypes";

interface RecordingsCatalogPanelProps {
  onImport: () => void;
  onBulkImport?: () => void;
  onTrySample?: () => void;
  onOpened: (response: CreateSessionResponse) => void;
  busy?: boolean;
  projectId?: string | null;
}

export function RecordingsCatalogPanel({
  onImport,
  onBulkImport,
  onTrySample,
  onOpened,
  busy = false, projectId,
}: RecordingsCatalogPanelProps) {
  const domainText = useDomainText();
  const beginHandoff = useSessionHandoff();
  const [items, setItems] = useState<RecordingCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await (projectId ? recordingCatalogApi.list(projectId) : recordingCatalogApi.list());
      setItems(response.recordings);
    } catch (err) {
      setError(err instanceof Error ? err.message : domainText("Unable to load recordings."));
    } finally {
      setLoading(false);
    }
  }, [projectId, domainText]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleOpen = async (recordingId: string) => {
    const handoff = beginHandoff();
    setOpeningId(recordingId);
    setError(null);
    try {
      const response = await (projectId ? recordingCatalogApi.open(recordingId, projectId) : recordingCatalogApi.open(recordingId));
      handoff(response, onOpened);
    } catch (err) {
      setError(err instanceof Error ? err.message : domainText("Unable to open recording."));
    } finally {
      setOpeningId(null);
    }
  };

  return (
    <Stack spacing={2} sx={{ maxWidth: 640, p: 2 }}>
      <Typography variant="h6">{domainText("Recordings")}</Typography>
      <Typography variant="body2" color="text.secondary">{onBulkImport
        ? domainText("Imported recordings are stored locally. Try the sample, import one CSV, or import a folder after confirming the mapping once.")
        : domainText("Imported recordings are stored locally. Try the sample for a guided recording, or import a CSV.")}</Typography>

      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
        {onTrySample && (
          <Button variant="contained" onClick={onTrySample} disabled={busy}>
            Try the sample
          </Button>
        )}
        <Button
          variant={onTrySample ? "outlined" : "contained"}
          startIcon={<UploadFileIcon />}
          onClick={onImport}
          disabled={busy}
        >{domainText("Import recording")}</Button>
        {onBulkImport && (
          <Button
            variant="outlined"
            startIcon={<FolderOpenIcon />}
            onClick={onBulkImport}
            disabled={busy}
          >{domainText("Import recordings")}</Button>
        )}
      </Stack>

      {error && <Alert severity="error">{error}</Alert>}

      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}>
          <CircularProgress size={28} />
        </Box>
      ) : items.length === 0 ? (
        <Typography variant="body2" color="text.secondary">{onBulkImport
          ? domainText("No recordings in the catalog yet. Import a CSV, or import a folder of matching CSVs.")
          : domainText("No recordings in the catalog yet. Import a CSV to get started.")}</Typography>
      ) : (
        <List disablePadding>
          {items.map((item) => (
            <ListItemButton
              key={item.recordingId}
              disabled={busy || openingId !== null}
              onClick={() => void handleOpen(item.recordingId)}
            >
              <ListItemText
                primary={item.name}
                secondary={`${item.sampleCount > 0 ? item.sampleCount.toLocaleString() + " samples · " : ""}${item.sourceName}`}
              />
              {openingId === item.recordingId && (
                <CircularProgress size={20} sx={{ ml: 1 }} />
              )}
            </ListItemButton>
          ))}
        </List>
      )}
    </Stack>
  );
}