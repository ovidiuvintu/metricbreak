import { useDomainText } from "../presentation/DomainPresentationProvider";
import { useState } from "react";
import {
  Alert, Button, DialogActions, DialogContent, DialogTitle,
  Stack, Typography,
} from "@mui/material";
import { ModalDialog } from "../shared/ModalDialog";
import { csvMappingApi, type CsvMappingProfile } from "../features/recordings/csvMappingApi";
import { SettingsCard } from "./SettingsCard";

export function CsvMappingSettings() {
  const domainText = useDomainText();
  const [open, setOpen] = useState(false);
  const [profiles, setProfiles] = useState<CsvMappingProfile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<CsvMappingProfile | null>(null);

  async function load() {
    setOpen(true);
    setBusy(true);
    setError("");
    setProfiles([]);
    try {
      setProfiles(await csvMappingApi.list());
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to load CSV mappings.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!pending || busy) return;
    setBusy(true);
    setError("");
    try {
      await csvMappingApi.remove(pending.id);
      setProfiles(items => items.filter(profile => profile.id !== pending.id));
      setPending(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to remove CSV mapping.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard title="CSV mappings" description="Reuse timestamp and channel settings for CSVs with matching headers and units.">
      <Button variant="outlined" onClick={() => void load()}>Manage CSV mappings</Button>
      <ModalDialog open={open} onClose={() => { if (!busy) { setOpen(false); setPending(null); } }} fullWidth maxWidth="sm">
        <DialogTitle>Saved CSV mappings</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            {error && <Alert severity="error">{error}</Alert>}
            {busy && <Typography>Working…</Typography>}
            {!busy && !error && profiles.length === 0 && <Typography>No mappings saved yet.</Typography>}
            {profiles.map(profile => (
              <Stack key={profile.id} direction="row" spacing={2} sx={{ justifyContent: "space-between", alignItems: "center" }}>
                <Stack sx={{ minWidth: 0 }}>
                  <Typography sx={{ overflowWrap: "anywhere" }}>{profile.name}</Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>
                    {profile.columns[profile.timestampColumnIndex]?.name}{profile.timestampTimeColumnIndex != null && ` + ${profile.columns[profile.timestampTimeColumnIndex]?.name}`} · {profile.timestampFormat} · {profile.columns.length} columns · {profile.channelMappings?.length ?? 0} mapped
                  </Typography>
                </Stack>
                <Button color="error" variant="outlined" disabled={busy || pending !== null}
                  onClick={() => setPending(profile)} aria-label={`Remove mapping ${profile.name}`}>Remove</Button>
              </Stack>
            ))}
            {pending && <Alert severity="warning">
              Remove the saved mapping "{pending.name}{domainText("\"? Existing recordings and investigations will not change.")}<Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                <Button disabled={busy} onClick={() => setPending(null)}>Cancel</Button>
                <Button disabled={busy} color="error" variant="outlined" onClick={() => void remove()}>Remove mapping</Button>
              </Stack>
            </Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={() => { setOpen(false); setPending(null); }}>Close</Button>
        </DialogActions>
      </ModalDialog>
    </SettingsCard>
  );
}
