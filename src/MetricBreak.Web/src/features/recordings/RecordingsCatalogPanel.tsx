import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { useSessionHandoff } from "./useSessionHandoff";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Stack,
  Typography,
} from "@mui/material";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import DriveFolderUploadIcon from "@mui/icons-material/DriveFolderUpload";

import { recordingCatalogApi, type RecordingCatalogItem } from "./recordingCatalogApi";
import { AssignUnassignedRecordingDialog } from "./AssignUnassignedRecordingDialog";
import type { CreateSessionResponse } from "./recordingTypes";

interface RecordingsCatalogPanelProps {
  onImport: () => void;
  onBulkImport?: () => void;
  onTrySample?: () => void;
  onOpened: (response: CreateSessionResponse) => void;
  busy?: boolean;
  projectId?: string | null;
  unassignedOnly?: boolean;
  onAssignmentChanged?: () => void;
  children?: ReactNode;
}

export function RecordingsCatalogPanel({
  onImport,
  onBulkImport,
  onTrySample,
  onOpened,
  busy = false, projectId, unassignedOnly = false, onAssignmentChanged, children,
}: RecordingsCatalogPanelProps) {
  const domainText = useDomainText();
  const beginHandoff = useSessionHandoff();
  const [items, setItems] = useState<RecordingCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [assignTarget, setAssignTarget] = useState<RecordingCatalogItem | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await (projectId ? recordingCatalogApi.list(projectId) : unassignedOnly ? recordingCatalogApi.listUnassigned() : recordingCatalogApi.list());
      setItems(response.recordings);
    } catch (err) {
      setItems([]);
      setError(err instanceof Error ? err.message : domainText("Unable to load recordings."));
    } finally {
      setLoading(false);
    }
  }, [projectId, unassignedOnly, domainText]);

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
    <Stack sx={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
      <Stack spacing={2} sx={{ maxWidth: 640, p: 2, flexShrink: 0 }}>
        <Typography variant="h6">{unassignedOnly ? "Unassigned recordings" : domainText("Recordings")}</Typography>
        <Typography variant="body2" color="text.secondary">{unassignedOnly ? "Open a standalone recording, assign it to an existing well, or create a well from detected CSV identity." : domainText("Imported recordings are stored locally. Try the sample for a guided recording, or import a CSV.")}</Typography>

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
              startIcon={<DriveFolderUploadIcon />}
              onClick={onBulkImport}
              disabled={busy}
            >Bulk import treatments</Button>
          )}
        </Stack>

        {error && <Alert severity="error" action={<Button size="small" color="inherit" onClick={() => void load()}>Retry</Button>}>{error}</Alert>}
      </Stack>

      <Box role="region" aria-label="Recording catalog content" tabIndex={0}
        sx={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehaviorY: "contain" }}>
        <Stack spacing={2} sx={{ maxWidth: 640, px: 2, pb: 2 }}>
          {loading ? (
            <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}>
              <CircularProgress size={28} />
            </Box>
          ) : error ? null : items.length === 0 ? (
            <Typography variant="body2" color="text.secondary">{unassignedOnly ? "No unassigned recordings." : domainText("No recordings in the catalog yet. Import a CSV to get started.")}</Typography>
          ) : (
            <List disablePadding>
              {items.map((item) => (
                <ListItem key={item.recordingId} disablePadding
                  secondaryAction={unassignedOnly ? <Button size="small" disabled={busy || openingId !== null}
                    aria-label={`Assign ${item.name} to well`} onClick={() => setAssignTarget(item)}>Assign to well</Button> : undefined}>
                  <ListItemButton
                    disabled={busy || openingId !== null}
                    sx={unassignedOnly ? { pr: 16 } : undefined}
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
                </ListItem>
              ))}
            </List>
          )}
        </Stack>
        {children && <Box sx={{ mt: 3 }}>{children}</Box>}
      </Box>
      {assignTarget && <AssignUnassignedRecordingDialog key={assignTarget.recordingId} recording={assignTarget}
        onClose={() => setAssignTarget(null)} onAssigned={() => {
          setAssignTarget(null);
          void load();
          onAssignmentChanged?.();
        }} />}
    </Stack>
  );
}
