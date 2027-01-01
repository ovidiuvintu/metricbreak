import { useDomainText } from "../presentation/DomainPresentationProvider";
import { useState } from "react";
import {
  Alert, Box, Button, DialogActions, DialogContent,
  DialogContentText, DialogTitle, TextField,
} from "@mui/material";
import { ModalDialog } from "../shared/ModalDialog";
import { apiRequest } from "../shared/api/httpClient";
import { clearWorkspaceBrowserData } from "../workspace/workspaceStorage";
import { SettingsCard } from "./SettingsCard";

const confirmationWord = "DELETE";

export function WorkspaceResetPanel() {
  const domainText = useDomainText();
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
      <SettingsCard
        danger
        title="Workspace data"
        description={domainText("Permanently delete all known project folders and their files, imported recording copies, saved Triage scans, saved CSV mappings, and MetricBreak browser data.")}
      >
        <Box>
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
        </Box>
      </SettingsCard>
      <ModalDialog open={open} onClose={busy ? undefined : () => setOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>Delete all workspace data?</DialogTitle>
        <DialogContent>
          <DialogContentText>{domainText("This permanently deletes every known project folder, including original CSVs and other files inside those folders, along with MetricBreak’s imported recording copies, saved Triage scans, saved CSV mappings, and browser data. It closes active recordings and discards their unsaved changes. This cannot be undone.")}</DialogContentText>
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
      </ModalDialog>
    </>
  );
}
