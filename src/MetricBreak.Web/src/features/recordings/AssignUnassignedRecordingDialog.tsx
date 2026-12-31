import { useEffect, useState } from "react";
import { Alert, Autocomplete, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from "@mui/material";
import { recordingCatalogApi, type RecordingCatalogItem, type WellAssignmentDestination } from "./recordingCatalogApi";
import type { WellMatchResult } from "./recordingTypes";

interface Props {
  recording: RecordingCatalogItem;
  onClose: () => void;
  onAssigned: () => void;
}

export function AssignUnassignedRecordingDialog({ recording, onClose, onAssigned }: Props) {
  const [match, setMatch] = useState<WellMatchResult | null>(null);
  const [wells, setWells] = useState<WellAssignmentDestination[]>([]);
  const [selected, setSelected] = useState<WellAssignmentDestination | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    void Promise.all([recordingCatalogApi.matchWell(recording.recordingId), recordingCatalogApi.listWellDestinations()])
      .then(([result, destinations]) => {
        if (!current) return;
        setMatch(result);
        // Duplicate project IDs (copied manifests) are not safe destinations.
        const unique = destinations.filter(well => destinations.filter(other => other.projectId === well.projectId).length === 1);
        const suggested = result.suggestedWell;
        const eligible = result.status === "Unassigned" ? unique
          : result.status === "Matched" && suggested
            ? unique.filter(well => well.projectId === suggested.projectId && well.rootPath === suggested.rootPath)
            : [];
        setWells(eligible);
        if (result.status === "Matched" && eligible.length === 1) setSelected(eligible[0]);
      })
      .catch((failure: unknown) => { if (current) setError(failure instanceof Error ? failure.message : "Unable to load well destinations."); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [recording.recordingId]);

  async function assign() {
    if (!selected || busy) return;
    setBusy(true);
    setError("");
    try {
      await recordingCatalogApi.assignUnassigned(recording.recordingId, selected.projectId);
      onAssigned();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to assign recording.");
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>Assign recording to a well</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography>{recording.name}</Typography>
          <Typography variant="body2" color="text.secondary">Choose an existing well. The original recording and any standalone investigations remain unchanged.</Typography>
          {error && <Alert severity="error">{error}</Alert>}
          {match && match.status !== "Matched" && match.status !== "Unassigned" && (
            <Alert severity="warning">
              The CSV identity requires review before assignment. {match.issues.map(issue => issue.message).join(" ")} No new well will be created here.
            </Alert>
          )}
          {!loading && !error && wells.length === 0 && (!match || match.status === "Matched" || match.status === "Unassigned") && (
            <Alert severity="info">No eligible existing wells. Create or open the appropriate well separately, then retry.</Alert>
          )}
          <Autocomplete
            value={selected}
            options={wells}
            loading={loading}
            disabled={busy || loading || wells.length === 0}
            getOptionLabel={well => well.apiUwi ? `${well.wellName} · ${well.apiUwi}` : well.wellName}
            isOptionEqualToValue={(option, value) => option.rootPath === value.rootPath}
            onChange={(_, well) => setSelected(well)}
            renderInput={params => <TextField {...params} label="Existing well" />}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="contained" onClick={() => void assign()} disabled={busy || loading || !selected}>{busy ? "Assigning…" : "Assign"}</Button>
      </DialogActions>
    </Dialog>
  );
}
