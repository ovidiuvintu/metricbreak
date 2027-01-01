import { useEffect, useRef, useState } from "react";
import { Alert, Autocomplete, Button, Checkbox, DialogActions, DialogContent, DialogTitle, FormControlLabel, LinearProgress, Stack, TextField, Typography } from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import { recordingCatalogApi, type RecordingCatalogItem, type WellAssignmentDestination } from "./recordingCatalogApi";
import type { WellMatchResult } from "./recordingTypes";

interface Props {
  recording: RecordingCatalogItem;
  onClose: () => void;
  onAssigned: () => void;
}

function failureMessage(failure: unknown, fallback: string): string {
  return failure instanceof Error ? failure.message : fallback;
}

function assignmentLabels(item: RecordingCatalogItem, well: WellAssignmentDestination) {
  return {
    treatmentName: item.name || item.sourceName,
    stageNumber: null,
    expectedWellName: well.wellName,
    expectedApiUwi: well.apiUwi,
  };
}

function detectedIdentity(item: RecordingCatalogItem): string {
  return (item.metadata ?? []).filter(value => value.source.toLowerCase() === "csvheader" &&
    ["wellname", "apiuwi"].includes(value.field.toLowerCase())).map(value => value.value).join(" · ");
}

export function AssignUnassignedRecordingDialog({ recording, onClose, onAssigned }: Props) {
  const [match, setMatch] = useState<WellMatchResult | null>(null);
  const [wells, setWells] = useState<WellAssignmentDestination[]>([]);
  const [selected, setSelected] = useState<WellAssignmentDestination | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [wellName, setWellName] = useState("");
  const [apiUwi, setApiUwi] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [created, setCreated] = useState(false);
  const [relatedTarget, setRelatedTarget] = useState<WellAssignmentDestination | null>(null);
  const [related, setRelated] = useState<RecordingCatalogItem[]>([]);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [relatedLoaded, setRelatedLoaded] = useState(false);
  const [assignedCount, setAssignedCount] = useState(0);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const mounted = useRef(true);
  // A lost response may still have committed. Refresh catalogs on close
  // after any mutating request, not only after a confirmed success.
  const changed = useRef(false);

  useEffect(() => {
    mounted.current = true;
    let current = true;
    void Promise.all([recordingCatalogApi.matchWell(recording.recordingId), recordingCatalogApi.listWellDestinations()])
      .then(([result, destinations]) => {
        if (!current) return;
        setMatch(result);
        setWellName(result.detectedWellName ?? "");
        setApiUwi(result.normalizedApiUwi ?? "");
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
      .catch((failure: unknown) => { if (current) setError(failureMessage(failure, "Unable to load well destinations.")); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; mounted.current = false; };
  }, [recording.recordingId]);

  const canCreate = match?.status === "NoMatch" && !relatedTarget;
  const normalizedApi = apiUwi.trim().replace(/[-\s]/g, "");
  const validApi = !apiUwi.trim() || /^[0-9]{10,14}$/.test(normalizedApi);
  const checkedCount = related.filter(item => checked.has(item.recordingId)).length;

  function close() {
    if (busy) return;
    if (changed.current) onAssigned();
    else onClose();
  }

  async function assign() {
    if (!selected || busy) return;
    setBusy(true);
    setError("");
    changed.current = true;
    try {
      await recordingCatalogApi.assignUnassigned(recording.recordingId, selected.projectId, assignmentLabels(recording, selected));
      if (mounted.current) onAssigned();
    } catch (failure) {
      if (mounted.current) setError(failureMessage(failure, "Unable to assign recording."));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function loadRelated(well: WellAssignmentDestination) {
    setRelatedTarget(well);
    setRelatedLoaded(false);
    setRelated([]);
    setChecked(new Set());
    setRowErrors({});
    setError("");
    try {
      const response = await recordingCatalogApi.listRelatedUnassigned(well.projectId);
      if (!mounted.current) return;
      setRelated(response.recordings);
      // Only the seed is selected by default; related files are explicit opt-in.
      setChecked(new Set(response.recordings.filter(item => item.recordingId === recording.recordingId).map(item => item.recordingId)));
      setRelatedLoaded(true);
    } catch (failure) {
      if (mounted.current) setError(failureMessage(failure, "Unable to verify related recordings."));
    }
  }

  async function findRelated(well: WellAssignmentDestination) {
    if (busy) return;
    setBusy(true);
    try { await loadRelated(well); }
    finally { if (mounted.current) setBusy(false); }
  }

  async function createWell() {
    if (!canCreate || !confirmed || !wellName.trim() || !validApi || busy) return;
    setBusy(true);
    setError("");
    changed.current = true;
    try {
      const well = await recordingCatalogApi.createWellFromRecording(recording.recordingId, {
        wellName: wellName.trim(), apiUwi: normalizedApi || null, confirmed: true,
      });
      if (!mounted.current) return;
      setCreated(true);
      await loadRelated(well);
    } catch (failure) {
      if (mounted.current) {
        setConfirmed(false);
        setError(`${failureMessage(failure, "Unable to confirm well creation.")} Close and reopen the review to refresh the well catalog before retrying.`);
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function assignRelated() {
    if (!relatedTarget || !checkedCount || busy || !relatedLoaded) return;
    const target = relatedTarget;
    const selectedItems = related.filter(item => checked.has(item.recordingId));
    setBusy(true);
    setError("");
    changed.current = true;
    try {
      for (const item of selectedItems) {
        if (!mounted.current) break;
        try {
          // Each assignment independently validates current source identity,
          // destination identity, checksum and prior membership on the server.
          await recordingCatalogApi.assignUnassigned(item.recordingId, target.projectId, assignmentLabels(item, target));
          if (!mounted.current) break;
          setAssignedCount(count => count + 1);
          setRelated(rows => rows.filter(row => row.recordingId !== item.recordingId));
          setChecked(ids => { const next = new Set(ids); next.delete(item.recordingId); return next; });
          setRowErrors(errors => { const next = { ...errors }; delete next[item.recordingId]; return next; });
        } catch (failure) {
          if (mounted.current) setRowErrors(errors => ({
            ...errors, [item.recordingId]: failureMessage(failure, "Assignment not confirmed."),
          }));
        }
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <ModalDialog open onClose={busy ? undefined : close} fullWidth maxWidth="sm" aria-labelledby="assign-recording-title">
      <DialogTitle id="assign-recording-title">{relatedTarget ? "Review related recordings" : "Assign recording to a well"}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {loading && <LinearProgress />}
          {error && <Alert severity="error">{error}</Alert>}
          {relatedTarget ? (
            <>
              {created && <Alert severity="success">Well created. It remains closed until you open it.</Alert>}
              <Typography variant="subtitle1">{relatedTarget.wellName}{relatedTarget.apiUwi ? ` · ${relatedTarget.apiUwi}` : ""}</Typography>
              <Typography variant="body2" color="text.secondary">
                Only unassigned recordings that uniquely match this well are listed. Select the recordings to assign; originals and standalone investigations remain unchanged.
              </Typography>
              {assignedCount > 0 && <Alert severity="success">{assignedCount} {assignedCount === 1 ? "recording" : "recordings"} assigned.</Alert>}
              {Object.keys(rowErrors).length > 0 && <Alert severity="warning">
                Some assignments were not confirmed. Resolve the errors or close and refresh the catalog. Do not reimport the CSV files.
              </Alert>}
              {busy && <LinearProgress />}
              {relatedLoaded && related.length === 0 && <Typography color="text.secondary">No remaining related unassigned recordings.</Typography>}
              {relatedLoaded && related.length > 0 && <>
                <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                  <Button size="small" disabled={busy} onClick={() => setChecked(new Set(related.map(item => item.recordingId)))}>Select all</Button>
                  <Button size="small" disabled={busy} onClick={() => setChecked(new Set())}>Clear selection</Button>
                  <Typography variant="caption">{checkedCount} selected</Typography>
                </Stack>
                <Stack spacing={1} sx={{ maxHeight: 320, overflowY: "auto" }}>
                  {related.map(item => (
                    <Stack key={item.recordingId} sx={{ borderBottom: 1, borderColor: "divider", pb: 0.5 }}>
                      <FormControlLabel
                        control={<Checkbox checked={checked.has(item.recordingId)} disabled={busy}
                          onChange={(_, selected) => setChecked(ids => {
                            const next = new Set(ids);
                            if (selected) next.add(item.recordingId);
                            else next.delete(item.recordingId);
                            return next;
                          })} />}
                        label={<Stack>
                          <Typography variant="body2">{item.name}</Typography>
                          <Typography variant="caption" color="text.secondary">{item.sourceName}{detectedIdentity(item) ? ` · ${detectedIdentity(item)}` : ""}</Typography>
                        </Stack>} />
                      {rowErrors[item.recordingId] && <Alert severity="warning">{rowErrors[item.recordingId]}</Alert>}
                    </Stack>
                  ))}
                </Stack>
              </>}
              {!relatedLoaded && !busy && <Button onClick={() => void findRelated(relatedTarget)}>Retry related recordings</Button>}
            </>
          ) : (
            <>
              <Typography>{recording.name}</Typography>
              {canCreate ? <>
                <Alert severity="info">No existing well matches the detected CSV identity. Review it and explicitly create a well, then select related recordings to assign.</Alert>
                <TextField label="Well name" value={wellName} required disabled={busy}
                  slotProps={{ htmlInput: { readOnly: !!match?.detectedWellName } }}
                  helperText={match?.detectedWellName ? "Detected from CSV" : "Enter the well name for the detected API/UWI"}
                  onChange={event => { setWellName(event.target.value); setConfirmed(false); }} />
                <TextField label="API / UWI" value={apiUwi} disabled={busy}
                  slotProps={{ htmlInput: { readOnly: !!match?.normalizedApiUwi } }}
                  error={!validApi}
                  helperText={match?.normalizedApiUwi ? "Detected from CSV" : "Optional; 10 to 14 digits"}
                  onChange={event => { setApiUwi(event.target.value); setConfirmed(false); }} />
                <FormControlLabel control={<Checkbox disabled={busy} checked={confirmed}
                  onChange={(_, value) => setConfirmed(value)} />} label="I confirm this well identity" />
              </> : <>
                {detectedIdentity(recording) && <Typography variant="body2" color="text.secondary">CSV identity: {detectedIdentity(recording)}</Typography>}
                <Typography variant="body2" color="text.secondary">Choose an existing well. The original recording and any standalone investigations remain unchanged.</Typography>
                {match && match.status !== "Matched" && match.status !== "Unassigned" && (
                  <Alert severity="warning">
                    The CSV identity requires review before assignment. {match.issues.map(issue => issue.message).join(" ")} This recording must remain unassigned until its identity can be resolved.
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
              </>}
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={busy}>{relatedTarget ? "Close" : "Cancel"}</Button>
        {relatedTarget ? (
          <Button variant="contained" onClick={() => void assignRelated()} disabled={busy || !relatedLoaded || !checkedCount}>
            {busy ? "Working…" : `Assign selected (${checkedCount})`}
          </Button>
        ) : canCreate ? (
          <Button variant="contained" onClick={() => void createWell()} disabled={busy || loading || !confirmed || !wellName.trim() || !validApi}>
            {busy ? "Creating…" : "Create well from CSV metadata"}
          </Button>
        ) : <>
          {match?.status === "Matched" && selected && (
            <Button disabled={busy || loading} onClick={() => void findRelated(selected)}>Find related recordings</Button>
          )}
          <Button variant="contained" onClick={() => void assign()} disabled={busy || loading || !selected}>{busy ? "Assigning…" : "Assign"}</Button>
        </>}
      </DialogActions>
    </ModalDialog>
  );
}
