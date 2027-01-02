import { useRef, useState } from "react";
import { Alert, Button, DialogActions, DialogContent, DialogTitle, LinearProgress, Stack, Typography } from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import type { DemoProgress } from "./loadMustangDrawDemo";

export function MustangDrawDemoDialog({ onClose, onChanged, onViewWells }: {
  onClose: () => void; onChanged: () => void; onViewWells: () => void;
}) {
  const stop = useRef(false);
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [progress, setProgress] = useState<DemoProgress>({ completed: 0, total: 48, message: "" });
  const [status, setStatus] = useState<"ready" | "complete" | "cancelled" | "error">("ready");
  const [error, setError] = useState("");
  async function load() {
    stop.current = false;
    setBusy(true); setStopping(false); setStatus("ready"); setError("");
    try {
      const { loadMustangDrawDemo } = await import("./loadMustangDrawDemo");
      const result = await loadMustangDrawDemo(setProgress, () => stop.current);
      setStatus(result.cancelled ? "cancelled" : "complete");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to load demo treatments.");
      setStatus("error");
    } finally {
      setBusy(false);
      onChanged();
    }
  }
  return (
    <ModalDialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm" aria-labelledby="mustang-demo-title">
      <DialogTitle id="mustang-demo-title">Load 4-well Permian demo pad</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography>Inspect 48 synthetic Mustang Draw treatments across four fictional Wolfcamp wells. Five treatments contain planted exceptions; the rest provide a baseline.</Typography>
          <Typography color="text.secondary" variant="body2">The recordings are generated locally and imported into your well storage. No existing recordings are overwritten. Import time depends on your computer; you can stop between treatments and resume later.</Typography>
          {(busy || progress.completed > 0) && <Stack spacing={1}>
            <LinearProgress variant="determinate" value={100 * progress.completed / progress.total} />
            <Typography role="status" variant="body2">{progress.message}</Typography>
          </Stack>}
          {status === "complete" && <Alert severity="success">48 treatments ready. Open a Mustang Draw well, then Well Triage → Rule library → Demonstration profiles → Mustang Draw. Run a scan, open a finding, and export the evidence.</Alert>}
          {status === "cancelled" && <Alert severity="info">Import stopped. Saved treatments remain available. Resume to continue safely.</Alert>}
          {status === "error" && <Alert severity="error">{error} Saved treatments remain available.</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        {busy ? <Button disabled={stopping} onClick={() => { stop.current = true; setStopping(true); }}>{stopping ? "Stopping after current treatment…" : "Stop after current treatment"}</Button>
          : <><Button onClick={onClose}>Close</Button>
            {status === "complete" ? <Button variant="contained" onClick={onViewWells}>View wells</Button> :
              <Button variant="contained" onClick={() => void load()}>{status === "ready" ? "Load 48 treatments" : "Resume import"}</Button>}</>}
      </DialogActions>
    </ModalDialog>
  );
}
