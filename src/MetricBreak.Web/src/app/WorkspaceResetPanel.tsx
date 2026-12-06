import { useState } from "react";
import {
  Alert, Button, Card, CardContent, Dialog, DialogActions, DialogContent,
  DialogContentText, DialogTitle, TextField, Typography,
} from "@mui/material";
import { apiRequest } from "../shared/api/httpClient";
import { clearWorkspaceBrowserData } from "../workspace/workspaceStorage";

const confirmationWord = "DELETE";

export function WorkspaceResetPanel() {
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = async () => {
    if (busy || confirmation !== confirmationWord) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest<void>("/api/workspace/reset", {
        method: "POST",
        body: JSON.stringify({ confirmation }),
      });
      clearWorkspaceBrowserData();
      window.location.replace(window.location.pathname);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to delete workspace data.");
      setBusy(false);
    }
  };

  return (
    <>
      <Card variant="outlined">
        <CardContent>
          <Typography variant="subtitle1" gutterBottom>Workspace data</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Delete local investigations, open projects, imported recording copies, and saved Triage scans.
          </Typography>
          <Button
            variant="outlined"
            color="error"
            onClick={() => {
              setConfirmation("");
              setError(null);
              setOpen(true);
            }}
          >
            Delete workspace data
          </Button>
        </CardContent>
      </Card>
      <Dialog open={open} onClose={busy ? undefined : () => setOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>Delete workspace data?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            This permanently deletes all workspace investigations, open projects and their investigations,
            MetricBreak’s imported recording copies, and saved Triage scans. It closes active recordings
            and discards their unsaved changes. Your original CSVs and project folders are kept.
            Open any other projects you want included before proceeding.
          </DialogContentText>
          {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
          <TextField
            autoFocus
            fullWidth
            label="Type DELETE to confirm"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            disabled={busy}
            autoComplete="off"
            sx={{ mt: 2 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
          <Button
            variant="contained"
            color="error"
            disabled={busy || confirmation !== confirmationWord}
            onClick={() => void reset()}
          >
            {busy ? "Deleting…" : "Delete workspace data"}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
