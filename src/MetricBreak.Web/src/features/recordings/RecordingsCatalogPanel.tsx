import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { useSessionHandoff } from "./useSessionHandoff";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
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

import { ApiError } from "../../shared/api/httpClient";
import { recordingCatalogApi, type RecordingCatalogItem } from "./recordingCatalogApi";
import { AssignUnassignedRecordingDialog } from "./AssignUnassignedRecordingDialog";
import type { CreateSessionResponse } from "./recordingTypes";

const CONNECTION_CHECK_MS = 5000;
const CONNECTION_WARNING = "MetricBreak API is unavailable. Reconnect or start the API. The catalog will recover when the connection returns.";

function isConnectionError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0
    || [502, 503, 504].includes(error.status)
    // The development proxy can return an empty HTTP 500 if its target is stopped.
    || (error.status === 500 && error.code === "RequestFailed" && error.message === "Request failed (500)."));
}

type GuardAction = (action: () => void | Promise<void>) => Promise<void>;

interface RecordingsCatalogPanelProps {
  onImport: () => void;
  onBulkImport?: () => void;
  onTrySample?: () => void;
  onOpened: (response: CreateSessionResponse) => void;
  busy?: boolean;
  projectId?: string | null;
  unassignedOnly?: boolean;
  onAssignmentChanged?: () => void;
  children?: ReactNode | ((guard: GuardAction, disabled: boolean) => ReactNode);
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
  const [offline, setOffline] = useState(false);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [checkingAction, setCheckingAction] = useState(false);
  const generation = useRef(0);
  const loadInFlight = useRef(false);
  const actionInFlight = useRef(false);
  const probeInFlight = useRef<Promise<boolean> | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [assignTarget, setAssignTarget] = useState<RecordingCatalogItem | null>(null);

  const markOffline = useCallback(() => {
    setOffline(true);
    setError(CONNECTION_WARNING);
    setOperationError(null);
  }, []);

  const load = useCallback(async (reset = false) => {
    if (loadInFlight.current) return;
    const request = generation.current;
    loadInFlight.current = true;
    setLoading(true);
    if (reset) {
      setItems([]);
      setOpeningId(null);
      setAssignTarget(null);
      setCheckingAction(false);
      setError(null);
      setOffline(false);
      setOperationError(null);
    }
    // Do not clear the warning or the last successful list during a retry.
    try {
      const response = await (projectId ? recordingCatalogApi.list(projectId) : unassignedOnly ? recordingCatalogApi.listUnassigned() : recordingCatalogApi.list());
      if (generation.current !== request) return;
      setItems(response.recordings);
      setError(null);
      setOffline(false);
      setOperationError(null);
    } catch (err) {
      if (generation.current !== request) return;
      if (isConnectionError(err)) markOffline();
      else {
        setOffline(false);
        setError(err instanceof Error ? err.message : domainText("Unable to load recordings."));
      }
    } finally {
      if (generation.current === request) {
        loadInFlight.current = false;
        setLoading(false);
      }
    }
  }, [projectId, unassignedOnly, domainText, markOffline]);

  useEffect(() => {
    void load(true);
    return () => {
      generation.current++;
      loadInFlight.current = false;
      probeInFlight.current = null;
      actionInFlight.current = false;
    };
  }, [load]);

  const verifyConnection = useCallback((): Promise<boolean> => {
    if (probeInFlight.current) return probeInFlight.current;
    const request = generation.current;
    const probe = recordingCatalogApi.checkConnection()
      .then(() => generation.current === request)
      .catch(() => {
        if (generation.current === request) markOffline();
        return false;
      })
      .finally(() => {
        if (probeInFlight.current === probe) probeInFlight.current = null;
      });
    probeInFlight.current = probe;
    return probe;
  }, [markOffline]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (loadInFlight.current || actionInFlight.current || probeInFlight.current) return;
      if (offline) {
        // A successful reload is required before enabling treatments.
        void load();
      } else if (!error) {
        void verifyConnection();
      }
    }, CONNECTION_CHECK_MS);
    return () => clearInterval(timer);
  }, [offline, error, load, verifyConnection]);

  const actionsDisabled = busy || loading || !!error || checkingAction || openingId !== null;

  const guardAction: GuardAction = async (action) => {
    if (actionsDisabled || actionInFlight.current) return;
    const request = generation.current;
    actionInFlight.current = true;
    setCheckingAction(true);
    setOperationError(null);
    try {
      if (await verifyConnection() && generation.current === request) await action();
    } catch (err) {
      if (generation.current === request) {
        if (isConnectionError(err)) markOffline();
        else setOperationError(err instanceof Error ? err.message : "Unable to complete the action.");
      }
    } finally {
      if (generation.current === request) {
        actionInFlight.current = false;
        setCheckingAction(false);
      }
    }
  };

  const handleOpen = async (recordingId: string) => {
    const handoff = beginHandoff();
    const request = generation.current;
    setOpeningId(recordingId);
    setOperationError(null);
    try {
      const response = await (projectId ? recordingCatalogApi.open(recordingId, projectId) : recordingCatalogApi.open(recordingId));
      handoff(response, onOpened);
    } catch (err) {
      if (generation.current === request) {
        if (isConnectionError(err)) markOffline();
        else setOperationError(err instanceof Error ? err.message : domainText("Unable to open recording."));
      }
    } finally {
      if (generation.current === request) setOpeningId(null);
    }
  };

  return (
    <Stack sx={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
      <Stack spacing={2} sx={{ maxWidth: 640, p: 2, flexShrink: 0 }}>
        <Typography variant="h6">{unassignedOnly ? "Unassigned recordings" : domainText("Recordings")}</Typography>
        <Typography variant="body2" color="text.secondary">{unassignedOnly ? "Open a standalone recording, assign it to an existing well, or create a well from detected CSV identity." : domainText("Imported recordings are stored locally. Try the sample for a guided recording, or import a CSV.")}</Typography>

        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
          {onTrySample && (
            <Button variant="contained" onClick={() => void guardAction(onTrySample)} disabled={actionsDisabled}>
              Try the sample
            </Button>
          )}
          <Button
            variant={onTrySample ? "outlined" : "contained"}
            startIcon={<UploadFileIcon />}
            onClick={() => void guardAction(onImport)}
            disabled={actionsDisabled}
          >{domainText("Import recording")}</Button>
          {onBulkImport && (
            <Button
              variant="outlined"
              startIcon={<DriveFolderUploadIcon />}
              onClick={() => void guardAction(onBulkImport)}
              disabled={actionsDisabled}
            >Bulk import treatments</Button>
          )}
        </Stack>

        {error && <Alert severity={offline ? "warning" : "error"} action={
          <Button size="small" color="inherit" disabled={loading} onClick={() => void load()}>Retry</Button>
        }>{error}</Alert>}
        {operationError && !error && <Alert severity="error" onClose={() => setOperationError(null)}>{operationError}</Alert>}
      </Stack>

      <Box role="region" aria-label="Recording catalog content" tabIndex={0}
        sx={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehaviorY: "contain" }}>
        <Stack spacing={2} sx={{ maxWidth: 640, px: 2, pb: 2 }}>
          {loading && !error && items.length === 0 ? (
            <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}>
              <CircularProgress size={28} />
            </Box>
          ) : error && items.length === 0 ? null : items.length === 0 ? (
            <Box>
              <Typography variant="body2" color="text.secondary">{unassignedOnly ? "No unassigned recordings." : domainText("No recordings in the catalog yet. Import a CSV to get started.")}</Typography>
              {unassignedOnly && <Typography variant="body2" color="text.secondary">Open a well to view its assigned treatments.</Typography>}
            </Box>
          ) : (
            <List disablePadding>
              {items.map((item) => (
                <ListItem key={item.recordingId} disablePadding
                  secondaryAction={unassignedOnly ? <Button size="small" disabled={actionsDisabled}
                    aria-label={`Assign ${item.name} to well`} onClick={() => void guardAction(() => setAssignTarget(item))}>Assign to well</Button> : undefined}>
                  <ListItemButton
                    disabled={actionsDisabled}
                    sx={unassignedOnly ? { pr: 16 } : undefined}
                    onClick={() => void guardAction(() => handleOpen(item.recordingId))}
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
        {children && !loading && !error && <Box sx={{ mt: 3 }}>
          {typeof children === "function" ? children(guardAction, actionsDisabled) : children}
        </Box>}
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
